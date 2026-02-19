const { Pool } = require('pg');
const { databaseUrl } = require('./config');

let pool;

function getPool() {
  if (!pool) {
    if (!databaseUrl) {
      throw new Error('DATABASE_URL is required for this service');
    }
    pool = new Pool({ connectionString: databaseUrl });
  }
  return pool;
}

async function query(text, params = []) {
  return getPool().query(text, params);
}

module.exports = {
  getPool,
  query
};
