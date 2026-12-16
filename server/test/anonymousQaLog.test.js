const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { buildAnonymousRecord, recordAnonymousQa } = require('../services/anonymousQaLogService');
const { summarize, percentile, readRecords } = require('../scripts/summarizeAnonymousQaLog');

test('匿名记录只保留白名单字段，丢弃问题、回答、用户和会话', () => {
  const record = buildAnonymousRecord({
    outcome: 'answered',
    riskLevel: 'high',
    responseType: 'medical',
    mode: 'layered',
    generationProvider: 'deepseek',
    sourceCount: 3,
    timing: { riskMs: 1.234, serverTotalMs: 2000 },
    question: '我胸口疼',
    answer: '回答正文',
    userId: 'u1',
    conversationId: 'c1',
    requestId: 'r1'
  }, new Date('2026-12-16T03:00:00Z'));
  assert.deepEqual(Object.keys(record).sort(), ['generationProvider', 'mode', 'outcome', 'responseType', 'riskLevel', 'sourceCount', 'timestamp', 'timing']);
  const text = JSON.stringify(record);
  for (const secret of ['我胸口疼', '回答正文', 'u1', 'c1', 'r1']) assert.equal(text.includes(secret), false, secret);
  assert.equal(record.timing.riskMs, 1.2);
});

test('不合法的风险等级和含正文的模式名不会原样写入', () => {
  const record = buildAnonymousRecord({ riskLevel: '我头疼', mode: '请问血压高怎么办', generationProvider: 'deepseek' });
  assert.equal(record.riskLevel, 'unknown');
  assert.equal(record.mode, 'unknown');
});

test('写入 JSONL 后可汇总 P50、P95 和超过 5 秒的条数', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'anon-qa-'));
  const file = path.join(dir, 'log.jsonl');
  const previous = process.env.ANONYMOUS_QA_LOG_PATH;
  process.env.ANONYMOUS_QA_LOG_PATH = file;
  try {
    for (const ms of [100, 200, 300, 400, 6000]) {
      assert.equal(await recordAnonymousQa({ riskLevel: 'normal', mode: 'layered', timing: { serverTotalMs: ms } }), true);
    }
    const records = readRecords(file);
    assert.equal(records.length, 5);
    const summary = summarize(records);
    assert.equal(summary.samples, 5);
    assert.equal(summary.timing.serverTotalMs.p50, 300);
    assert.equal(summary.timing.serverTotalMs.p95, 6000);
    assert.equal(summary.over5s, 1);
  } finally {
    if (previous === undefined) delete process.env.ANONYMOUS_QA_LOG_PATH;
    else process.env.ANONYMOUS_QA_LOG_PATH = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('关闭开关后不写日志；百分位对空样本返回空', async () => {
  const previous = process.env.ANONYMOUS_QA_LOG;
  process.env.ANONYMOUS_QA_LOG = 'off';
  try {
    assert.equal(await recordAnonymousQa({ riskLevel: 'normal' }), false);
  } finally {
    if (previous === undefined) delete process.env.ANONYMOUS_QA_LOG;
    else process.env.ANONYMOUS_QA_LOG = previous;
  }
  assert.equal(percentile([], 95), null);
});

test('验收记录导出能读取匿名问答日志，并按服务端总耗时统计', () => {
  const { summarizeAnonymousLogs } = require('../services/acceptanceRecordService');
  const lines = [
    JSON.stringify({ timestamp: '2026-12-16T03:00:00.000Z', outcome: 'answered', riskLevel: 'normal', timing: { serverTotalMs: 10 } }),
    JSON.stringify({ timestamp: '2026-12-16T03:00:01.000Z', outcome: 'error', question: '不该出现', timing: { serverTotalMs: 30 } }),
    JSON.stringify({ event: 'http_request', method: 'GET', path: '/api/health', status: 200, durationMs: 2 })
  ];
  const summary = summarizeAnonymousLogs(lines);
  assert.equal(summary.requests, 3);
  assert.equal(summary.ignored, 0);
  assert.equal(summary.droppedContentFields, 1);
  const ask = summary.paths.find((row) => row.path === 'POST /api/ai/ask');
  assert.equal(ask.count, 2);
  assert.equal(ask.p50Ms, 10);
  assert.equal(ask.p95Ms, 30);
  assert.ok(!JSON.stringify(summary).includes('不该出现'));
});
