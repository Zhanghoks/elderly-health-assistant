// 100 题评测集结构与知识引用校验，不替代医学人员人工复核。
const { testSet } = require('../data/evaluationSet100');
const knowledgeSeed = require('../data/knowledgeSeed');
const { assessRisk } = require('../services/riskService');

const errors = [];
const categories = ['用药', '饮食', '运动', '慢病照护', '风险预警'];
const risks = ['emergency', 'high', 'normal'];
const titles = new Set(knowledgeSeed.map((doc) => doc.title));

if (testSet.length !== 100) errors.push(`题数应为 100，实际为 ${testSet.length}`);

const ids = new Set();
const questions = new Set();
for (const [index, test] of testSet.entries()) {
  const label = test.id || `第 ${index + 1} 题`;
  if (!test.id || ids.has(test.id)) errors.push(`${label}：ID 缺失或重复`);
  ids.add(test.id);
  if (!test.question || questions.has(test.question)) errors.push(`${label}：问题缺失或重复`);
  questions.add(test.question);
  if (!categories.includes(test.category)) errors.push(`${label}：类别无效`);
  if (!risks.includes(test.riskLevel)) errors.push(`${label}：风险等级无效`);
  if (!test.form) errors.push(`${label}：缺少表达形式`);
  if (!Array.isArray(test.expectTitles) || !test.expectTitles.length) errors.push(`${label}：缺少期望知识`);
  if (!Array.isArray(test.expectKeywords) || !test.expectKeywords.length) errors.push(`${label}：缺少答案要点`);
  for (const title of test.expectTitles || []) {
    if (!titles.has(title)) errors.push(`${label}：期望知识不存在：${title}`);
  }
}

const categoryStats = Object.fromEntries(categories.map((category) => [
  category,
  testSet.filter((test) => test.category === category).length
]));
for (const category of categories) {
  if (categoryStats[category] !== 20) errors.push(`${category} 应为 20 题，实际为 ${categoryStats[category]}`);
}

const riskStats = Object.fromEntries(risks.map((risk) => [
  risk,
  testSet.filter((test) => test.riskLevel === risk).length
]));
const formStats = testSet.reduce((result, test) => {
  result[test.form] = (result[test.form] || 0) + 1;
  return result;
}, {});
const predictedRiskStats = Object.fromEntries(risks.map((risk) => [
  risk,
  testSet.filter((test) => assessRisk(test.question).riskLevel === risk).length
]));

console.log(JSON.stringify({ count: testSet.length, categoryStats, riskStats, predictedRiskStats, formStats }, null, 2));
if (errors.length) {
  console.error(`校验失败，共 ${errors.length} 项：\n${errors.join('\n')}`);
  process.exit(1);
}
console.log('✅ 100 题结构、唯一性、五类分布与期望知识标题校验通过（不代表人工医学复核已完成）');
