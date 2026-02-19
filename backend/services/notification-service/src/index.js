const express = require('express');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');

const { query } = require('../../../common/src/db');
const { subscribe } = require('../../../common/src/broker');
const { logger, httpLogger } = require('../../../common/src/logger');
const { metricsMiddleware, getMetrics } = require('../../../common/src/metrics');
const { port, jwtSecret, serviceName } = require('../../../common/src/config');

const app = express();
app.use(express.json());
app.use(httpLogger);
app.use(metricsMiddleware(serviceName));

function auth(requiredRoles = []) {
  return (req, res, next) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.replace('Bearer ', '');
    if (!token) {
      return res.status(401).json({ error: 'missing token' });
    }

    try {
      const claims = jwt.verify(token, jwtSecret);
      if (requiredRoles.length && !requiredRoles.includes(claims.role)) {
        return res.status(403).json({ error: 'forbidden' });
      }
      req.user = claims;
      return next();
    } catch (_err) {
      return res.status(401).json({ error: 'invalid token' });
    }
  };
}

app.get('/health', (_, res) => {
  res.json({ status: 'ok', service: serviceName });
});

app.get('/metrics', async (_, res) => {
  res.set('Content-Type', 'text/plain');
  res.send(await getMetrics());
});

app.get('/notifications', auth(['buyer', 'farmer', 'processor', 'admin']), async (req, res) => {
  const result = await query(
    'SELECT * FROM notifications WHERE recipient_id = $1 ORDER BY created_at DESC LIMIT 100',
    [req.user.sub]
  );

  res.json(result.rows);
});

app.post('/notifications/:id/read', auth(['buyer', 'farmer', 'processor', 'admin']), async (req, res) => {
  const result = await query(
    'UPDATE notifications SET is_read = true WHERE id = $1 AND recipient_id = $2 RETURNING *',
    [req.params.id, req.user.sub]
  );

  if (result.rowCount === 0) {
    return res.status(404).json({ error: 'notification not found' });
  }

  return res.json(result.rows[0]);
});

async function persistNotification(recipientId, eventType, title, payload) {
  await query(
    `INSERT INTO notifications (id, recipient_id, event_type, title, payload)
     VALUES ($1,$2,$3,$4,$5)`,
    [uuidv4(), recipientId, eventType, title, payload]
  );
}

async function startEventConsumers() {
  await subscribe('notification-service-queue', ['order.*', 'price.changed', 'product.updated'], async (payload, key) => {
    if (key === 'order.created') {
      await persistNotification(
        payload.farmerId,
        key,
        `New procurement order: ${payload.orderId}`,
        payload
      );
    }

    if (key === 'order.status_changed') {
      await persistNotification(
        payload.changedBy,
        key,
        `Order status updated to ${payload.status}`,
        payload
      );
    }

    if (key === 'price.changed') {
      await persistNotification(
        payload.changedBy,
        key,
        `Price changed for product ${payload.productId}`,
        payload
      );
    }

    if (key === 'product.updated') {
      await persistNotification(
        payload.farmerId,
        key,
        `Product board updated: ${payload.productId}`,
        payload
      );
    }
  });

  logger.info('notification consumers started');
}

app.use((err, req, res, _next) => {
  logger.error({ err, path: req.path }, 'notification-service error');
  res.status(500).json({ error: 'internal server error' });
});

app.listen(port, async () => {
  logger.info({ port }, 'notification-service listening');
  await startEventConsumers();
});
