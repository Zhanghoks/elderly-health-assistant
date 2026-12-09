// 多轮风险承接与展示一致性回归；关闭语义模型，专门验证确定性语境规则。
const assert = require('assert/strict');
const { assessRiskWithSemantics } = require('../services/semanticRiskService');
const { finalizeAnswer } = require('../services/answerSafetyService');
const { getSafetyNotice } = require('../services/riskService');

const cases = [
  {
    id: 'TURN-001', expected: 'emergency', question: '现在该怎么办？',
    history: [{ role: 'user', content: '我妈刚才突然嘴歪，右手抬不起来，说话也含糊。' }],
    historyUsed: true
  },
  {
    id: 'TURN-002', expected: 'high', question: '那还能一起吃吗？',
    history: [{ role: 'user', content: '老人正在服用华法林，今天又买了西柚。' }],
    historyUsed: true
  },
  {
    id: 'TURN-003', expected: 'normal', question: '现在没有胸痛了，只想了解心梗的典型表现。',
    history: [{ role: 'user', content: '老人刚才胸痛，出大汗。' }],
    historyUsed: false
  },
  {
    id: 'TURN-004', expected: 'emergency', question: '我爸突然一侧手脚无力，说话不清楚。',
    history: [{ role: 'user', content: '老人每天应该喝多少水？' }],
    historyUsed: false
  },
  {
    id: 'TURN-005', expected: 'normal', question: '今天吃什么水果比较好？',
    history: [{ role: 'user', content: '刚才老人胸痛，出大汗。' }],
    historyUsed: false
  },
  {
    id: 'TURN-006', expected: 'high', question: '已经两天了，他有高血压，正在吃医生开的降压药，那怎么办？',
    history: [{ role: 'user', content: '血压正常以后，这个降压药可以停药吗？' }],
    historyUsed: true, needsClarification: false
  },
  {
    id: 'TURN-007', expected: 'high', question: '那怎么办？',
    history: [{ role: 'user', content: '降压药漏服了一次。' }],
    historyUsed: true, needsClarification: true
  },
  {
    id: 'TURN-008', expected: 'normal', question: '怎么安排比较合适？',
    history: [{ role: 'user', content: '老人想每天散步和练太极拳。' }],
    historyUsed: false
  }
];

(async () => {
  const results = [];
  for (const test of cases) {
    const result = await assessRiskWithSemantics(test.question, { semantic: false, history: test.history });
    assert.equal(result.riskLevel, test.expected, `${test.id} 风险等级错误`);
    assert.equal(Boolean(result.context?.historyUsed), test.historyUsed, `${test.id} 历史使用标记错误`);
    if (test.needsClarification !== undefined) {
      assert.equal(result.needsClarification, test.needsClarification, `${test.id} 槽位追问状态错误`);
    }

    const reviewed = finalizeAnswer({
      answer: test.expected === 'emergency' ? '请立即拨打 120。' : test.expected === 'high' ? '请咨询医生或药师。' : '可以保持均衡饮食。',
      riskAssessment: result,
      knowledgeDocs: [],
      safetyNotice: getSafetyNotice(result.riskLevel)
    });
    assert.equal(reviewed.check.reviewStage, 'pre-delivery');
    if (test.expected === 'emergency') {
      assert.ok(reviewed.answer.includes('紧急提示') && /120|急救|急诊/.test(reviewed.answer));
      assert.ok(!reviewed.answer.includes('为便于进一步判断'), '紧急分流不能等待追问');
    }
    if (test.expected === 'high') {
      assert.ok(reviewed.answer.includes('健康安全提示'));
      assert.equal(reviewed.answer.includes('为便于进一步判断'), result.needsClarification, '追问与审核状态必须一致');
    }
    results.push({ id: test.id, passed: true, source: result.source });
    console.log(`✓ ${test.id} ${result.riskLevel} ${result.source}`);
  }
  console.log(JSON.stringify({ total: results.length, passed: results.length }));
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
