const { query } = require('../utils/db');
const { v4: uuidv4 } = require('uuid');

async function addChild(req, res) {
  const { name, className, admissionNo, dateOfBirth } = req.body;
  const parentId = req.user.id;

  if (admissionNo) {
    const dup = await query('SELECT id FROM children WHERE admission_no = $1', [admissionNo]);
    if (dup.rows.length) return res.status(409).json({ error: 'Admission number already exists' });
  }

  const result = await query(
    `INSERT INTO children (id, parent_id, name, class, admission_no, date_of_birth)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING *`,
    [uuidv4(), parentId, name.trim(), className?.trim(), admissionNo?.trim() || null, dateOfBirth || null]
  );

  res.status(201).json({ child: result.rows[0] });
}

async function updateChild(req, res) {
  const { id } = req.params;
  const { name, className, admissionNo, dateOfBirth } = req.body;
  const parentId = req.user.id;
  const isAdmin = req.user.role === 'admin';

  const check = await query(
    `SELECT id FROM children WHERE id = $1 ${isAdmin ? '' : 'AND parent_id = $2'}`,
    isAdmin ? [id] : [id, parentId]
  );
  if (!check.rows.length) return res.status(404).json({ error: 'Child not found' });

  const result = await query(
    `UPDATE children SET name = COALESCE($1, name), class = COALESCE($2, class),
     admission_no = COALESCE($3, admission_no), date_of_birth = COALESCE($4, date_of_birth),
     updated_at = NOW()
     WHERE id = $5 RETURNING *`,
    [name, className, admissionNo, dateOfBirth, id]
  );

  res.json({ child: result.rows[0] });
}

async function getChildResults(req, res) {
  // Delegate to results controller
  req.params.childId = req.params.id;
  return require('./results.controller').getChildResults(req, res);
}

async function listChildren(req, res) {
  const { search, page = 1, limit = 50 } = req.query;
  const offset = (page - 1) * limit;
  const params = [];
  let where = '';

  if (search) {
    params.push(`%${search}%`);
    where = `WHERE c.name ILIKE $1 OR c.admission_no ILIKE $1 OR u.name ILIKE $1`;
  }

  const result = await query(
    `SELECT c.*, u.name as parent_name, u.email as parent_email, u.phone as parent_phone,
      COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.child_id = c.id AND p.status = 'approved'), 0) as total_paid,
      COALESCE((SELECT value::numeric FROM settings WHERE key = 'term_fee'), 450) as term_fee
     FROM children c
     JOIN users u ON u.id = c.parent_id
     ${where}
     ORDER BY c.created_at DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );

  const countRes = await query(
    `SELECT COUNT(*) FROM children c JOIN users u ON u.id = c.parent_id ${where}`,
    params
  );

  res.json({
    children: result.rows.map(c => ({
      ...c,
      balance: Math.max(0, parseFloat(c.term_fee) - parseFloat(c.total_paid)),
    })),
    total: parseInt(countRes.rows[0].count),
  });
}

module.exports = { addChild, updateChild, getChildResults, listChildren };
