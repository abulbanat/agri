const pino = require('pino');
const pinoHttp = require('pino-http');
const { serviceName } = require('./config');

const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  base: { service: serviceName }
});

const httpLogger = pinoHttp({ logger });

module.exports = {
  logger,
  httpLogger
};
