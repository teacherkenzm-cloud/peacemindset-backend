const { Server } = require('socket.io');
const Redis = require('ioredis');
const { verifyAccessToken } = require('../utils/jwt');
const { query } = require('../utils/db');
const logger = require('../utils/logger');

let io;

function initializeSocket(server) {
  io = new Server(server, {
    cors: {
      origin: process.env.FRONTEND_URL || 'http://localhost:3000',
      methods: ['GET', 'POST'],
      credentials: true,
    },
    pingTimeout: 60000,
    pingInterval: 25000,
  });

  // Redis pub/sub for real-time events across multiple servers
  const subClient = new Redis(process.env.REDIS_URL || 'redis://localhost:6379');

  subClient.subscribe('payment:approved', 'payment:rejected', 'announcement:new', (err) => {
    if (err) logger.error('Redis subscribe error:', err);
  });

  subClient.on('message', (channel, message) => {
    try {
      const data = JSON.parse(message);
      if (channel === 'payment:approved') {
        // Emit to specific parent's room
        io.to(`parent:${data.parentId}`).emit('payments:approved', {
          childId: data.childId,
          paymentId: data.paymentId,
          amount: data.amount,
          balance: data.balance,
          totalPaid: data.totalPaid,
        });
        // Notify all admins
        io.to('admins').emit('payment:status_changed', { paymentId: data.paymentId, status: 'approved' });
      } else if (channel === 'payment:rejected') {
        io.to(`parent:${data.parentId}`).emit('payment:rejected', {
          paymentId: data.paymentId,
          reason: data.reason,
        });
        io.to('admins').emit('payment:status_changed', { paymentId: data.paymentId, status: 'rejected' });
      } else if (channel === 'announcement:new') {
        io.emit('announcement:new', data);
      }
    } catch (err) {
      logger.error('Socket message processing error:', err);
    }
  });

  // Authentication middleware
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth.token || socket.handshake.headers.authorization?.split(' ')[1];
      if (!token) return next(new Error('No token'));

      const decoded = verifyAccessToken(token);
      const userResult = await query(
        'SELECT id, name, email, role FROM users WHERE id = $1',
        [decoded.userId]
      );

      if (!userResult.rows.length) return next(new Error('User not found'));
      socket.user = userResult.rows[0];
      next();
    } catch (err) {
      next(new Error('Authentication failed'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.user;
    logger.info(`Socket connected: ${user.id} (${user.role})`);

    // Join user-specific room for targeted notifications
    socket.join(`parent:${user.id}`);
    if (user.role === 'admin') socket.join('admins');
    socket.join('general'); // For announcements

    // Chat events
    socket.on('chat:message', async (data) => {
      try {
        const { message, type = 'text', fileUrl } = data;
        if (!message && !fileUrl) return;

        // Sanitize message
        const xss = require('xss');
        const sanitized = xss(message || '');

        const result = await query(
          `INSERT INTO chat_messages (user_id, message, type, file_url) VALUES ($1, $2, $3, $4) RETURNING *`,
          [user.id, sanitized, type, fileUrl || null]
        );

        const msg = result.rows[0];

        // Broadcast to all connected users
        io.emit('chat:message', {
          id: msg.id,
          userId: user.id,
          userName: user.name,
          userRole: user.role,
          message: msg.message,
          type: msg.type,
          fileUrl: msg.file_url,
          createdAt: msg.created_at,
        });
      } catch (err) {
        logger.error('Chat message error:', err);
        socket.emit('error', { message: 'Failed to send message' });
      }
    });

    socket.on('chat:typing', (data) => {
      socket.broadcast.emit('chat:typing', {
        userId: user.id,
        userName: user.name,
        isTyping: data.isTyping,
      });
    });

    socket.on('disconnect', (reason) => {
      logger.info(`Socket disconnected: ${user.id} (${reason})`);
      socket.broadcast.emit('chat:typing', {
        userId: user.id,
        userName: user.name,
        isTyping: false,
      });
    });
  });

  logger.info('Socket.io initialized');
  return io;
}

function getIO() {
  if (!io) throw new Error('Socket.io not initialized');
  return io;
}

module.exports = { initializeSocket, getIO };
