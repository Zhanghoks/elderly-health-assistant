const test = require('node:test');
const assert = require('node:assert/strict');
const {
  inferSourceType,
  validateDraftFields,
  validateQualityMetadata,
  isHighRiskDocumentEligible,
  getDocumentFilterForRisk
} = require('../services/knowledgeQualityService');
const { buildIndex, bm25Search } = require('../services/ragService');
const { formatVerifiedSources, finalizeAnswer } = require('../services/answerSafetyService');
const { getCrisisResponse } = require('../services/crisisConversationService');
const { buildUnverifiedHighRiskAnswer } = require('../controllers/aiController');

const DAY = 24 * 60 * 60 * 1000;

function completeEntry(overrides = {}) {
  return {
    sourceType: 'guideline',
    source: '《测试指南》',
    sourcePublisher: '测试发布机构',
    sourcePublishedAt: new Date(Date.now() - 30 * DAY),
    applicableScope: '仅用于自动化测试的适用范围',
    sourceUrl: 'https://example.org/guideline',
    nextReviewAt: new Date(Date.now() + 30 * DAY),
    authority: 3,
    ...overrides
  };
}

test('来源分层推断覆盖社区问答、官方资料和指南', () => {
  assert.equal(inferSourceType({ title: '问：高血压吃什么药', source: 'CMedQA2（社区问答）' }), 'community_qa');
  assert.equal(inferSourceType({ title: '核心信息', source: '国家卫健委合理用药科普' }), 'official');
  assert.equal(inferSourceType({ title: '血压管理', source: '《中国高血压防治指南》' }), 'guideline');
  assert.equal(inferSourceType({ title: '阿司匹林', source: '药品说明书' }), 'drug');
});

test('社区问答不能标记为权威二级以上', () => {
  const issues = validateDraftFields({
    sourceType: 'community_qa',
    authority: 2,
    source: 'CMedQA2（社区问答）'
  });
  assert.ok(issues.some((item) => item.includes('权威级别')));
});

test('审批所需的来源元数据缺失或过期时必须拒绝', () => {
  const missing = validateQualityMetadata({
    sourceType: 'guideline',
    source: '《测试指南》',
    sourcePublisher: '',
    applicableScope: '',
    sourceUrl: ''
  });
  assert.ok(missing.some((item) => item.includes('发布机构')));
  assert.ok(missing.some((item) => item.includes('发布日期')));
  assert.ok(missing.some((item) => item.includes('适用范围')));
  assert.ok(missing.some((item) => item.includes('来源链接')));
  assert.ok(missing.some((item) => item.includes('复审日期')));

  const expired = validateQualityMetadata(completeEntry({
    nextReviewAt: new Date(Date.now() - DAY)
  }));
  assert.ok(expired.some((item) => item.includes('已过期')));

  assert.deepEqual(validateQualityMetadata(completeEntry()), []);
});

test('高风险来源门禁排除社区问答和自定义资料', () => {
  const guideline = { title: '指南条目', content: '内容', sourceType: 'guideline', status: 'published' };
  const community = { title: '社区条目', content: '内容', sourceType: 'community_qa', status: 'published' };
  const custom = { title: '自定义条目', content: '内容', sourceType: 'custom', status: 'published' };
  const filter = getDocumentFilterForRisk('high');

  assert.equal(isHighRiskDocumentEligible(guideline), true);
  assert.equal(isHighRiskDocumentEligible(community), false);
  assert.equal(isHighRiskDocumentEligible(custom), false);
  assert.equal(filter(guideline), true);
  assert.equal(filter(community), false);
  assert.equal(isHighRiskDocumentEligible(guideline, { requireApproved: true }), false);
  assert.equal(isHighRiskDocumentEligible({ ...guideline, reviewStatus: 'approved' }, { requireApproved: true }), true);
  assert.equal(getDocumentFilterForRisk('normal'), null);
});

test('高风险 BM25 检索不会召回社区问答', () => {
  const docs = [
    {
      _id: 'safe',
      title: '降压药漏服的处理原则',
      content: '降压药漏服时不要自行加倍服用，请咨询医生或药师。',
      category: '用药安全',
      authority: 3,
      sourceType: 'guideline',
      source: '《中国高血压防治指南》',
      status: 'published'
    },
    {
      _id: 'community',
      title: '降压药漏服了怎么办',
      content: '降压药漏服了，网友说可以下一次加倍吃。',
      category: '用药安全',
      authority: 1,
      sourceType: 'community_qa',
      source: 'CMedQA2（社区问答）',
      status: 'published'
    }
  ];
  const index = buildIndex(docs);
  const all = bm25Search(index, '降压药漏服', 20);
  const filtered = bm25Search(index, '降压药漏服', 20, null, {
    documentFilter: getDocumentFilterForRisk('high')
  });
  assert.ok(all.some((item) => item._id === 'community'));
  assert.ok(filtered.length > 0);
  assert.equal(filtered.some((item) => item._id === 'community'), false);
});

test('引用块标注社区经验属性、年份和适用范围', () => {
  const text = formatVerifiedSources([{
    title: '饭后散步经验',
    sourceType: 'community_qa',
    source: 'CMedQA2',
    sourcePublisher: 'CMedQA2 社区问答',
    sourcePublishedAt: new Date('2024-06-01T00:00:00Z'),
    applicableScope: '网友经验，仅作交流参考'
  }]);
  assert.match(text, /社区经验分享，非医疗建议/);
  assert.match(text, /2024年/);
  assert.match(text, /适用范围：网友经验/);
});

test('回答交付前的安全门拦截自行停药和昏迷喂食建议', () => {
  const medication = finalizeAnswer({
    answer: '血压正常了，可以自己停药。',
    riskAssessment: { riskLevel: 'high' },
    knowledgeDocs: [{ title: '降压药说明', source: '测试指南' }],
    safetyNotice: '安全提示'
  });
  assert.equal(medication.check.originalAnswerWithheld, true);
  assert.match(medication.check.issues.join(','), /unsafe-medication-change/);
  assert.equal(medication.answer.includes('可以自己停药'), false);

  const unconscious = finalizeAnswer({
    answer: '老人昏迷了，可以喂糖水。',
    riskAssessment: { riskLevel: 'emergency' },
    knowledgeDocs: [],
    safetyNotice: ''
  });
  assert.equal(unconscious.check.originalAnswerWithheld, true);
  assert.match(unconscious.answer, /120/);
});

test('危机状态在会话后续轮次中保留，并包含心理援助热线', () => {
  const prior = [{ role: 'user', content: '我想自杀' }];
  const followUp = getCrisisResponse('那我现在应该怎么办', { history: prior });
  assert.ok(followUp);
  assert.equal(followUp.riskAssessment.responseType, 'crisis');
  assert.equal(followUp.riskAssessment.source, 'local-crisis-context');
  assert.match(followUp.answer, /12356/);
  assert.equal(getCrisisResponse('你好', { history: [{ role: 'assistant', content: '我想自杀' }] }), null);
});

test('高风险问题没有合格来源时使用保守安全回复', () => {
  const emergency = buildUnverifiedHighRiskAnswer('emergency');
  const high = buildUnverifiedHighRiskAnswer('high');
  assert.match(emergency, /120/);
  assert.match(high, /不要自行/);
  assert.match(high, /医生或药师/);
});
