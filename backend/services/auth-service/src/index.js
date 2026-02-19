const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');

const { query } = require('../../../common/src/db');
const { logger, httpLogger } = require('../../../common/src/logger');
const { metricsMiddleware, getMetrics } = require('../../../common/src/metrics');
const { port, jwtSecret, serviceName } = require('../../../common/src/config');

const app = express();
app.use(express.json());
app.use(httpLogger);
app.use(metricsMiddleware(serviceName));

app.get('/health', (_, res) => {
  res.json({ status: 'ok', service: serviceName });
});

app.get('/metrics', async (_, res) => {
  res.set('Content-Type', 'text/plain');
  res.send(await getMetrics());
});

app.post('/auth/register', async (req, res) => {
  const { email, password, role } = req.body;
  if (!email || !password || !role) {
    return res.status(400).json({ error: 'email, password, role are required' });
  }

  const existing = await query('SELECT id FROM users WHERE email = $1', [email]);
  if (existing.rowCount > 0) {
    return res.status(409).json({ error: 'user already exists' });
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const userId = uuidv4();

  await query(
    'INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, $3, $4)',
    [userId, email, passwordHash, role]
  );

  return res.status(201).json({ id: userId, email, role });
});

app.post('/auth/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: 'email and password are required' });
  }

  const result = await query('SELECT id, email, password_hash, role FROM users WHERE email = $1', [email]);
  if (result.rowCount === 0) {
    return res.status(401).json({ error: 'invalid credentials' });
  }

  const user = result.rows[0];
  const valid = await bcrypt.compare(password, user.password_hash);
  if (!valid) {
    return res.status(401).json({ error: 'invalid credentials' });
  }

  const token = jwt.sign(
    { sub: user.id, email: user.email, role: user.role },
    jwtSecret,
    { expiresIn: '12h' }
  );

  return res.json({ accessToken: token });
});

app.post('/auth/verify', (req, res) => {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.replace('Bearer ', '');

  if (!token) {
    return res.status(401).json({ error: 'token is required' });
  }

  try {
    const decoded = jwt.verify(token, jwtSecret);
    return res.json({ valid: true, claims: decoded });
  } catch (err) {
    return res.status(401).json({ valid: false, error: 'invalid token' });
  }
});

app.use((err, req, res, _next) => {
  logger.error({ err, path: req.path }, 'auth-service error');
  res.status(500).json({ error: 'internal server error' });
});

app.listen(port, () => {
  logger.info({ port }, 'auth-service listening');
});
