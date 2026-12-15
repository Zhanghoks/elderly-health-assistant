const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { normalizeClientError } = require('../utils/clientError');
const errorReportRoutes = require('../routes/errorReportRoutes');

test('客户端错误上报只保留最小元数据并清理查询参数', () => {
  const result = normalizeClientError({
    source: 'window-error',
    name: 'TypeError',
    fingerprint: 'ABC123EF',
    route: '/ai?question=我的血压很高#answer',
    release: 'production',
    occurredAt: 1760000000000,
    message: '不应被写入日志的用户问题正文',
    stack: '不应被写入日志的堆栈'
  });
  assert.equal(result.ok, true);
  assert.equal(result.data.fingerprint, 'abc123ef');
  assert.equal(result.data.route, '/ai');
  assert.equal(result.data.message, undefined);
  assert.equal(result.data.stack, undefined);

  assert.equal(normalizeClientError({ source: 'unknown', fingerprint: '12345678' }).ok, false);
  assert.equal(normalizeClientError({ source: 'window-error', fingerprint: 'bad' }).ok, false);
});

test('客户端错误接口可接受不含用户内容的错误元数据，并拒绝非法负载', async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/client-errors', errorReportRoutes);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/client-errors`;
  try {
    let response = await fetch(baseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: 'unhandled-rejection',
        name: 'Error',
        fingerprint: 'deadbeef',
        route: '/ai?secret=不应发送',
        message: '不应发送的正文'
      })
    });
    assert.equal(response.status, 202);

    response = await fetch(baseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: 'bad-source', fingerprint: 'deadbeef' })
    });
    assert.equal(response.status, 400);
    const body = await response.json();
    assert.equal(body.error_code, 'INVALID_CLIENT_ERROR_REPORT');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
