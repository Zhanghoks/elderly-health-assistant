const assert = require('assert');
const axios = require('axios');
const DietPlan = require('../models/DietPlan');
const dietController = require('../controllers/dietController');

function createResponse() {
  return {
    statusCode: 200,
    payload: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.payload = payload;
      return this;
    }
  };
}

function mockPlans(plans, capture) {
  DietPlan.find = (query) => {
    capture.query = query;
    return {
      sort: () => ({
        limit: () => ({
          lean: async () => plans
        })
      })
    };
  };
}

(async () => {
  const originalFind = DietPlan.find;
  const originalPost = axios.post;
  const capture = { query: null, aiCalls: 0, prompt: '' };

  try {
    assert.strictEqual(dietController.hasDietIntakeData([]), false);
    assert.strictEqual(dietController.hasDietIntakeData([
      { caloriesTarget: 2000, breakfast: {}, lunch: {}, dinner: {}, snacks: {} }
    ]), false);
    assert.strictEqual(dietController.hasDietIntakeData([
      { breakfast: { description: '燕麦粥', calories: 180 } }
    ]), true);

    axios.post = async () => {
      capture.aiCalls += 1;
      throw new Error('无数据时不应调用 AI');
    };

    mockPlans([], capture);
    let res = createResponse();
    await dietController.getDietAdvice({ user: { userId: 'user-a' }, body: {} }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.payload.code, 'NO_DIET_DATA');
    assert.strictEqual(res.payload.data, null);
    assert.match(res.payload.message, /还没有填入饮食数据/);

    mockPlans([{ planDate: new Date(), caloriesTarget: 2000, breakfast: {} }], capture);
    res = createResponse();
    await dietController.getDietAdvice({ user: { userId: 'user-a' }, body: {} }, res);
    assert.strictEqual(res.payload.code, 'NO_DIET_DATA');
    assert.strictEqual(capture.aiCalls, 0);

    mockPlans([{
      planDate: new Date('2026-12-04T08:00:00+08:00'),
      caloriesTarget: 1800,
      breakfast: { description: '燕麦粥和鸡蛋', calories: 320 }
    }], capture);
    axios.post = async (url, payload) => {
      capture.aiCalls += 1;
      capture.prompt = payload.messages[1].content;
      return { data: { choices: [{ message: { content: '建议午餐增加绿叶蔬菜。' } }] } };
    };
    res = createResponse();
    await dietController.getDietAdvice({
      user: { userId: 'user-a' },
      body: { userId: 'another-user', dietary_preferences: '少盐' }
    }, res);
    assert.strictEqual(capture.query.userId, 'user-a');
    assert.strictEqual(capture.aiCalls, 1);
    assert.match(capture.prompt, /燕麦粥和鸡蛋/);
    assert.match(capture.prompt, /少盐/);
    assert.strictEqual(res.payload.data.advice, '建议午餐增加绿叶蔬菜。');

    console.log('饮食 AI 建议测试通过：无记录、空计划均不调用 AI；有餐食数据时使用当前用户真实记录。');
  } finally {
    DietPlan.find = originalFind;
    axios.post = originalPost;
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
