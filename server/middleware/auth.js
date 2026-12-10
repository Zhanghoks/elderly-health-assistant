const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('../models/User');
const { JWT_SECRET } = require('../config/jwt');
const demoStore = require('../services/localDemoStore');

// 从 Authorization header 提取 Token（不支持 query 传参，避免 Token 泄露到日志/浏览器历史）
const extractToken = (req) => {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    return header.slice(7);
  }
  return null;
};

// 认证中间件 - 验证 JWT Token
const auth = (req, res, next) => {
  try {
    const token = extractToken(req);

    if (!token) {
      return res.status(401).json({
        success: false,
        message: '未提供认证 Token',
        error_code: 'NO_TOKEN'
      });
    }

    // 验证 token
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({
        success: false,
        message: 'Token 已过期',
        error_code: 'TOKEN_EXPIRED'
      });
    }

    if (error.name === 'JsonWebTokenError') {
      return res.status(401).json({
        success: false,
        message: 'Token 无效',
        error_code: 'INVALID_TOKEN'
      });
    }

    res.status(401).json({
      success: false,
      message: '认证失败',
      error_code: 'AUTHENTICATION_FAILED'
    });
  }
};

// 可选的认证中间件 - 不要求必须提供 token
const optionalAuth = (req, res, next) => {
  try {
    const token = extractToken(req);

    if (token) {
      const decoded = jwt.verify(token, JWT_SECRET);
      req.user = decoded;
    }
  } catch (error) {
    // 忽略错误，继续处理
  }

  next();
};

// 角色实时从数据库读取，角色撤销或账号停用后无需等待旧 Token 过期。
const requireRole = (...roles) => async (req, res, next) => {
  try {
    const isDemo = demoStore.isDemoFallbackActive();
    if (!isDemo && !mongoose.Types.ObjectId.isValid(req.user?.userId)) {
      return res.status(401).json({ success: false, message: '登录凭证无效，请重新登录', error_code: 'INVALID_TOKEN' });
    }
    const user = isDemo
      ? demoStore.users.find((u) => String(u._id) === String(req.user?.userId))
      : await User.findById(req.user?.userId).select('role isActive');
    if (!user || !user.isActive) {
      return res.status(401).json({ success: false, message: '用户不存在或已停用', error_code: 'USER_UNAVAILABLE' });
    }
    if (!roles.includes(user.role)) {
      return res.status(403).json({ success: false, message: '当前账号没有此操作权限', error_code: 'FORBIDDEN' });
    }
    req.currentUser = user;
    req.user.role = user.role;
    next();
  } catch (error) {
    res.status(500).json({ success: false, message: '权限校验失败', error_code: 'AUTHORIZATION_FAILED' });
  }
};

module.exports = {
  auth,
  optionalAuth,
  requireRole
};
