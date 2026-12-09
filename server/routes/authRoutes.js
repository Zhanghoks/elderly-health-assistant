const express = require('express');
const rateLimit = require('express-rate-limit');
const router = express.Router();
const authController = require('../controllers/authController');
const { auth } = require('../middleware/auth');

// 登录/注册限流：防暴力破解与批量注册（每 IP 15 分钟最多 20 次）
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: '尝试次数过多，请 15 分钟后再试',
    error_code: 'RATE_LIMITED'
  }
});

// 公开路由
// 用户注册
router.post('/register', authLimiter, authController.register);

// 用户登录
router.post('/login', authLimiter, authController.login);

// 需要认证的路由
// 获取当前用户信息
router.get('/current', auth, authController.getCurrentUser);

// 获取用户资料
router.get('/profile', auth, authController.getProfile);

// 更新用户信息
router.put('/profile', auth, authController.updateProfile);

// 修改密码
router.post('/change-password', auth, authController.changePassword);

// 登出
router.post('/logout', auth, authController.logout);

module.exports = router;
