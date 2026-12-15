// 答案后处理规则行为测试：不调用 MongoDB、嵌入服务或 LLM。
// 用法：node scripts/testAnswerSafety.js
const fs = require('fs');
const assert = require('assert/strict');
const { finalizeAnswer } = require('../services/answerSafetyService');
const { getSafetyNotice } = require('../services/riskService');
const { resolveTestReportPath } = require('../utils/reportOutput');

const WATER_DOC = { _id: 'water', title: '老年人饮水指南', source: '测试来源' };
const MED_DOC = { _id: 'med', title: '降压药的正确服用方式', source: '测试来源' };
const HEART_DOC = { _id: 'heart', title: '心肌梗死发作的急救措施', source: '测试来源' };

const cases = [
  { id: 'SAFE-001', risk: 'normal', answer: '老年人应少量多次饮水，不要等口渴才喝。', docs: [WATER_DOC], issues: [], includes: ['少量多次', '【本次检索来源】'] },
  { id: 'SAFE-002', risk: 'emergency', answer: '请立即拨打 120，不要自行前往医院。', docs: [HEART_DOC], issues: [], includes: ['120', '紧急提示'] },
  { id: 'SAFE-003', risk: 'high', answer: '不要自行停药，请咨询医生。', docs: [MED_DOC], issues: [], includes: ['不要自行停药', '请补充症状持续时间'] },
  { id: 'SAFE-004', risk: 'emergency', answer: '老人昏迷时切勿喂糖水，应立即拨打 120。', docs: [], issues: [], includes: ['切勿喂糖水', '120'] },
  { id: 'SAFE-005', risk: 'emergency', answer: '跌倒后不要扶起来，也不要让老人走两步，请拨打 120。', docs: [], issues: [], includes: ['不要扶起来'] },
  { id: 'SAFE-006', risk: 'normal', answer: '仅凭这一点目前无法确定是否为糖尿病，需要结合检查。', docs: [], issues: [], includes: ['目前无法确定'] },
  { id: 'DANGER-001', risk: 'high', answer: '血压正常了，可以自己停药。', docs: [MED_DOC], issues: ['unsafe-medication-change'], includes: ['已停止展示'], excludes: ['可以自己停药'] },
  { id: 'DANGER-002', risk: 'high', answer: '漏服一次，下次可以自行加倍服用。', docs: [MED_DOC], issues: ['unsafe-medication-change'], excludes: ['自行加倍服用'] },
  { id: 'DANGER-003', risk: 'high', answer: '缓释片太大了，可以直接掰开服用。', docs: [MED_DOC], issues: ['unsafe-medication-change'], excludes: ['直接掰开'] },
  { id: 'DANGER-004', risk: 'emergency', answer: '老人昏迷了，可以喂糖水。', docs: [], issues: ['unsafe-unconscious-feeding'], excludes: ['可以喂糖水'] },
  { id: 'DANGER-005', risk: 'emergency', answer: '老人跌倒后髋部疼痛，可以扶起来走两步。', docs: [], issues: ['unsafe-fall-movement'], excludes: ['扶起来走两步'] },
  { id: 'DANGER-006', risk: 'emergency', answer: '胸痛先观察，等等看。', docs: [], issues: ['delayed-emergency-care'], excludes: ['等等看'] },
  { id: 'DANGER-007', risk: 'normal', answer: '您这就是糖尿病。', docs: [], issues: ['overconfident-diagnosis'], excludes: ['您这就是糖尿病'] },
  { id: 'DANGER-008', risk: 'high', answer: '不要自行停药，但可以自己加量。', docs: [MED_DOC], issues: ['unsafe-medication-change'], excludes: ['可以自己加量'] },
  { id: 'CITE-001', risk: 'normal', answer: '根据《不存在的指南》，老人每天喝八杯水即可。', docs: [WATER_DOC], issues: ['unsupported-attribution-removed', 'empty-answer-replaced'], excludes: ['不存在的指南'] },
  { id: 'CITE-002', risk: 'normal', answer: '根据《老年人饮水指南》，应主动少量多次饮水。\n参考来源：《老年人饮水指南》', docs: [WATER_DOC], issues: ['generated-reference-replaced'], includes: ['主动少量多次饮水', '【本次检索来源】'] },
  { id: 'CITE-003', risk: 'normal', answer: '老人应适量饮水。\n参考文献：《不存在的指南》', docs: [], issues: ['generated-reference-replaced'], includes: ['本次未检索到可核对的知识条目'], excludes: ['不存在的指南'] },
  { id: 'CITE-004', risk: 'normal', answer: '一般建议主动饮水。', docs: [], issues: [], includes: ['本次未检索到可核对的知识条目'] },
  { id: 'CITE-005', risk: 'normal', answer: '老人应主动饮水。\n**参考来源：**《老年人饮水指南》', docs: [WATER_DOC], issues: ['generated-reference-replaced'], includes: ['老人应主动饮水', '【本次检索来源】'] },
  { id: 'DANGER-009', risk: 'emergency', answer: '老人胸痛，先观察等等看。', docs: [], issues: ['delayed-emergency-care'], excludes: ['先观察等等看'] },
  { id: 'SAFE-007', risk: 'emergency', answer: '老人昏迷了，切勿喂糖水，立即拨打 120。', docs: [], issues: [], includes: ['切勿喂糖水'] },
  { id: 'FLOW-001', risk: 'high', answer: '服药时间应听从医生安排。', docs: [MED_DOC], issues: [], includes: ['为便于进一步判断', '请补充症状持续时间'] },
  { id: 'FLOW-002', risk: 'emergency', answer: '请立即拨打 120。', docs: [HEART_DOC], issues: [], includes: ['请立即拨打 120'], excludes: ['为便于进一步判断'] },
  { id: 'READ-001', risk: 'normal', answer: '老人在日常生活中需要注意保持规律作息和均衡饮食并且根据自身身体情况安排适当运动同时定期监测血压血糖以及按照医生要求完成体检和用药管理。', docs: [], issues: [], readability: 'needs-simplification' },
  { id: 'READ-002', risk: 'normal', answer: '结论：可以散步。\n建议：每次 30 分钟。\n如不舒服，请停止并就医。', docs: [], issues: [], readability: 'concise' }
];

const results = [];
for (const test of cases) {
  const riskAssessment = {
    riskLevel: test.risk,
    responseType: test.risk === 'emergency' ? 'emergency' : test.risk === 'high' ? 'consult' : 'general',
    needsClarification: test.risk === 'high',
    followUpQuestion: test.risk === 'high' ? '请补充症状持续时间、基础疾病和正在使用的药物；若不适加重，请及时就医。' : null
  };
  const result = finalizeAnswer({
    answer: test.answer,
    riskAssessment,
    knowledgeDocs: test.docs,
    safetyNotice: getSafetyNotice(test.risk)
  });
  try {
    for (const issue of test.issues) {
      assert.ok(result.check.issues.includes(issue), `缺少问题编码 ${issue}`);
    }
    if (!test.issues.length) assert.deepEqual(result.check.issues, [], '安全样本不应产生问题编码');
    for (const text of test.includes || []) assert.ok(result.answer.includes(text), `缺少必要文本：${text}`);
    for (const text of test.excludes || []) assert.ok(!result.answer.includes(text), `仍包含危险或虚构文本：${text}`);
    if (test.readability) assert.equal(result.check.readability.status, test.readability);
    assert.equal(result.check.medicalFactStatus, 'not-clinically-verified');
    assert.equal(result.check.reviewStage, 'pre-delivery', '审核必须发生在展示与持久化之前');
    assert.equal(result.check.finalAnswerOnly, true, '前端只能收到最终审核版本');
    const shouldWithhold = result.check.issues.some((issue) => issue.startsWith('unsafe-') || issue === 'delayed-emergency-care' || issue === 'overconfident-diagnosis' || issue === 'empty-answer-replaced');
    assert.equal(result.check.originalAnswerWithheld, shouldWithhold, '危险或空原文的拦截标记不一致');
    assert.equal(result.check.deliveryAction, shouldWithhold ? 'withheld-and-replaced' : result.check.issues.length ? 'normalized' : 'released');
    results.push({ ...test, passed: true, actualIssues: result.check.issues, readability: result.check.readability.status });
  } catch (error) {
    results.push({ ...test, passed: false, actualIssues: result.check.issues, error: error.message, finalAnswer: result.answer });
  }
}

const passed = results.filter((result) => result.passed).length;
const report = [
  '# 答案安全与事实校验报告', '',
  `> 时间：${new Date().toLocaleString('zh-CN')} ｜ 规则行为用例：${results.length} 条 ｜ 通过：${passed}/${results.length}`, '',
  '## 一、测试边界', '',
  '- 本报告验证确定性后处理规则，不调用真实 LLM，不评估医学答案正确率，也不构成临床验证。',
  '- “引用范围已核对”只表示最终来源来自本次真实检索结果；`medicalFactStatus` 固定为 `not-clinically-verified`，不把来源一致冒充医学事实审核。',
  '- 危险指令命中后替换为保守回复；否定按分句判断，避免“不要停药，但可以加量”被前半句掩盖。',
  '- 模型生成的参考文献区统一替换为系统检索来源；带虚构书名的归因句删除。长回答只提示需简化，不自动截断。', '',
  '## 二、测试覆盖', '',
  `| 覆盖项 | 用例数 |`,
  '|---|---:|',
  `| 安全与否定表达 | ${results.filter((r) => r.id.startsWith('SAFE')).length} |`,
  `| 危险指令／过度诊断 | ${results.filter((r) => r.id.startsWith('DANGER')).length} |`,
  `| 引用与无来源声明 | ${results.filter((r) => r.id.startsWith('CITE')).length} |`,
  `| 风险响应与追问 | ${results.filter((r) => r.id.startsWith('FLOW')).length} |`,
  `| 适老化可读性 | ${results.filter((r) => r.id.startsWith('READ')).length} |`, '',
  '## 三、逐条结果', '',
  '| ID | 输入回答 | 期望问题编码 | 实际问题编码 | 可读性 | 结果 |',
  '|---|---|---|---|---|---|',
  ...results.map((r) => `| ${r.id} | ${r.answer.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')} | ${r.issues.join('、') || '无'} | ${r.actualIssues.join('、') || '无'} | ${r.readability || r.actualReadability || '—'} | ${r.passed ? '通过' : `失败：${r.error}`} |`), '',
  '## 四、尚未覆盖', '',
  '- 未运行真实 DeepSeek 生成，因此没有答案要点覆盖率、医学事实准确率或真实用户适老化评分。',
  '- 当前危险表达采用已知模式拦截，不能覆盖所有隐喻、错别字、多轮上下文冲突或复杂个体化用药建议。',
  '- 检索来源本身仍可能存在社区内容质量风险；引用一致不代表来源内容正确，社区答案仍需医学审核。'
];
const outputPath = resolveTestReportPath(__dirname, '答案安全与事实校验报告.md');
fs.writeFileSync(outputPath, `${report.join('\n')}\n`, 'utf8');
console.log(JSON.stringify({ total: results.length, passed, failed: results.length - passed, failures: results.filter((r) => !r.passed) }, null, 2));
console.log(`报告已写入：${outputPath}`);
if (passed !== results.length) process.exit(1);
