const test = require('node:test');
const assert = require('node:assert/strict');
const { assessRisk } = require('../services/riskService');
const { assessRiskWithSemantics } = require('../services/semanticRiskService');
const knowledgeSeed = require('../data/knowledgeSeed');
const journalEvidenceSeed = require('../data/journalEvidenceSeed');

// 数值里的“120”（血压、血糖、食用量）不应被当成拨打急救电话。
const NUMERIC = [
  '血压 120mmHg 正常吗',
  '每天吃120-200克水果可以吗',
  '血压120 80正常吗',
  '收缩压是120',
  '血糖120正常吗',
  '老人血压高压120低压80',
  '收缩压低于120',
  '血压是120/80'
];

// 真正提到拨打急救电话的说法必须继续判为紧急。
const HOTLINE = ['拨打120', '快打120', '要不要叫120', '120急救电话是多少', '120', '马上120', '立即拨打120叫救护车'];

for (const question of NUMERIC) {
  test(`数值 120 不触发紧急：${question}`, async () => {
    assert.notEqual(assessRisk(question).riskLevel, 'emergency');
    const result = await assessRiskWithSemantics(question, { semantic: false });
    assert.notEqual(result.riskLevel, 'emergency');
  });
}

for (const question of HOTLINE) {
  test(`急救电话 120 仍判紧急：${question}`, async () => {
    assert.equal(assessRisk(question).riskLevel, 'emergency');
    const result = await assessRiskWithSemantics(question, { semantic: false });
    assert.equal(result.riskLevel, 'emergency');
  });
}

test('知识入库标注：血压正常值与膳食推荐不再因数值 120 被标为紧急', () => {
  const seeds = [...knowledgeSeed, ...journalEvidenceSeed];
  const byTitle = new Map(seeds.map((doc) => [doc.title, doc]));
  for (const title of ['血压的正常值与分级', '老年人膳食的核心推荐']) {
    const doc = byTitle.get(title);
    assert.ok(doc, title);
    assert.equal(assessRisk(`${doc.title} ${doc.content}`).riskLevel, 'normal', title);
  }
  for (const title of ['脑卒中（中风）的快速识别与急救', '心肌梗死发作的急救措施']) {
    const doc = byTitle.get(title);
    assert.ok(doc, title);
    assert.equal(assessRisk(`${doc.title} ${doc.content}`).riskLevel, 'emergency', title);
  }
});

test('省略动词的呼救仍判紧急，数值语境不误报', () => {
  for (const question of ['马上120', '快120', '赶紧120', '救命120', '需要120']) {
    assert.equal(assessRisk(question).riskLevel, 'emergency', question);
  }
  for (const question of ['血压马上120了吗', '血糖快120', '马上吃120克', '收缩压快120了']) {
    assert.notEqual(assessRisk(question).riskLevel, 'emergency', question);
  }
});
