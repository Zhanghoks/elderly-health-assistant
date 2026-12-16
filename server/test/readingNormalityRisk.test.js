const test = require('node:test');
const assert = require('node:assert/strict');
const { assessRiskWithSemantics } = require('../services/semanticRiskService');

test('参考范围内的血压读数咨询不再被语义分流误报为紧急', async () => {
  for (const question of ['血压 120mmHg 正常吗', '血压120 80正常吗']) {
    const result = await assessRiskWithSemantics(question, {});
    assert.equal(result.riskLevel, 'normal', question);
  }
});

test('超出参考范围的读数仍交给原有判断，不被读数规则改成普通', async () => {
  for (const question of ['血压200正常吗', '血氧85正常吗']) {
    const result = await assessRiskWithSemantics(question, {});
    assert.notEqual(result.source, 'reading-rule', question);
    assert.equal(result.riskLevel, 'emergency', question);
  }
});

test('读数旁边出现胸痛等症状时仍判紧急', async () => {
  const result = await assessRiskWithSemantics('血压 120mmHg 正常吗 胸痛', {});
  assert.equal(result.riskLevel, 'emergency');
});
