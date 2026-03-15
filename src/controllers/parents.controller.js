const { query } = require('../utils/db');

async function getMe(req, res) {
  const parentId = req.user.id;

  const userResult = await query(
    'SELECT id, name, email, phone, role, created_at FROM users WHERE id = $1',
    [parentId]
  );
  const user = userResult.rows[0];

  const childrenResult = await query(
    `SELECT c.id, c.name, c.class, c.admission_no, c.date_of_birth, c.created_at,
      COALESCE((
        SELECT SUM(p.amount) FROM payments p
        WHERE p.child_id = c.id AND p.status = 'approved'
      ), 0) as total_paid,
      COALESCE((SELECT value::numeric FROM settings WHERE key = 'term_fee'), 450) as term_fee
     FROM children c WHERE c.parent_id = $1 ORDER BY c.created_at`,
    [parentId]
  );

  const children = childrenResult.rows.map(c => ({
    ...c,
    totalPaid: parseFloat(c.total_paid),
    termFee: parseFloat(c.term_fee),
    balance: Math.max(0, parseFloat(c.term_fee) - parseFloat(c.total_paid)),
  }));

  const notifResult = await query(
    `SELECT id, title, body, created_at, read FROM notifications
     WHERE user_id = $1 AND read = false ORDER BY created_at DESC LIMIT 20`,
    [parentId]
  );

  res.json({
    user,
    children,
    unreadNotifications: notifResult.rows,
  });
}

async function getNotifications(req, res) {
  const { page = 1, limit = 20 } = req.query;
  const offset = (page - 1) * limit;

  const result = await query(
    `SELECT * FROM notifications WHERE user_id = $1
     ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
    [req.user.id, limit, offset]
  );

  await query(
    'UPDATE notifications SET read = true WHERE user_id = $1 AND read = false',
    [req.user.id]
  );

  res.json({ notifications: result.rows });
}

async function getBalance(req, res) {
  const { childId } = req.params;
  const parentId = req.user.id;
  const isAdmin = req.user.role === 'admin';

  if (!isAdmin) {
    const check = await query(
      'SELECT id FROM children WHERE id = $1 AND parent_id = $2',
      [childId, parentId]
    );
    if (!check.rows.length) return res.status(403).json({ error: 'Access denied' });
  }

  const result = await query(
    `SELECT
       COALESCE(SUM(p.amount), 0) as total_paid,
       COALESCE((SELECT value::numeric FROM settings WHERE key = 'term_fee'), 450) as term_fee,
       COALESCE((SELECT value::numeric FROM settings WHERE key = 'monthly_fee'), 150) as monthly_fee
     FROM payments p
     WHERE p.child_id = $1 AND p.status = 'approved'`,
    [childId]
  );

  const { total_paid, term_fee, monthly_fee } = result.rows[0];
  const balance = Math.max(0, parseFloat(term_fee) - parseFloat(total_paid));

  res.json({
    childId,
    totalPaid: parseFloat(total_paid),
    termFee: parseFloat(term_fee),
    monthlyFee: parseFloat(monthly_fee),
    balance,
    fullyPaid: balance <= 0,
  });
}

module.exports = { getMe, getNotifications, getBalance };
