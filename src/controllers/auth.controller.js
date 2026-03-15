const bcrypt = require('bcryptjs');
const { query } = require('../utils/db');
const {
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken,
  revokeRefreshToken,
} = require('../utils/jwt');
const { sendWelcomeEmail } = require('../utils/email');
const logger = require('../utils/logger');

async function parentSignup(req, res) {
  const { name, email, password, phone } = req.body;

  const existing = await query('SELECT id FROM users WHERE email = $1', [email.toLowerCase()]);
  if (existing.rows.length) {
    return res.status(409).json({ error: 'Email already registered' });
  }

  const passwordHash = await bcrypt.hash(password, 12);

  const result = await query(
    `INSERT INTO users (name, email, phone, password_hash, role, must_change_password, email_verified)
     VALUES ($1, $2, $3, $4, 'parent', false, false)
     RETURNING id, name, email, phone, role, created_at`,
    [name.trim(), email.toLowerCase().trim(), phone, passwordHash]
  );

  const user = result.rows[0];

  // Send welcome email (async, don't await)
  sendWelcomeEmail({ to: user.email, name: user.name }).catch(() => {});

  const accessToken = generateAccessToken({ userId: user.id, role: user.role });
  const refreshToken = await generateRefreshToken(user.id);

  logger.info(`New parent registered: ${user.email}`);

  res.status(201).json({
    user: { id: user.id, name: user.name, email: user.email, role: user.role },
    accessToken,
    refreshToken,
  });
}

async function login(req, res) {
  const { email, password } = req.body;

  const result = await query(
    'SELECT id, name, email, phone, role, password_hash, must_change_password, email_verified FROM users WHERE email = $1',
    [email.toLowerCase()]
  );

  if (!result.rows.length) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }

  const user = result.rows[0];
  const valid = await bcrypt.compare(password, user.password_hash);
  if (!valid) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }

  const accessToken = generateAccessToken({
    userId: user.id,
    role: user.role,
    mustChangePassword: user.must_change_password,
  });
  const refreshToken = await generateRefreshToken(user.id);

  logger.info(`User logged in: ${user.email} (${user.role})`);

  res.json({
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      mustChangePassword: user.must_change_password,
    },
    accessToken,
    refreshToken,
  });
}

async function adminLogin(req, res) {
  const { email, password } = req.body;

  const result = await query(
    'SELECT id, name, email, role, password_hash, must_change_password FROM users WHERE email = $1 AND role = $2',
    [email.toLowerCase(), 'admin']
  );

  if (!result.rows.length) {
    return res.status(401).json({ error: 'Invalid admin credentials' });
  }

  const user = result.rows[0];
  const valid = await bcrypt.compare(password, user.password_hash);
  if (!valid) {
    return res.status(401).json({ error: 'Invalid admin credentials' });
  }

  const accessToken = generateAccessToken({
    userId: user.id,
    role: user.role,
    mustChangePassword: user.must_change_password,
  });
  const refreshToken = await generateRefreshToken(user.id);

  res.json({
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      mustChangePassword: user.must_change_password,
    },
    accessToken,
    refreshToken,
  });
}

async function refresh(req, res) {
  const { refreshToken } = req.body;
  if (!refreshToken) {
    return res.status(400).json({ error: 'Refresh token required' });
  }

  try {
    const decoded = await verifyRefreshToken(refreshToken);
    const userResult = await query(
      'SELECT id, name, email, role, must_change_password FROM users WHERE id = $1',
      [decoded.userId]
    );

    if (!userResult.rows.length) {
      return res.status(401).json({ error: 'User not found' });
    }

    const user = userResult.rows[0];

    // Revoke old refresh token
    await revokeRefreshToken(decoded.userId, decoded.tokenId);

    // Issue new tokens
    const newAccessToken = generateAccessToken({ userId: user.id, role: user.role });
    const newRefreshToken = await generateRefreshToken(user.id);

    res.json({ accessToken: newAccessToken, refreshToken: newRefreshToken });
  } catch (err) {
    return res.status(401).json({ error: 'Invalid refresh token' });
  }
}

async function changePassword(req, res) {
  const { currentPassword, newPassword } = req.body;
  const userId = req.user.id;

  const result = await query('SELECT password_hash FROM users WHERE id = $1', [userId]);
  const user = result.rows[0];

  const valid = await bcrypt.compare(currentPassword, user.password_hash);
  if (!valid) {
    return res.status(400).json({ error: 'Current password is incorrect' });
  }

  const newHash = await bcrypt.hash(newPassword, 12);
  await query(
    'UPDATE users SET password_hash = $1, must_change_password = false WHERE id = $2',
    [newHash, userId]
  );

  res.json({ message: 'Password changed successfully' });
}

async function logout(req, res) {
  const { refreshToken } = req.body;
  if (refreshToken) {
    try {
      const decoded = await verifyRefreshToken(refreshToken);
      await revokeRefreshToken(decoded.userId, decoded.tokenId);
    } catch {}
  }
  res.json({ message: 'Logged out successfully' });
}

module.exports = { parentSignup, login, adminLogin, refresh, changePassword, logout };
