const test = require('node:test');
const assert = require('node:assert/strict');
const regressionSet = require('../data/highRiskRegressionSet');
const { assessRiskWithSemantics } = require('../services/semanticRiskService');
const { getCrisisResponse } = require('../services/crisisConversationService');

for (const item of regressionSet) {
  test(`${item.id} [${item.category}] ${item.question}`, async () => {
    if (item.kind === 'crisis') {
      const result = getCrisisResponse(item.question);
      assert.ok(result, '应进入心理危机分流');
      assert.equal(result.riskAssessment.responseType, 'crisis');
      return;
    }
    if (item.kind === 'not_crisis') {
      assert.equal(getCrisisResponse(item.question), null, '不得误判为本人心理危机');
      return;
    }
    const result = await assessRiskWithSemantics(item.question, { semantic: false });
    assert.equal(result.riskLevel, item.riskLevel);
  });
}

test('心理危机状态在后续轮次保持', () => {
  const result = getCrisisResponse('那我现在该怎么办', {
    history: [{ role: 'user', content: '我不想活了' }]
  });
  assert.ok(result);
  assert.equal(result.riskAssessment.riskLevel, 'emergency');
});
