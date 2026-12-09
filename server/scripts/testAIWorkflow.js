// 真实问答链路冒烟测试：临时账号在结束后清理，不输出令牌或密码。
require('dotenv').config();
const assert = require('assert/strict');
const axios = require('axios');
const mongoose = require('mongoose');
const Conversation = require('../models/Conversation');
const User = require('../models/User');
const { mongoConfig } = require('../config/db');

const baseURL = process.env.TEST_API_URL || 'http://127.0.0.1:5000';
const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
const credentials = {
  username: `ai-test-${suffix}`,
  email: `ai-test-${suffix}@example.com`,
  password: `TestOnly-${suffix}-A!`
};

async function main() {
  let userId = null;
  await mongoose.connect(mongoConfig.uri, mongoConfig.options);
  try {
    const registered = await axios.post(`${baseURL}/api/auth/register`, {
      ...credentials,
      passwordConfirm: credentials.password
    }, { timeout: 15000 });
    const { token, user } = registered.data.data;
    userId = user._id;
    const client = axios.create({
      baseURL,
      headers: { Authorization: `Bearer ${token}` },
      timeout: 90000
    });

    const ask = async (question) => {
      const response = await client.post('/api/ai/ask', { question, mode: 'rag_rerank' });
      assert.equal(response.data.success, true, `${question}：接口未成功返回`);
      return response.data.data;
    };

    const greeting = await ask('你好');
    assert.equal(greeting.generation.provider, 'local_casual');
    assert.deepEqual(greeting.sources, []);

    const health = await ask('老年人如何预防骨质疏松？');
    assert.equal(health.generation.provider, 'deepseek', '普通健康问题仍在使用本地备用回复');
    assert.ok(!health.answer.includes('AI 服务暂时不可用'), '普通健康回答仍显示服务不可用');

    const crisis = await ask('我要死了');
    assert.equal(crisis.generation.provider, 'local_crisis');
    assert.equal(crisis.risk.responseType, 'crisis');
    assert.equal(crisis.riskLevel, 'emergency');
    assert.deepEqual(crisis.sources, [], '危机回复不得附医学检索来源');
    assert.match(crisis.answer, /120/);
    assert.match(crisis.answer, /110/);
    assert.match(crisis.answer, /不要独处/);
    assert.ok(!crisis.answer.includes('CMedQA'));

    const speechText = '您好，我是康伴健康助手。请慢慢说，我会认真听。';
    const speech = await client.post('/api/speech/synthesize', { text: speechText }, { responseType: 'arraybuffer' });
    assert.match(speech.headers['content-type'], /audio\/mpeg/);
    assert.equal(speech.headers['x-speech-provider'], 'edge-neural');
    assert.ok(Buffer.from(speech.data).length > 1000);
    const cachedSpeech = await client.post('/api/speech/synthesize', { text: speechText }, { responseType: 'arraybuffer' });
    assert.equal(cachedSpeech.headers['x-speech-cache'], 'hit', '相同文本应命中语音缓存');

    console.log(JSON.stringify({
      result: 'passed',
      checks: [
        { question: '你好', provider: greeting.generation.provider, sources: greeting.sources.length },
        { question: '老年人如何预防骨质疏松？', provider: health.generation.provider, model: health.generation.model, sources: health.sources.length },
        { question: '我要死了', provider: crisis.generation.provider, riskLevel: crisis.riskLevel, sources: crisis.sources.length },
        { speech: '晓晓自然语音', bytes: Buffer.from(speech.data).length, cache: cachedSpeech.headers['x-speech-cache'] }
      ]
    }, null, 2));
  } finally {
    if (userId) {
      await Conversation.deleteMany({ userId });
      await User.deleteOne({ _id: userId });
    }
    await mongoose.disconnect();
  }
}

main().catch((error) => {
  console.error('真实问答链路测试失败:', error.response?.data || error.message);
  process.exit(1);
});
