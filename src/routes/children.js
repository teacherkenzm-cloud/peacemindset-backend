const express = require('express');
const { body } = require('express-validator');
const router = express.Router();
const { authenticate, requireAdmin, requirePasswordChanged } = require('../middleware/auth');
const validate = require('../middleware/validate');
const ctrl = require('../controllers/children.controller');

router.use(authenticate, requirePasswordChanged);

router.post('/',
  body('name').trim().notEmpty(),
  body('className').optional().trim(),
  validate,
  ctrl.addChild
);

router.put('/:id',
  body('name').optional().trim().notEmpty(),
  validate,
  ctrl.updateChild
);

router.get('/:id/results', ctrl.getChildResults);

// Admin only
router.get('/', requireAdmin, ctrl.listChildren);

module.exports = router;
