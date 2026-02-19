const express = require('express');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');

const { query } = require('../../../common/src/db');
const { getRedis } = require('../../../common/src/redis');
const { publish } = require('../../../common/src/broker');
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

app.post('/orders', auth(['buyer', 'processor', 'admin']), async (req, res) => {
  const { farmerId, productId, quantityKg, unitPrice, expectedDeliveryDate } = req.body;

  if (!farmerId || !productId || !quantityKg || !unitPrice) {
    return res.status(400).json({ error: 'farmerId, productId, quantityKg, unitPrice are required' });
  }

  if (quantityKg <= 0 || unitPrice <= 0) {
    return res.status(400).json({ error: 'quantityKg and unitPrice must be > 0' });
  }

  const orderId = uuidv4();
  const totalAmount = Number(quantityKg) * Number(unitPrice);
  const buyerId = req.user.sub;

  await query(
    `INSERT INTO procurement_orders (
      id, buyer_id, farmer_id, product_id, quantity_kg, unit_price, total_amount, status, expected_delivery_date
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,'CREATED',$8)`,
    [orderId, buyerId, farmerId, productId, quantityKg, unitPrice, totalAmount, expectedDeliveryDate || null]
  );

  await publish('order.created', {
    orderId,
    buyerId,
    farmerId,
    productId,
    quantityKg,
    unitPrice,
    totalAmount,
    createdAt: new Date().toISOString()
  });

  res.status(201).json({ id: orderId, status: 'CREATED', totalAmount });
});

app.get('/orders/:id', auth(), async (req, res) => {
  const cacheKey = `order:${req.params.id}`;
  const redis = getRedis();

  const cached = await redis.get(cacheKey);
  if (cached) {
    return res.json(JSON.parse(cached));
  }

  const result = await query('SELECT * FROM procurement_orders WHERE id = $1', [req.params.id]);
  if (result.rowCount === 0) {
    return res.status(404).json({ error: 'order not found' });
  }

  const order = result.rows[0];
  await redis.set(cacheKey, JSON.stringify(order), 'EX', 120);
  return res.json(order);
});

app.patch('/orders/:id/status', auth(['farmer', 'buyer', 'admin']), async (req, res) => {
  const { status } = req.body;
  const allowed = ['ACCEPTED', 'IN_DELIVERY', 'DELIVERED', 'CANCELLED'];
  if (!allowed.includes(status)) {
    return res.status(400).json({ error: `status must be one of ${allowed.join(', ')}` });
  }

  const result = await query('UPDATE procurement_orders SET status = $2, updated_at = NOW() WHERE id = $1 RETURNING *', [
    req.params.id,
    status
  ]);

  if (result.rowCount === 0) {
    return res.status(404).json({ error: 'order not found' });
  }

  const order = result.rows[0];
  const redis = getRedis();
  await redis.del(`order:${req.params.id}`);

  await publish('order.status_changed', {
    orderId: order.id,
    status,
    changedBy: req.user.sub,
    changedAt: new Date().toISOString()
  });

  res.json(order);
});

app.get('/orders', auth(['buyer', 'farmer', 'admin']), async (req, res) => {
  const { buyerId, farmerId, status } = req.query;
  const filters = [];
  const values = [];

  if (buyerId) {
    values.push(buyerId);
    filters.push(`buyer_id = $${values.length}`);
  }
  if (farmerId) {
    values.push(farmerId);
    filters.push(`farmer_id = $${values.length}`);
  }
  if (status) {
    values.push(status);
    filters.push(`status = $${values.length}`);
  }

  const sql = `SELECT * FROM procurement_orders ${filters.length ? `WHERE ${filters.join(' AND ')}` : ''} ORDER BY created_at DESC LIMIT 100`;
  const result = await query(sql, values);

  res.json(result.rows);
});

app.use((err, req, res, _next) => {
  logger.error({ err, path: req.path }, 'procurement-service error');
  res.status(500).json({ error: 'internal server error' });
});

app.listen(port, () => {
  logger.info({ port }, 'procurement-service listening');
});
