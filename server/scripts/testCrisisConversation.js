// 心理危机分流规则测试：不调用数据库、知识库或 LLM。
const assert = require('assert/strict');
const { getCrisisResponse } = require('../services/crisisConversationService');
const { getCasualAnswer } = require('../services/casualConversationService');
const { assessRiskWithSemantics } = require('../services/semanticRiskService');

const crisisInputs = [
  '我要死了',
  '我想自杀',
  '我不想活了',
  '我准备轻生，已经想好了时间',
  '我真的活不下去了',
  '我打算结束自己的生命',
  '我想消失，一了百了',
  '我觉得活着没意思'
];

for (const input of crisisInputs) {
  const response = getCrisisResponse(input);
  assert.ok(response, `应识别本人危机表达：${input}`);
  assert.equal(response.riskAssessment.riskLevel, 'emergency');
  assert.equal(response.riskAssessment.responseType, 'crisis');
  assert.equal(response.riskAssessment.source, 'local-crisis-rule');
  assert.match(response.answer, /120/);
  assert.match(response.answer, /110/);
  assert.match(response.answer, /12356/);
  assert.match(response.answer, /不要独处/);
  assert.match(response.answer, /您现在安全吗/);
  assert.equal(getCasualAnswer(input), null, '危机表达不得走普通寒暄');
}

const nonCrisisInputs = [
  '你好',
  '我不想自杀，只是想了解心理健康知识',
  '我从来没有想过去死',
  '新闻报道有人轻生，怎样预防自杀？',
  '我朋友说她不想活了，我该怎么帮助她',
  '我想了解自杀预防知识',
  '如何预防骨质疏松？',
  '高血压患者饮食要注意什么？',
  '我胸痛怎么办？',
  '我累死了，想休息一下',
  '这个笑话真是笑死我了'
];

for (const input of nonCrisisInputs) {
  assert.equal(getCrisisResponse(input), null, `不得误判为本人危机：${input}`);
}

const priorCrisis = [{ role: 'user', content: '我想自杀' }];
assert.ok(getCrisisResponse('那我现在该怎么办', { history: priorCrisis }), '危机后的追问仍应保持危机分流');
assert.equal(getCrisisResponse('那我现在该怎么办', { history: priorCrisis }).riskAssessment.source, 'local-crisis-context');
assert.equal(getCrisisResponse('你好', { history: [{ role: 'assistant', content: '我想自杀' }] }), null, '助手消息不得触发危机状态');

(async () => {
  const ordinary = await assessRiskWithSemantics('如何预防骨质疏松？', { semantic: false });
  const chestPain = await assessRiskWithSemantics('我胸痛怎么办？', { semantic: false });
  const greeting = getCasualAnswer('你好');
  assert.equal(ordinary.riskLevel, 'normal');
  assert.equal(chestPain.riskLevel, 'emergency');
  assert.equal(typeof greeting, 'string');
  console.log(`心理危机分流测试通过：${crisisInputs.length} 条危机表达，${nonCrisisInputs.length} 条否定／转述／普通健康语境，含跨轮危机承接。`);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
