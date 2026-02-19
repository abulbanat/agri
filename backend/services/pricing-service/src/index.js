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

app.post('/products', auth(['farmer', 'admin']), async (req, res) => {
  const { name, category, quantityKg, unitPrice, availableFrom, availableTo } = req.body;
  if (!name || !category || !quantityKg || !unitPrice) {
    return res.status(400).json({ error: 'name, category, quantityKg, unitPrice are required' });
  }

  const productId = uuidv4();
  await query(
    `INSERT INTO products (id, farmer_id, name, category, quantity_kg, unit_price, available_from, available_to)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [productId, req.user.sub, name, category, quantityKg, unitPrice, availableFrom || null, availableTo || null]
  );

  await publish('product.updated', {
    productId,
    farmerId: req.user.sub,
    quantityKg,
    unitPrice,
    updatedAt: new Date().toISOString()
  });

  res.status(201).json({ id: productId });
});

app.patch('/products/:id/price', auth(['farmer', 'admin']), async (req, res) => {
  const { newPrice, reason } = req.body;
  if (!newPrice || Number(newPrice) <= 0) {
    return res.status(400).json({ error: 'newPrice must be > 0' });
  }

  const before = await query('SELECT id, unit_price FROM products WHERE id = $1', [req.params.id]);
  if (before.rowCount === 0) {
    return res.status(404).json({ error: 'product not found' });
  }

  const oldPrice = Number(before.rows[0].unit_price);

  const updated = await query(
    'UPDATE products SET unit_price = $2, updated_at = NOW() WHERE id = $1 RETURNING *',
    [req.params.id, newPrice]
  );

  await query(
    `INSERT INTO price_changes (id, product_id, old_price, new_price, changed_by, reason)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [uuidv4(), req.params.id, oldPrice, newPrice, req.user.sub, reason || null]
  );

  const redis = getRedis();
  await redis.del(`product:${req.params.id}`);

  await publish('price.changed', {
    productId: req.params.id,
    oldPrice,
    newPrice: Number(newPrice),
    changedBy: req.user.sub,
    reason: reason || null,
    changedAt: new Date().toISOString()
  });

  res.json(updated.rows[0]);
});

app.get('/products', auth(['buyer', 'processor', 'admin', 'farmer']), async (req, res) => {
  const result = await query('SELECT * FROM products ORDER BY updated_at DESC LIMIT 500');
  res.json(result.rows);
});

app.get('/products/:id/price-history', auth(['buyer', 'processor', 'admin', 'farmer']), async (req, res) => {
  const result = await query(
    'SELECT * FROM price_changes WHERE product_id = $1 ORDER BY created_at DESC LIMIT 100',
    [req.params.id]
  );
  res.json(result.rows);
});

app.use((err, req, res, _next) => {
  logger.error({ err, path: req.path }, 'pricing-service error');
  res.status(500).json({ error: 'internal server error' });
});

app.listen(port, () => {
  logger.info({ port }, 'pricing-service listening');
});
