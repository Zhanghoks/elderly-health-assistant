// 知识修订回归：只补来源治理字段时也应生成新的未审核草稿；完全没有变化时仍拒绝。
// 用法：MONGODB_URI=mongodb://127.0.0.1:27018/kangban_test node scripts/testMetadataRevision.js
const assert = require('assert/strict');
const mongoose = require('mongoose');
const Knowledge = require('../models/Knowledge');
const KnowledgeGovernanceLog = require('../models/KnowledgeGovernanceLog');
const governance = require('../services/knowledgeGovernanceService');

const checks = [];
function pass(name) { checks.push(name); console.log(`✓ ${name}`); }

async function rejects409(promise, pattern) {
  await assert.rejects(promise, (error) => error.statusCode === 409 && pattern.test(error.message));
}

(async () => {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('请设置 MONGODB_URI 指向独立测试库');
  await mongoose.connect(uri);
  const keys = [];
  try {
    const base = {
      title: '元数据修订回归条目', category: '预防保健', content: '老人应少量多次饮水，不要等口渴再喝。',
      source: '元数据修订回归', sourceType: 'custom', authority: 1
    };
    const first = await governance.createKnowledge(base, { reason: '元数据修订回归' });
    keys.push(first.knowledgeKey);

    const second = await governance.reviseKnowledge(first._id, {
      sourcePublisher: '回归测试发布机构',
      sourcePublishedAt: new Date('2024-05-01'),
      applicableScope: '仅用于自动化测试',
      nextReviewAt: new Date('2027-05-01')
    }, { reason: '只补来源治理字段' });
    assert.equal(second.version, 2);
    assert.equal(second.status, 'draft');
    assert.equal(second.reviewStatus, 'unreviewed');
    assert.equal(String(second.previousVersion), String(first._id));
    assert.equal(second.contentHash, first.contentHash);
    assert.equal(second.title, first.title);
    assert.equal(second.sourcePublisher, '回归测试发布机构');
    assert.equal(second.applicableScope, '仅用于自动化测试');
    const original = await Knowledge.findById(first._id).lean();
    assert.equal(original.version, 1);
    assert.equal(original.sourcePublisher || '', '');
    const logs = await KnowledgeGovernanceLog.find({ knowledgeKey: first.knowledgeKey, action: 'revise' }).lean();
    assert.equal(logs.length, 1);
    assert.equal(logs[0].fromVersion, 1);
    assert.equal(logs[0].toVersion, 2);
    pass('只补发布机构、发布日期、适用范围和复审日期时生成版本 2 未审核草稿，原版本不变并记录审计');

    await rejects409(governance.reviseKnowledge(second._id, {}), /均未变化/);
    await rejects409(governance.reviseKnowledge(second._id, { sourcePublisher: '回归测试发布机构' }), /均未变化/);
    await rejects409(governance.reviseKnowledge(second._id, { sourcePublishedAt: '2024-05-01T00:00:00.000Z' }), /均未变化/);
    await rejects409(governance.reviseKnowledge(second._id, { applicableScope: '仅用于自动化测试', authority: 1 }), /均未变化/);
    pass('没有提交任何变化、或提交的值与当前版本相同时，仍以 409 拒绝创建新版本');

    const third = await governance.reviseKnowledge(second._id, { tags: ['饮水', '老年人'] }, { reason: '只补标签' });
    assert.equal(third.version, 3);
    assert.deepEqual(third.tags, ['饮水', '老年人']);
    pass('只修改标签也会生成新修订版本');

    const fourth = await governance.reviseKnowledge(third._id, { content: '老人应少量多次饮水，运动后及时补水。' });
    assert.equal(fourth.version, 4);
    assert.notEqual(fourth.contentHash, third.contentHash);
    pass('修改正文仍按原有行为生成新修订版本');

    const other = await governance.createKnowledge({ ...base, title: '元数据修订回归条目二', content: '另一条回归内容。' });
    keys.push(other.knowledgeKey);
    await rejects409(governance.reviseKnowledge(other._id, { title: other.title, content: other.content }), /均未变化/);
    pass('显式提交与原文相同的标题和正文、且没有其他变化时仍拒绝');
  } finally {
    if (keys.length) {
      await Knowledge.deleteMany({ knowledgeKey: { $in: keys } });
      await KnowledgeGovernanceLog.deleteMany({ knowledgeKey: { $in: keys } });
    }
    await mongoose.disconnect();
  }
  console.log(`元数据修订回归 ${checks.length}/${checks.length} 通过`);
})().catch((error) => { console.error(error); process.exit(1); });
