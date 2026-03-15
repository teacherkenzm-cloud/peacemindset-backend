const { query, getClient } = require('../utils/db');
const { getPresignedUrl } = require('../utils/storage');
const { publishEvent } = require('../utils/redis');
const { sendPaymentApprovedEmail, sendPaymentRejectedEmail } = require('../utils/email');
const logger = require('../utils/logger');

// Parent submits payment proof
async function submitPayment(req, res) {
  const { childId, amount, network, transactionId, note } = req.body;
  const parentId = req.user.id;
  const screenshotFile = req.file;

  // Verify child belongs to parent
  const childCheck = await query(
    'SELECT id, name FROM children WHERE id = $1 AND parent_id = $2',
    [childId, parentId]
  );
  if (!childCheck.rows.length) {
    return res.status(404).json({ error: 'Child not found' });
  }

  // Check for duplicate transaction ID
  if (transactionId) {
    const dupCheck = await query(
      'SELECT id FROM payments WHERE transaction_id = $1 AND network = $2',
      [transactionId, network]
    );
    if (dupCheck.rows.length) {
      return res.status(409).json({ error: 'Duplicate transaction ID' });
    }
  }

  const screenshotUrl = screenshotFile ? screenshotFile.key || screenshotFile.location : null;

  const result = await query(
    `INSERT INTO payments (parent_id, child_id, amount, network, transaction_id, screenshot_url, status, note)
     VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7)
     RETURNING *`,
    [parentId, childId, parseFloat(amount), network, transactionId || null, screenshotUrl, note || null]
  );

  const payment = result.rows[0];

  logger.info(`Payment submitted: ${payment.id} by parent ${parentId}`);

  res.status(201).json({ payment, message: 'Payment submitted. Awaiting admin approval.' });
}

// Admin approves payment
async function approvePayment(req, res) {
  const { id } = req.params;
  const adminId = req.user.id;

  const client = await getClient();
  try {
    await client.query('BEGIN');

    const payResult = await client.query(
      `SELECT p.*, u.email as parent_email, u.name as parent_name, c.name as child_name
       FROM payments p
       JOIN users u ON u.id = p.parent_id
       JOIN children c ON c.id = p.child_id
       WHERE p.id = $1 AND p.status = 'pending'
       FOR UPDATE`,
      [id]
    );

    if (!payResult.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Payment not found or already processed' });
    }

    const payment = payResult.rows[0];

    // Update payment status
    await client.query(
      `UPDATE payments SET status = 'approved', approved_by = $1, approved_at = NOW() WHERE id = $2`,
      [adminId, id]
    );

    // Recalculate balance for child
    const balanceResult = await client.query(
      `SELECT 
         COALESCE((SELECT SUM(amount) FROM payments WHERE child_id = $1 AND status = 'approved'), 0) as total_paid,
         COALESCE((SELECT value::numeric FROM settings WHERE key = 'term_fee'), 450) as term_fee
       `,
      [payment.child_id]
    );

    const { total_paid, term_fee } = balanceResult.rows[0];
    const balance = Math.max(0, parseFloat(term_fee) - parseFloat(total_paid));

    await client.query('COMMIT');

    // Real-time notification via Redis pub/sub
    await publishEvent('payment:approved', {
      parentId: payment.parent_id,
      childId: payment.child_id,
      paymentId: id,
      amount: payment.amount,
      balance,
      totalPaid: parseFloat(total_paid),
    });

    // Send email notification (async)
    sendPaymentApprovedEmail({
      parentEmail: payment.parent_email,
      parentName: payment.parent_name,
      childName: payment.child_name,
      amount: payment.amount,
      balance,
    }).catch(() => {});

    logger.info(`Payment approved: ${id} by admin ${adminId}`);

    res.json({
      message: 'Payment approved',
      balance,
      totalPaid: parseFloat(total_paid),
    });
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// Admin rejects payment
async function rejectPayment(req, res) {
  const { id } = req.params;
  const { reason } = req.body;
  const adminId = req.user.id;

  const payResult = await query(
    `SELECT p.*, u.email as parent_email, u.name as parent_name, c.name as child_name
     FROM payments p
     JOIN users u ON u.id = p.parent_id
     JOIN children c ON c.id = p.child_id
     WHERE p.id = $1 AND p.status = 'pending'`,
    [id]
  );

  if (!payResult.rows.length) {
    return res.status(404).json({ error: 'Payment not found or already processed' });
  }

  const payment = payResult.rows[0];

  await query(
    `UPDATE payments SET status = 'rejected', rejection_reason = $1, approved_by = $2, approved_at = NOW() WHERE id = $3`,
    [reason || 'Rejected by admin', adminId, id]
  );

  // Real-time notification
  await publishEvent('payment:rejected', {
    parentId: payment.parent_id,
    paymentId: id,
    reason,
  });

  // Send email
  sendPaymentRejectedEmail({
    parentEmail: payment.parent_email,
    parentName: payment.parent_name,
    childName: payment.child_name,
    amount: payment.amount,
    reason,
  }).catch(() => {});

  res.json({ message: 'Payment rejected' });
}

// Get parent's own payments
async function getMyPayments(req, res) {
  const parentId = req.user.id;
  const { childId, page = 1, limit = 20 } = req.query;
  const offset = (page - 1) * limit;

  let whereClause = 'WHERE p.parent_id = $1';
  const params = [parentId];

  if (childId) {
    params.push(childId);
    whereClause += ` AND p.child_id = $${params.length}`;
  }

  const result = await query(
    `SELECT p.*, c.name as child_name, c.class as child_class,
            u.name as approved_by_name
     FROM payments p
     JOIN children c ON c.id = p.child_id
     LEFT JOIN users u ON u.id = p.approved_by
     ${whereClause}
     ORDER BY p.created_at DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );

  const countResult = await query(
    `SELECT COUNT(*) FROM payments p ${whereClause}`,
    params
  );

  // Add presigned URLs for screenshots
  const payments = await Promise.all(
    result.rows.map(async (p) => ({
      ...p,
      screenshotUrl: p.screenshot_url ? await getPresignedUrl(p.screenshot_url) : null,
    }))
  );

  res.json({
    payments,
    total: parseInt(countResult.rows[0].count),
    page: parseInt(page),
    limit: parseInt(limit),
  });
}

// Get single payment
async function getPayment(req, res) {
  const { id } = req.params;
  const userId = req.user.id;
  const isAdmin = req.user.role === 'admin';

  const result = await query(
    `SELECT p.*, c.name as child_name, c.class as child_class,
            u.name as parent_name, u.email as parent_email,
            a.name as approved_by_name
     FROM payments p
     JOIN children c ON c.id = p.child_id
     JOIN users u ON u.id = p.parent_id
     LEFT JOIN users a ON a.id = p.approved_by
     WHERE p.id = $1 ${isAdmin ? '' : 'AND p.parent_id = $2'}`,
    isAdmin ? [id] : [id, userId]
  );

  if (!result.rows.length) {
    return res.status(404).json({ error: 'Payment not found' });
  }

  const payment = result.rows[0];
  if (payment.screenshot_url) {
    payment.screenshotUrl = await getPresignedUrl(payment.screenshot_url);
  }

  res.json(payment);
}

// Admin: get all payments with filtering
async function adminGetPayments(req, res) {
  const { status, page = 1, limit = 20, search } = req.query;
  const offset = (page - 1) * limit;

  const params = [];
  let whereConditions = [];

  if (status) {
    params.push(status);
    whereConditions.push(`p.status = $${params.length}`);
  }

  if (search) {
    params.push(`%${search}%`);
    whereConditions.push(`(u.name ILIKE $${params.length} OR c.name ILIKE $${params.length} OR p.transaction_id ILIKE $${params.length})`);
  }

  const whereClause = whereConditions.length ? `WHERE ${whereConditions.join(' AND ')}` : '';

  const result = await query(
    `SELECT p.*, c.name as child_name, c.class as child_class,
            u.name as parent_name, u.email as parent_email, u.phone as parent_phone,
            a.name as approved_by_name
     FROM payments p
     JOIN children c ON c.id = p.child_id
     JOIN users u ON u.id = p.parent_id
     LEFT JOIN users a ON a.id = p.approved_by
     ${whereClause}
     ORDER BY p.created_at DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );

  const countResult = await query(
    `SELECT COUNT(*) FROM payments p
     JOIN children c ON c.id = p.child_id
     JOIN users u ON u.id = p.parent_id
     ${whereClause}`,
    params
  );

  const payments = await Promise.all(
    result.rows.map(async (p) => ({
      ...p,
      screenshotUrl: p.screenshot_url ? await getPresignedUrl(p.screenshot_url) : null,
    }))
  );

  res.json({
    payments,
    total: parseInt(countResult.rows[0].count),
    page: parseInt(page),
    limit: parseInt(limit),
  });
}

module.exports = {
  submitPayment,
  approvePayment,
  rejectPayment,
  getMyPayments,
  getPayment,
  adminGetPayments,
};
