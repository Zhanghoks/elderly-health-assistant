const test = require('node:test');
const assert = require('node:assert/strict');
const { assessRisk } = require('../services/riskService');
const { assessRiskWithSemantics } = require('../services/semanticRiskService');

test('血压值和食用量中的 120 不再判为紧急', () => {
  for (const question of [
    '血压120mmHg算正常吗？',
    '收缩压120算高血压吗',
    '每天吃肉120-200克够不够',
    '正常血压是低于120吗',
    '血压是120/80正常吗'
  ]) {
    const result = assessRisk(question);
    assert.equal(result.riskLevel, 'normal', question);
    assert.equal(result.matchedKeywords.includes('120'), false, question);
  }
});

test('拨打或呼叫 120 仍判为紧急', () => {
  for (const question of ['请立即拨打120', '快打120', '呼叫120急救', '120']) {
    const result = assessRisk(question);
    assert.equal(result.riskLevel, 'emergency', question);
    assert.equal(result.matchedKeywords.includes('120'), true, question);
  }
});

test('胸痛急症仍由症状关键词判为紧急', () => {
  const result = assessRisk('老人胸口剧痛出大汗怎么办？');
  assert.equal(result.riskLevel, 'emergency');
});

test('问答分流路径上血压 120 不再因数字被判为紧急', async () => {
  const bloodPressure = await assessRiskWithSemantics('血压120mmHg算正常吗？', { semantic: false });
  assert.equal(bloodPressure.riskLevel, 'normal');
  const call = await assessRiskWithSemantics('请立即拨打120', { semantic: false });
  assert.equal(call.riskLevel, 'emergency');
});
