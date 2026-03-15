const express = require('express');
const { body } = require('express-validator');
const router = express.Router();
const { authenticate, requireAdmin } = require('../middleware/auth');
const validate = require('../middleware/validate');
const ctrl = require('../controllers/admin.controller');
const paymentCtrl = require('../controllers/payments.controller');

router.use(authenticate, requireAdmin);

router.get('/stats', ctrl.getDashboardStats);
router.get('/settings', ctrl.getSettings);
router.get('/parents', ctrl.getParents);
router.get('/payments', paymentCtrl.adminGetPayments);
router.get('/reports/payments', ctrl.exportPaymentsReport);

router.post('/mobile-numbers',
  body('mtn').optional().matches(/^0\d{9}$/),
  body('airtel').optional().matches(/^0\d{9}$/),
  body('zamtel').optional(),
  validate,
  ctrl.updateMobileNumbers
);

router.post('/fees',
  body('termFee').optional().isFloat({ min: 1 }),
  body('monthlyFee').optional().isFloat({ min: 1 }),
  validate,
  ctrl.updateFees
);

module.exports = router;
