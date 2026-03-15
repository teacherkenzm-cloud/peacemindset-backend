const { query } = require('../utils/db');
const { sendAnnouncementEmail } = require('../utils/email');
const { publishEvent } = require('../utils/redis');
const logger = require('../utils/logger');

async function createAnnouncement(req, res) {
  const { title, body } = req.body;
  const adminId = req.user.id;

  const result = await query(
    `INSERT INTO announcements (title, body, created_by) VALUES ($1, $2, $3) RETURNING *`,
    [title.trim(), body.trim(), adminId]
  );

  const announcement = result.rows[0];

  // Get all parents emails
  const parents = await query(
    `SELECT id, name, email FROM users WHERE role = 'parent'`
  );

  // Create in-app notifications for all parents
  for (const parent of parents.rows) {
    await query(
      `INSERT INTO notifications (user_id, title, body, type) VALUES ($1, $2, $3, 'announcement')`,
      [parent.id, title, body]
    ).catch(() => {});
  }

  // Publish real-time event
  await publishEvent('announcement:new', {
    id: announcement.id,
    title: announcement.title,
    body: announcement.body,
    createdAt: announcement.created_at,
  });

  // Send emails to all parents (background)
  Promise.all(
    parents.rows.map(p => sendAnnouncementEmail({ to: p.email, title, body }))
  ).catch(err => logger.error('Announcement email error:', err));

  logger.info(`Announcement created: ${announcement.id}`);

  res.status(201).json({ announcement, emailsSent: parents.rows.length });
}

async function getAnnouncements(req, res) {
  const { page = 1, limit = 20 } = req.query;
  const offset = (page - 1) * limit;

  const result = await query(
    `SELECT a.*, u.name as created_by_name
     FROM announcements a JOIN users u ON u.id = a.created_by
     ORDER BY a.created_at DESC
     LIMIT $1 OFFSET $2`,
    [limit, offset]
  );

  const count = await query('SELECT COUNT(*) FROM announcements');

  res.json({ announcements: result.rows, total: parseInt(count.rows[0].count) });
}

module.exports = { createAnnouncement, getAnnouncements };
