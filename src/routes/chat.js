const express = require('express');
const multer = require('multer');
const router = express.Router();
const { authenticate, requireAdmin, requirePasswordChanged } = require('../middleware/auth');
const { paymentUploader } = require('../utils/storage');
const ctrl = require('../controllers/chat.controller');

router.use(authenticate, requirePasswordChanged);

router.get('/history', ctrl.getChatHistory);
router.delete('/:id', requireAdmin, ctrl.deleteMessage);

// Upload chat file/image
router.post('/upload', paymentUploader.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file' });
  res.json({ fileUrl: req.file.key || req.file.location, fileName: req.file.originalname });
});

module.exports = router;
