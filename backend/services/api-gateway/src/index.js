const express = require('express');
const { logger, httpLogger } = require('../../../common/src/logger');
const { metricsMiddleware, getMetrics } = require('../../../common/src/metrics');
const { forward } = require('../../../common/src/http');
const {
  port,
  serviceName,
  authServiceUrl,
  procurementServiceUrl,
  pricingServiceUrl,
  notificationServiceUrl,
  reportingServiceUrl,
  blockchainServiceUrl
} = require('../../../common/src/config');

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(httpLogger);
app.use(metricsMiddleware(serviceName));

function serviceProxy(method, baseUrl, pathBuilder) {
  return async (req, res, next) => {
    try {
      const path = pathBuilder(req);
      const response = await forward(method, baseUrl, path, req.body, {
        authorization: req.headers.authorization || ''
      });
      return res.status(response.status).json(response.data);
    } catch (err) {
      return next(err);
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

app.post('/api/auth/register', serviceProxy('post', authServiceUrl, () => '/auth/register'));
app.post('/api/auth/login', serviceProxy('post', authServiceUrl, () => '/auth/login'));

app.post('/api/products', serviceProxy('post', pricingServiceUrl, () => '/products'));
app.patch('/api/products/:id/price', serviceProxy('patch', pricingServiceUrl, (req) => `/products/${req.params.id}/price`));
app.get('/api/products', serviceProxy('get', pricingServiceUrl, () => '/products'));
app.get('/api/products/:id/price-history', serviceProxy('get', pricingServiceUrl, (req) => `/products/${req.params.id}/price-history`));

app.post('/api/orders', serviceProxy('post', procurementServiceUrl, () => '/orders'));
app.get('/api/orders', async (req, res, next) => {
  try {
    const qs = new URLSearchParams(req.query).toString();
    const path = qs ? `/orders?${qs}` : '/orders';
    const response = await forward('get', procurementServiceUrl, path, null, {
      authorization: req.headers.authorization || ''
    });
    res.status(response.status).json(response.data);
  } catch (err) {
    next(err);
  }
});
app.get('/api/orders/:id', serviceProxy('get', procurementServiceUrl, (req) => `/orders/${req.params.id}`));
app.patch('/api/orders/:id/status', serviceProxy('patch', procurementServiceUrl, (req) => `/orders/${req.params.id}/status`));

app.get('/api/notifications', serviceProxy('get', notificationServiceUrl, () => '/notifications'));
app.post('/api/notifications/:id/read', serviceProxy('post', notificationServiceUrl, (req) => `/notifications/${req.params.id}/read`));

app.get('/api/reports/daily', async (req, res, next) => {
  try {
    const qs = new URLSearchParams(req.query).toString();
    const path = qs ? `/reports/daily?${qs}` : '/reports/daily';
    const response = await forward('get', reportingServiceUrl, path, null, {
      authorization: req.headers.authorization || ''
    });
    res.status(response.status).json(response.data);
  } catch (err) {
    next(err);
  }
});

app.post('/api/blockchain/escrow/create', serviceProxy('post', blockchainServiceUrl, () => '/blockchain/escrow/create'));
app.post('/api/blockchain/escrow/:id/confirm', serviceProxy('post', blockchainServiceUrl, (req) => `/blockchain/escrow/${req.params.id}/confirm`));
app.post('/api/blockchain/escrow/:id/cancel', serviceProxy('post', blockchainServiceUrl, (req) => `/blockchain/escrow/${req.params.id}/cancel`));

app.use((err, req, res, _next) => {
  logger.error({ err, path: req.path }, 'api-gateway error');
  res.status(500).json({ error: 'gateway internal server error' });
});

app.listen(port, () => {
  logger.info({ port }, 'api-gateway listening');
});
