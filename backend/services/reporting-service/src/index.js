const express = require('express');
const jwt = require('jsonwebtoken');

const { query } = require('../../../common/src/db');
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

app.get('/reports/daily', auth(['admin', 'buyer', 'processor']), async (req, res) => {
  const day = req.query.day || new Date().toISOString().slice(0, 10);

  const orderStats = await query(
    `SELECT
      COUNT(*)::int AS total_orders,
      COALESCE(SUM(total_amount), 0)::numeric AS total_value,
      COUNT(*) FILTER (WHERE status = 'DELIVERED')::int AS delivered_orders,
      COUNT(*) FILTER (WHERE status = 'CANCELLED')::int AS cancelled_orders
    FROM procurement_orders
    WHERE DATE(created_at) = $1`,
    [day]
  );

  const priceStats = await query(
    `SELECT
      COUNT(*)::int AS total_price_changes,
      COALESCE(AVG((new_price - old_price) / NULLIF(old_price,0) * 100), 0)::numeric(10,2) AS avg_change_percent
    FROM price_changes
    WHERE DATE(created_at) = $1`,
    [day]
  );

  const productStats = await query(
    `SELECT
      COUNT(*)::int AS active_products,
      COALESCE(SUM(quantity_kg), 0)::numeric AS listed_quantity
    FROM products`,
    []
  );

  res.json({
    day,
    orders: orderStats.rows[0],
    pricing: priceStats.rows[0],
    inventory: productStats.rows[0]
  });
});

app.use((err, req, res, _next) => {
  logger.error({ err, path: req.path }, 'reporting-service error');
  res.status(500).json({ error: 'internal server error' });
});

app.listen(port, () => {
  logger.info({ port }, 'reporting-service listening');
});
