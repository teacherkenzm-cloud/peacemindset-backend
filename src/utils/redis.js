const Redis = require('ioredis');
const logger = require('./logger');

let redis;

async function connectRedis() {
  redis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379', {
    retryStrategy: (times) => Math.min(times * 50, 2000),
    maxRetriesPerRequest: 3,
  });

  redis.on('error', (err) => logger.error('Redis error:', err));
  redis.on('connect', () => logger.info('Redis connected'));

  return new Promise((resolve, reject) => {
    redis.once('ready', resolve);
    redis.once('error', reject);
  });
}

function getRedis() {
  if (!redis) throw new Error('Redis not initialized');
  return redis;
}

async function setCache(key, value, ttlSeconds = 300) {
  await getRedis().setex(key, ttlSeconds, JSON.stringify(value));
}

async function getCache(key) {
  const val = await getRedis().get(key);
  return val ? JSON.parse(val) : null;
}

async function deleteCache(key) {
  await getRedis().del(key);
}

async function publishEvent(channel, data) {
  await getRedis().publish(channel, JSON.stringify(data));
}

module.exports = { connectRedis, getRedis, setCache, getCache, deleteCache, publishEvent };
