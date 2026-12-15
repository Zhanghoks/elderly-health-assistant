const express = require('express');
const rateLimit = require('express-rate-limit');
const { optionalAuth } = require('../middleware/auth');
const { normalizeClientError } = require('../utils/clientError');
const { logEvent } = require('../utils/logger');

const router = express.Router();
const clientErrorLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: true,
  message: {
    success: false,
    message: '错误上报过于频繁，请稍后再试',
    error_code: 'CLIENT_ERROR_RATE_LIMITED'
  }
});

// 登录页也可能出现错误，因此这里只做可选认证；不信任任何客户端健康内容。
router.post('/', optionalAuth, clientErrorLimiter, (req, res) => {
  const normalized = normalizeClientError(req.body);
  if (!normalized.ok) {
    return res.status(400).json({
      success: false,
      message: '错误上报格式不正确',
      error_code: 'INVALID_CLIENT_ERROR_REPORT'
    });
  }
  logEvent('error', 'client_error', {
    requestId: req.requestId,
    authenticated: Boolean(req.user?.userId),
    ...normalized.data
  });
  return res.status(202).json({ success: true });
});

module.exports = router;
