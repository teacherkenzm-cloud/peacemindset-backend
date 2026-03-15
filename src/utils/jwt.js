const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const { setCache, getCache, deleteCache } = require('./redis');

const ACCESS_TOKEN_EXPIRY = '15m';
const REFRESH_TOKEN_EXPIRY = '7d';
const REFRESH_TOKEN_TTL = 7 * 24 * 60 * 60; // 7 days in seconds

function generateAccessToken(payload) {
  return jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: ACCESS_TOKEN_EXPIRY });
}

async function generateRefreshToken(userId) {
  const tokenId = uuidv4();
  const token = jwt.sign({ userId, tokenId }, process.env.JWT_REFRESH_SECRET, {
    expiresIn: REFRESH_TOKEN_EXPIRY,
  });
  await setCache(`refresh:${userId}:${tokenId}`, { userId }, REFRESH_TOKEN_TTL);
  return token;
}

function verifyAccessToken(token) {
  return jwt.verify(token, process.env.JWT_SECRET);
}

async function verifyRefreshToken(token) {
  const decoded = jwt.verify(token, process.env.JWT_REFRESH_SECRET);
  const cached = await getCache(`refresh:${decoded.userId}:${decoded.tokenId}`);
  if (!cached) throw new Error('Refresh token revoked');
  return decoded;
}

async function revokeRefreshToken(userId, tokenId) {
  await deleteCache(`refresh:${userId}:${tokenId}`);
}

async function revokeAllUserTokens(userId) {
  // Pattern delete handled by caller scanning keys
  const redis = require('./redis').getRedis();
  const keys = await redis.keys(`refresh:${userId}:*`);
  if (keys.length) await redis.del(...keys);
}

module.exports = {
  generateAccessToken,
  generateRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  revokeRefreshToken,
  revokeAllUserTokens,
};
