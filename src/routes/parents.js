// parents.js
const express = require('express');
const router = express.Router();
const { authenticate, requireParent, requirePasswordChanged } = require('../middleware/auth');
const ctrl = require('../controllers/parents.controller');

router.use(authenticate, requirePasswordChanged);
router.get('/me', ctrl.getMe);
router.get('/notifications', ctrl.getNotifications);
router.get('/children/:childId/balance', ctrl.getBalance);

module.exports = router;
