// 分歧裁决与版本回滚回归。
// 用法：MONGODB_URI=mongodb://127.0.0.1:27018/kangban_coding_dispute node scripts/testReviewDisagreement.js
const assert = require('assert/strict');
const mongoose = require('mongoose');
const User = require('../models/User');
const Knowledge = require('../models/Knowledge');
const KnowledgeGovernanceLog = require('../models/KnowledgeGovernanceLog');
const governance = require('../services/knowledgeGovernanceService');

const PREFIX = 'dispute-regression';
const checks = [];
function pass(name) { checks.push(name); console.log(`✓ ${name}`); }

const actors = {};
async function makeUser(key, role) {
  const user = await User.create({
    username: `${PREFIX}-${key}`,
    email: `${PREFIX}-${key}@example.com`,
    password: 'test-password-not-for-production',
    role,
    medicalReview: role === 'reviewer' ? {
      status: 'verified', organization: '自动化测试机构', professionalTitle: '测试医师', verifiedAt: new Date()
    } : { status: 'unverified' }
  });
  actors[key] = user._id;
}

function completeSource(title, content) {
  return {
    title,
    category: '预防保健',
    content,
    source: '分歧裁决回归来源',
    sourceType: 'custom',
    sourcePublisher: '回归测试发布机构',
    sourcePublishedAt: new Date('2024-05-01'),
    applicableScope: '仅用于自动化测试',
    nextReviewAt: new Date('2027-12-01'),
    authority: 1
  };
}

(async () => {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('请设置 MONGODB_URI 指向独立测试库');
  await mongoose.connect(uri);
  const keys = [];
  try {
    await User.deleteMany({ username: { $regex: `^${PREFIX}-` } });
    await makeUser('editor', 'editor');
    await makeUser('reviewer1', 'reviewer');
    await makeUser('reviewer2', 'reviewer');
    await makeUser('reviewer3', 'reviewer');

    const draft = await governance.createKnowledge(
      completeSource('分歧裁决回归条目', '分歧裁决回归第一版：老人应少量多次饮水。'),
      { actor: actors.editor }
    );
    keys.push(draft.knowledgeKey);
    await governance.reviewKnowledge(draft._id, 'approved', { actor: actors.reviewer1, comment: '初审认为可以发布' });
    const disputed = await governance.reviewKnowledge(draft._id, 'rejected', { actor: actors.reviewer2, comment: '复审认为适用范围写得不清楚' });
    assert.equal(disputed.reviewStatus, 'disputed');
    assert.equal(disputed.secondReviewDecision, 'rejected');
    assert.equal(disputed.firstReviewComment, '初审认为可以发布');
    assert.equal(disputed.reviewComment, '复审认为适用范围写得不清楚');
    await assert.rejects(() => governance.publishKnowledge(draft._id, { actor: actors.reviewer1 }), /尚未完成双人审核|分歧/);
    pass('初审通过、复审退回时记为意见不一致，并保留双方意见，不能发布');

    await assert.rejects(
      () => governance.adjudicateKnowledge(draft._id, 'approved', { actor: actors.reviewer1, comment: '初审员不能裁决' }),
      /第三人/
    );
    await assert.rejects(
      () => governance.adjudicateKnowledge(draft._id, 'approved', { actor: actors.reviewer2, comment: '复审员不能裁决' }),
      /第三人/
    );
    await assert.rejects(
      () => governance.adjudicateKnowledge(draft._id, 'approved', { actor: actors.editor, comment: '提交人不能裁决' }),
      /提交人|审核员/
    );
    pass('初审员、复审员和提交人不能做第三人裁决');

    const adjudicated = await governance.adjudicateKnowledge(draft._id, 'approved', { actor: actors.reviewer3, comment: '第三人核对来源后同意发布' });
    assert.equal(adjudicated.reviewStatus, 'approved');
    assert.equal(adjudicated.adjudicationDecision, 'approved');
    assert.equal(String(adjudicated.adjudicatedBy), String(actors.reviewer3));
    const logs = await KnowledgeGovernanceLog.find({ knowledgeKey: draft.knowledgeKey, action: 'adjudicate' }).lean();
    assert.equal(logs.length, 1);
    assert.equal(logs[0].metadata.secondReviewDecision, 'rejected');
    assert.equal(logs[0].metadata.firstReviewComment, '初审认为可以发布');
    const published = await governance.publishKnowledge(draft._id, { actor: actors.reviewer3, reason: '裁决通过后发布' });
    assert.equal(published.target.status, 'published');
    pass('第三人裁决通过后可以发布，审计记录保留初审意见和复审退回');

    const second = await governance.reviseKnowledge(published.target._id, {
      content: '分歧裁决回归第二版：老人应少量多次饮水，运动后及时补水。'
    }, { actor: actors.editor, reason: '准备回滚对照版本' });
    await governance.reviewKnowledge(second._id, 'approved', { actor: actors.reviewer1, comment: '第二版初审通过' });
    await governance.reviewKnowledge(second._id, 'approved', { actor: actors.reviewer2, comment: '第二版复审通过' });
    const publishedV2 = await governance.publishKnowledge(second._id, { actor: actors.reviewer2 });
    assert.equal(publishedV2.target.version, 2);
    const old = await Knowledge.findById(published.target._id);
    assert.equal(old.status, 'deprecated');

    await assert.rejects(
      () => governance.rollbackKnowledge(publishedV2.target._id, { actor: actors.reviewer1 }),
      /已停用/
    );
    const rolled = await governance.rollbackKnowledge(old._id, { actor: actors.reviewer3, reason: '回滚到裁决通过的第一版' });
    assert.equal(rolled.target.status, 'published');
    assert.equal(rolled.target.version, 1);
    assert.equal(rolled.previous.version, 2);
    const replaced = await Knowledge.findById(publishedV2.target._id);
    assert.equal(replaced.status, 'deprecated');
    const rollbackLogs = await KnowledgeGovernanceLog.find({ knowledgeKey: draft.knowledgeKey, action: 'rollback' }).lean();
    assert.equal(rollbackLogs.length, 1);
    assert.equal(rollbackLogs[0].toVersion, 1);
    assert.equal(rollbackLogs[0].fromVersion, 2);
    const publishedCount = await Knowledge.countDocuments({ knowledgeKey: draft.knowledgeKey, status: 'published' });
    assert.equal(publishedCount, 1);
    pass('可以把已停用且审核通过的历史版本回滚为唯一发布版本，并留下回滚审计');

    const rejectedDraft = await governance.createKnowledge(
      completeSource('初审退回回归条目', '初审直接退回不应进入分歧。'),
      { actor: actors.editor }
    );
    keys.push(rejectedDraft.knowledgeKey);
    const firstRejected = await governance.reviewKnowledge(rejectedDraft._id, 'rejected', { actor: actors.reviewer1, comment: '初审退回' });
    assert.equal(firstRejected.reviewStatus, 'rejected');
    pass('初审直接退回仍记为已退回，不进入第三人裁决');
  } finally {
    if (keys.length) {
      await Knowledge.deleteMany({ knowledgeKey: { $in: keys } });
      await KnowledgeGovernanceLog.deleteMany({ knowledgeKey: { $in: keys } });
    }
    await User.deleteMany({ username: { $regex: `^${PREFIX}-` } });
    await mongoose.disconnect();
  }
  console.log(`分歧裁决与回滚回归 ${checks.length}/${checks.length} 通过`);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
