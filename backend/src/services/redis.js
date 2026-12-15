const Redis = require('ioredis');
const config = require('../config/env');

let redisClient = null;

function getRedis() {
  if (!redisClient) {
    redisClient = new Redis(config.redisUrl, {
      lazyConnect: true,
      maxRetriesPerRequest: 2,
      enableOfflineQueue: false
    });
    redisClient.on('error', (err) => {
      console.warn('[Redis Warning]', err.message);
    });
  }
  return redisClient;
}

async function checkRateLimit(key, limit, windowSeconds) {
  try {
    const client = getRedis();
    if (client.status === 'wait') {
      await client.connect().catch(() => {});
    }
    const count = await client.incr(key);
    if (count === 1) {
      await client.expire(key, windowSeconds);
    }
    return { allowed: count <= limit, count, limit };
  } catch {
    // Allow fallback to PostgreSQL rate-limit checks if Redis is temporarily unavailable
    return { allowed: true, count: 0, limit };
  }
}

module.exports = { getRedis, checkRateLimit };
