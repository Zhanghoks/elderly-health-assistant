const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const http = require('http');
const express = require('express');
const jwt = require('jsonwebtoken');
const speechRoutes = require('../routes/speechRoutes');
const { JWT_SECRET } = require('../config/jwt');
const {
  buildTencentHeaders,
  parsePcmWav,
  buildTencentPayload,
  recognizeAudio
} = require('../services/speechRecognitionService');
const { getSpeechCapabilities } = require('../config/speech');

function buildWav({ seconds = 1, sampleRate = 16000, channels = 1, bits = 16 } = {}) {
  const dataSize = Math.round(seconds * sampleRate * channels * (bits / 8));
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(channels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * channels * (bits / 8), 28);
  buffer.writeUInt16LE(channels * (bits / 8), 32);
  buffer.writeUInt16LE(bits, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataSize, 40);
  return buffer;
}

function expectedSignedHeaders({ payload, secretId, secretKey, timestamp, host }) {
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10);
  const contentType = 'application/json; charset=utf-8';
  const canonical = `POST\n/\n\ncontent-type:${contentType}\nhost:${host}\n\ncontent-type;host\n${crypto.createHash('sha256').update(payload).digest('hex')}`;
  const scope = `${date}/asr/tc3_request`;
  const stringToSign = `TC3-HMAC-SHA256\n${timestamp}\n${scope}\n${crypto.createHash('sha256').update(canonical).digest('hex')}`;
  const secretDate = crypto.createHmac('sha256', `TC3${secretKey}`).update(date).digest();
  const secretService = crypto.createHmac('sha256', secretDate).update('asr').digest();
  const secretSigning = crypto.createHmac('sha256', secretService).update('tc3_request').digest();
  const signature = crypto.createHmac('sha256', secretSigning).update(stringToSign).digest('hex');
  return `TC3-HMAC-SHA256 Credential=${secretId}/${scope}, SignedHeaders=content-type;host, Signature=${signature}`;
}

test('16k 单声道 16 位 WAV 可解析并计算时长', () => {
  const wav = buildWav({ seconds: 1.5 });
  const info = parsePcmWav(wav);
  assert.equal(info.sampleRate, 16000);
  assert.equal(info.channels, 1);
  assert.equal(info.bitsPerSample, 16);
  assert.equal(info.durationSeconds, 1.5);
});

test('非 WAV、空音频和超长音频会被拒绝', () => {
  assert.throws(() => parsePcmWav(Buffer.from('not a wav file '.repeat(10))), /WAV/);
  assert.throws(() => parsePcmWav(buildWav({ seconds: 0.05 })), /太短/);
  assert.throws(() => parsePcmWav(buildWav({ seconds: 61 })), /不能超过 60 秒/);
});

test('腾讯云 TC3 签名与独立重算一致', () => {
  const payload = '{"EngSerViceType":"16k_zh_dialect","SourceType":1}';
  const timestamp = 1760000000;
  const host = 'asr.tencentcloudapi.com';
  const headers = buildTencentHeaders({
    payload,
    secretId: 'AKIDtest',
    secretKey: 'test-secret-key',
    timestamp,
    host
  });
  assert.equal(
    headers.Authorization,
    expectedSignedHeaders({
      payload,
      secretId: 'AKIDtest',
      secretKey: 'test-secret-key',
      timestamp,
      host
    })
  );
  assert.equal(headers['X-TC-Action'], 'SentenceRecognition');
  assert.equal(headers['X-TC-Version'], '2019-06-14');
});

test('识别请求只包含 base64 音频及必要参数', () => {
  const wav = buildWav({ seconds: 0.5 });
  const payload = buildTencentPayload(wav, {
    engine: '16k_zh_dialect',
    hotwordList: '高血压|5,糖尿病|5'
  });
  assert.equal(payload.SourceType, 1);
  assert.equal(payload.VoiceFormat, 'wav');
  assert.equal(payload.DataLen, wav.length);
  assert.deepEqual(Buffer.from(payload.Data, 'base64'), wav);
  assert.equal(payload.HotwordList, '高血压|5,糖尿病|5');
  assert.equal(payload.EngSerViceType, '16k_zh_dialect');
});

test('未配置官方密钥时识别返回可降级错误，且不暴露密钥', async () => {
  const previousId = process.env.TENCENTCLOUD_SECRET_ID;
  const previousKey = process.env.TENCENTCLOUD_SECRET_KEY;
  delete process.env.TENCENTCLOUD_SECRET_ID;
  delete process.env.TENCENTCLOUD_SECRET_KEY;
  try {
    assert.equal(getSpeechCapabilities().available, false);
    await assert.rejects(
      () => recognizeAudio(buildWav({ seconds: 0.5 })),
      (error) => error.code === 'ASR_NOT_CONFIGURED' && error.statusCode === 503
    );
  } finally {
    if (previousId === undefined) delete process.env.TENCENTCLOUD_SECRET_ID;
    else process.env.TENCENTCLOUD_SECRET_ID = previousId;
    if (previousKey === undefined) delete process.env.TENCENTCLOUD_SECRET_KEY;
    else process.env.TENCENTCLOUD_SECRET_KEY = previousKey;
  }
});

test('完整识别适配层向兼容端点发送签名请求并解析转写', async () => {
  const previous = {
    id: process.env.TENCENTCLOUD_SECRET_ID,
    key: process.env.TENCENTCLOUD_SECRET_KEY,
    endpoint: process.env.TENCENT_ASR_ENDPOINT,
    engine: process.env.TENCENT_ASR_ENGINE
  };
  let received = null;
  const stub = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      received = {
        headers: req.headers,
        body: JSON.parse(body)
      };
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({
        Response: {
          Result: '我最近血压有点高',
          RequestId: 'mock-request-id',
          AudioDuration: 1000
        }
      }));
    });
  });
  const port = await new Promise((resolve) => {
    stub.listen(0, '127.0.0.1', () => resolve(stub.address().port));
  });
  process.env.TENCENTCLOUD_SECRET_ID = 'AKIDtest';
  process.env.TENCENTCLOUD_SECRET_KEY = 'test-secret-key';
  process.env.TENCENT_ASR_ENDPOINT = `http://127.0.0.1:${port}`;
  process.env.TENCENT_ASR_ENGINE = '16k_zh_medical';
  try {
    const wav = buildWav({ seconds: 0.5 });
    const result = await recognizeAudio(wav);
    assert.equal(result.text, '我最近血压有点高');
    assert.equal(result.engine, '16k_zh_medical');
    assert.ok(received);
    assert.match(received.headers.authorization, /^TC3-HMAC-SHA256 Credential=AKIDtest\//);
    assert.equal(received.headers['x-tc-action'], 'SentenceRecognition');
    assert.equal(received.body.SourceType, 1);
    assert.equal(received.body.EngSerViceType, '16k_zh_medical');
    assert.equal(received.body.DataLen, wav.length);
    assert.deepEqual(Buffer.from(received.body.Data, 'base64'), wav);
  } finally {
    await new Promise((resolve) => stub.close(resolve));
    if (previous.id === undefined) delete process.env.TENCENTCLOUD_SECRET_ID; else process.env.TENCENTCLOUD_SECRET_ID = previous.id;
    if (previous.key === undefined) delete process.env.TENCENTCLOUD_SECRET_KEY; else process.env.TENCENTCLOUD_SECRET_KEY = previous.key;
    if (previous.endpoint === undefined) delete process.env.TENCENT_ASR_ENDPOINT; else process.env.TENCENT_ASR_ENDPOINT = previous.endpoint;
    if (previous.engine === undefined) delete process.env.TENCENT_ASR_ENGINE; else process.env.TENCENT_ASR_ENGINE = previous.engine;
  }
});

test('语音入口未登录拒绝，登录后可查询能力', async () => {
  const app = express();
  app.use('/api/speech', speechRoutes);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/speech`;
  try {
    let response = await fetch(`${baseUrl}/capabilities`);
    assert.equal(response.status, 401);

    response = await fetch(`${baseUrl}/recognize`, {
      method: 'POST',
      headers: { 'Content-Type': 'audio/wav' },
      body: Buffer.alloc(64)
    });
    assert.equal(response.status, 401);

    const token = jwt.sign({ userId: 'speech-test-user', email: 'speech@test.local' }, JWT_SECRET, { expiresIn: '1h' });
    response = await fetch(`${baseUrl}/capabilities`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.data.provider, 'tencent-cloud');
    assert.equal(typeof body.data.available, 'boolean');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
