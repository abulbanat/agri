const dotenv = require('dotenv');

dotenv.config();

function required(name, fallback) {
  const value = process.env[name] ?? fallback;
  if (value === undefined || value === null || value === '') {
    throw new Error(`Missing required env var: ${name}`);
  }
  return value;
}

module.exports = {
  port: Number(process.env.PORT || 3000),
  serviceName: process.env.SERVICE_NAME || 'unknown-service',
  databaseUrl: process.env.DATABASE_URL,
  redisUrl: process.env.REDIS_URL,
  rabbitmqUrl: process.env.RABBITMQ_URL,
  jwtSecret: process.env.JWT_SECRET || 'supersecret',
  authServiceUrl: process.env.AUTH_SERVICE_URL,
  procurementServiceUrl: process.env.PROCUREMENT_SERVICE_URL,
  pricingServiceUrl: process.env.PRICING_SERVICE_URL,
  notificationServiceUrl: process.env.NOTIFICATION_SERVICE_URL,
  reportingServiceUrl: process.env.REPORTING_SERVICE_URL,
  blockchainServiceUrl: process.env.BLOCKCHAIN_SERVICE_URL,
  rpcUrl: process.env.RPC_URL,
  contractAddress: process.env.CONTRACT_ADDRESS,
  privateKey: process.env.PRIVATE_KEY,
  required
};
