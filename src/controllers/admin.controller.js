const { query } = require('../utils/db');
const logger = require('../utils/logger');

async function getDashboardStats(req, res) {
  const [parentsRes, childrenRes, paymentsRes, pendingRes] = await Promise.all([
    query(`SELECT COUNT(*) FROM users WHERE role = 'parent'`),
    query(`SELECT COUNT(*) FROM children`),
    query(`SELECT COALESCE(SUM(amount), 0) as total FROM payments WHERE status = 'approved'`),
    query(`SELECT COUNT(*) FROM payments WHERE status = 'pending'`),
  ]);

  res.json({
    stats: {
      totalParents: parseInt(parentsRes.rows[0].count),
      totalChildren: parseInt(childrenRes.rows[0].count),
      totalRevenue: parseFloat(paymentsRes.rows[0].total),
      pendingPayments: parseInt(pendingRes.rows[0].count),
    },
  });
}

async function getSettings(req, res) {
  const result = await query('SELECT key, value FROM settings');
  const settings = {};
  result.rows.forEach(r => { settings[r.key] = r.value; });
  res.json({ settings });
}

async function updateMobileNumbers(req, res) {
  const { mtn, airtel, zamtel } = req.body;

  const updates = [];
  if (mtn !== undefined) updates.push(['mtn_number', mtn]);
  if (airtel !== undefined) updates.push(['airtel_number', airtel]);
  if (zamtel !== undefined) updates.push(['zamtel_number', zamtel]);

  for (const [key, value] of updates) {
    await query(
      `INSERT INTO settings (key, value) VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [key, value]
    );
  }

  logger.info(`Mobile numbers updated by admin ${req.user.id}`);
  res.json({ message: 'Mobile numbers updated' });
}

async function updateFees(req, res) {
  const { termFee, monthlyFee } = req.body;

  if (termFee !== undefined) {
    await query(
      `INSERT INTO settings (key, value) VALUES ('term_fee', $1)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [String(termFee)]
    );
  }

  if (monthlyFee !== undefined) {
    await query(
      `INSERT INTO settings (key, value) VALUES ('monthly_fee', $1)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [String(monthlyFee)]
    );
  }

  logger.info(`Fees updated by admin ${req.user.id}`);
  res.json({ message: 'Fees updated' });
}

async function getParents(req, res) {
  const { search, page = 1, limit = 20 } = req.query;
  const offset = (page - 1) * limit;
  const params = [];
  let where = `WHERE u.role = 'parent'`;

  if (search) {
    params.push(`%${search}%`);
    where += ` AND (u.name ILIKE $${params.length} OR u.email ILIKE $${params.length} OR u.phone ILIKE $${params.length})`;
  }

  const result = await query(
    `SELECT u.id, u.name, u.email, u.phone, u.created_at,
            COUNT(c.id) as child_count,
            COALESCE(SUM(CASE WHEN p.status = 'approved' THEN p.amount ELSE 0 END), 0) as total_paid
     FROM users u
     LEFT JOIN children c ON c.parent_id = u.id
     LEFT JOIN payments p ON p.parent_id = u.id
     ${where}
     GROUP BY u.id
     ORDER BY u.created_at DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );

  const countRes = await query(
    `SELECT COUNT(*) FROM users u ${where}`, params
  );

  res.json({ parents: result.rows, total: parseInt(countRes.rows[0].count) });
}

async function exportPaymentsReport(req, res) {
  const { status, from, to } = req.query;
  const params = [];
  let where = '';
  const conditions = [];

  if (status) { params.push(status); conditions.push(`p.status = $${params.length}`); }
  if (from) { params.push(from); conditions.push(`p.created_at >= $${params.length}`); }
  if (to) { params.push(to); conditions.push(`p.created_at <= $${params.length}`); }
  if (conditions.length) where = `WHERE ${conditions.join(' AND ')}`;

  const result = await query(
    `SELECT p.id, p.amount, p.network, p.transaction_id, p.status,
            p.created_at, p.approved_at,
            u.name as parent_name, u.email as parent_email, u.phone as parent_phone,
            c.name as child_name, c.class as child_class, c.admission_no,
            a.name as approved_by
     FROM payments p
     JOIN users u ON u.id = p.parent_id
     JOIN children c ON c.id = p.child_id
     LEFT JOIN users a ON a.id = p.approved_by
     ${where}
     ORDER BY p.created_at DESC`,
    params
  );

  // CSV output
  const headers = ['ID','Amount (ZMW)','Network','Transaction ID','Status','Parent','Email','Phone','Child','Class','Admission No','Date','Approved By','Approved At'];
  const rows = result.rows.map(r => [
    r.id, r.amount, r.network, r.transaction_id || '', r.status,
    r.parent_name, r.parent_email, r.parent_phone || '',
    r.child_name, r.child_class || '', r.admission_no || '',
    new Date(r.created_at).toLocaleDateString('en-ZM'),
    r.approved_by || '', r.approved_at ? new Date(r.approved_at).toLocaleDateString('en-ZM') : '',
  ]);

  const csv = [headers, ...rows].map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');

  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="payments-report-${Date.now()}.csv"`);
  res.send(csv);
}

module.exports = { getDashboardStats, getSettings, updateMobileNumbers, updateFees, getParents, exportPaymentsReport };
