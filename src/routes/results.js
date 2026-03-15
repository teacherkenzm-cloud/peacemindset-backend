const express = require('express');
const { body } = require('express-validator');
const multer = require('multer');
const router = express.Router();
const { authenticate, requireAdmin, requirePasswordChanged } = require('../middleware/auth');
const validate = require('../middleware/validate');
const ctrl = require('../controllers/results.controller');

// Memory storage for CSV processing
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

router.use(authenticate, requirePasswordChanged);

// Admin: upload results
router.post('/upload',
  requireAdmin,
  upload.single('file'),
  body('term').notEmpty().withMessage('Term required'),
  validate,
  ctrl.uploadResults
);

// Get results for a child
router.get('/:childId', ctrl.getChildResults);

// Download PDF report card
router.get('/:childId/download', ctrl.downloadResultPDF);

module.exports = router;
