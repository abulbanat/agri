const client = require('prom-client');

client.collectDefaultMetrics();

const httpRequestDuration = new client.Histogram({
  name: 'http_request_duration_ms',
  help: 'Duration of HTTP requests in ms',
  labelNames: ['service', 'method', 'route', 'status_code'],
  buckets: [5, 10, 25, 50, 100, 250, 500, 1000, 2000]
});

function metricsMiddleware(serviceName) {
  return (req, res, next) => {
    const end = httpRequestDuration.startTimer();
    res.on('finish', () => {
      end({
        service: serviceName,
        method: req.method,
        route: req.route?.path || req.path,
        status_code: String(res.statusCode)
      });
    });
    next();
  };
}

async function getMetrics() {
  return client.register.metrics();
}

module.exports = {
  metricsMiddleware,
  getMetrics
};
