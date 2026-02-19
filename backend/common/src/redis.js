const Redis = require('ioredis');
const { redisUrl } = require('./config');

let client;

function getRedis() {
  if (!client) {
    if (!redisUrl) {
      throw new Error('REDIS_URL is required for this service');
    }
    client = new Redis(redisUrl);
  }
  return client;
}

module.exports = {
  getRedis
};
