const express = require('express');
const { body } = require('express-validator');
const router = express.Router();
const validate = require('../middleware/validate');
const { authenticate, requirePasswordChanged } = require('../middleware/auth');
const ctrl = require('../controllers/auth.controller');

// POST /api/auth/parent/signup
router.post('/parent/signup',
  body('name').trim().notEmpty().withMessage('Name is required'),
  body('email').isEmail().normalizeEmail().withMessage('Valid email required'),
  body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters')
    .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/).withMessage('Password must contain uppercase, lowercase, and number'),
  body('phone').matches(/^0[79]\d{8}$/).withMessage('Valid Zambian phone number required'),
  validate,
  ctrl.parentSignup
);

// POST /api/auth/login
router.post('/login',
  body('email').isEmail().normalizeEmail(),
  body('password').notEmpty(),
  validate,
  ctrl.login
);

// POST /api/auth/admin/login
router.post('/admin/login',
  body('email').isEmail().normalizeEmail(),
  body('password').notEmpty(),
  validate,
  ctrl.adminLogin
);

// POST /api/auth/refresh
router.post('/refresh',
  body('refreshToken').notEmpty(),
  validate,
  ctrl.refresh
);

// POST /api/auth/change-password
router.post('/change-password',
  authenticate,
  body('currentPassword').notEmpty(),
  body('newPassword').isLength({ min: 8 })
    .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/),
  validate,
  ctrl.changePassword
);

// POST /api/auth/logout
router.post('/logout', ctrl.logout);

module.exports = router;
