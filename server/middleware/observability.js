const crypto = require('crypto');
const { logEvent } = require('../utils/logger');

// 为每次请求生成可关联的 requestId，并只记录方法、路径、状态和耗时。
function requestContext(req, res, next) {
  const incomingId = String(req.headers['x-request-id'] || '');
  const requestId = /^[A-Za-z0-9_-]{8,80}$/.test(incomingId)
    ? incomingId
    : crypto.randomUUID();
  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  const path = String(req.originalUrl || req.url || '/').split('?')[0];
  const startedAt = process.hrtime.bigint();
  res.on('finish', () => {
    if (path === '/api/health') return;
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
    logEvent(res.statusCode >= 500 ? 'error' : 'info', 'http_request', {
      requestId,
      method: req.method,
      path,
      status: res.statusCode,
      durationMs: Math.round(durationMs * 10) / 10
    });
  });
  next();
}

module.exports = { requestContext };
