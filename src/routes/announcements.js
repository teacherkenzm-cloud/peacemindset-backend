// announcements.js
const express = require('express');
const { body } = require('express-validator');
const router = express.Router();
const { authenticate, requireAdmin, requirePasswordChanged } = require('../middleware/auth');
const validate = require('../middleware/validate');
const ctrl = require('../controllers/announcements.controller');

router.use(authenticate, requirePasswordChanged);

router.get('/', ctrl.getAnnouncements);

router.post('/',
  requireAdmin,
  body('title').trim().notEmpty(),
  body('body').trim().notEmpty(),
  validate,
  ctrl.createAnnouncement
);

module.exports = router;
