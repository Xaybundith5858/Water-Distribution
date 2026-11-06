const { Router } = require('express');
const { sequelize } = require('../models');
const { authenticate } = require('../middlewares/auth');
const authController = require('../controllers/authController');

const router = Router();

router.get('/health', async (req, res) => {
  await sequelize.query('SELECT 1');
  res.json({ ok: true });
});

router.post('/auth/login', authController.login);
router.get('/auth/me', authenticate, authController.me);

module.exports = router;
