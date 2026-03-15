const { query } = require('../utils/db');
const { getPresignedUrl } = require('../utils/storage');

async function getChatHistory(req, res) {
  const { page = 1, limit = 50, before } = req.query;
  const offset = (page - 1) * limit;

  let whereClause = '';
  const params = [];

  if (before) {
    params.push(before);
    whereClause = `WHERE m.created_at < $${params.length}`;
  }

  const result = await query(
    `SELECT m.id, m.message, m.type, m.file_url, m.created_at,
            u.id as user_id, u.name as user_name, u.role as user_role
     FROM chat_messages m
     JOIN users u ON u.id = m.user_id
     ${whereClause}
     ORDER BY m.created_at DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );

  const messages = await Promise.all(
    result.rows.reverse().map(async (m) => ({
      id: m.id,
      userId: m.user_id,
      userName: m.user_name,
      userRole: m.user_role,
      message: m.message,
      type: m.type,
      fileUrl: m.file_url ? await getPresignedUrl(m.file_url) : null,
      createdAt: m.created_at,
    }))
  );

  const countResult = await query('SELECT COUNT(*) FROM chat_messages');

  res.json({
    messages,
    total: parseInt(countResult.rows[0].count),
    page: parseInt(page),
    limit: parseInt(limit),
  });
}

async function deleteMessage(req, res) {
  const { id } = req.params;
  const userId = req.user.id;
  const isAdmin = req.user.role === 'admin';

  const check = await query(
    `SELECT id FROM chat_messages WHERE id = $1 ${isAdmin ? '' : 'AND user_id = $2'}`,
    isAdmin ? [id] : [id, userId]
  );

  if (!check.rows.length) return res.status(404).json({ error: 'Message not found' });

  await query('DELETE FROM chat_messages WHERE id = $1', [id]);
  res.json({ message: 'Message deleted' });
}

module.exports = { getChatHistory, deleteMessage };
