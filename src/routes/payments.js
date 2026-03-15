const express = require('express');
const { body } = require('express-validator');
const router = express.Router();
const { authenticate, requireAdmin, requirePasswordChanged } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { paymentUploader } = require('../utils/storage');
const ctrl = require('../controllers/payments.controller');

router.use(authenticate, requirePasswordChanged);

// Parent: submit payment
router.post('/submit',
  paymentUploader.single('screenshot'),
  body('childId').notEmpty().withMessage('Child ID required'),
  body('amount').isFloat({ min: 1 }).withMessage('Valid amount required'),
  body('network').isIn(['MTN', 'Airtel', 'Zamtel', 'ZedMobile']).withMessage('Valid network required'),
  validate,
  ctrl.submitPayment
);

// Parent: get own payments
router.get('/me', ctrl.getMyPayments);

// Get single payment
router.get('/:id', ctrl.getPayment);

// Admin: approve/reject
router.post('/:id/approve', requireAdmin, ctrl.approvePayment);
router.post('/:id/reject',
  requireAdmin,
  body('reason').optional().trim(),
  validate,
  ctrl.rejectPayment
);

module.exports = router;
