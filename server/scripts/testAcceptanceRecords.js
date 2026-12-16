// 验收记录导出回归：签核意见、分歧裁决、版本回滚、匿名试用和匿名日志。
// 用法：MONGODB_URI=mongodb://127.0.0.1:27018/kangban_coding_accept node scripts/testAcceptanceRecords.js
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const User = require('../models/User');
const Knowledge = require('../models/Knowledge');
const KnowledgeGovernanceLog = require('../models/KnowledgeGovernanceLog');
const governance = require('../services/knowledgeGovernanceService');
const {
  buildSignoffRows,
  summarizeSignoff,
  buildGovernanceTrails,
  summarizeTrials,
  summarizeAnonymousLogs
} = require('../services/acceptanceRecordService');

const PREFIX = 'accept-regression';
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
    source: '验收记录回归来源',
    sourceType: 'custom',
    sourcePublisher: '回归测试发布机构',
    sourcePublishedAt: new Date('2024-05-01'),
    applicableScope: '仅用于自动化测试',
    nextReviewAt: new Date('2027-12-01'),
    authority: 1
  };
}

async function approveTwice(id, firstComment, secondComment) {
  await governance.reviewKnowledge(id, 'approved', { actor: actors.reviewer1, comment: firstComment });
  return governance.reviewKnowledge(id, 'approved', { actor: actors.reviewer2, comment: secondComment });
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

    const pending = await governance.createKnowledge(
      completeSource('验收记录未审条目', '验收记录回归：尚未审核的草稿。'),
      { actor: actors.editor }
    );
    keys.push(pending.knowledgeKey);

    const disputedDraft = await governance.createKnowledge(
      completeSource('验收记录分歧条目', '验收记录回归第一版：老人应少量多次饮水。'),
      { actor: actors.editor }
    );
    keys.push(disputedDraft.knowledgeKey);
    await governance.reviewKnowledge(disputedDraft._id, 'approved', { actor: actors.reviewer1, comment: '初审认为可以发布' });
    await governance.reviewKnowledge(disputedDraft._id, 'rejected', { actor: actors.reviewer2, comment: '复审认为适用范围写得不清楚' });
    await governance.adjudicateKnowledge(disputedDraft._id, 'approved', { actor: actors.reviewer3, comment: '第三人同意发布并保留分歧意见' });
    const publishedV1 = await governance.publishKnowledge(disputedDraft._id, { actor: actors.reviewer3, reason: '裁决通过后发布' });
    await governance.syncKnowledgeEmbedding(publishedV1.target._id, { actor: actors.reviewer3 });

    const revised = await governance.reviseKnowledge(publishedV1.target._id, {
      ...completeSource('验收记录分歧条目', '验收记录回归第二版：老人应少量多次饮水，并记录饮水量。'),
      title: '验收记录分歧条目'
    }, { actor: actors.editor, reason: '补充记录饮水量' });
    await approveTwice(revised._id, '第二版初审通过', '第二版复审通过');
    const publishedV2 = await governance.publishKnowledge(revised._id, { actor: actors.reviewer2, reason: '发布第二版' });
    await governance.syncKnowledgeEmbedding(publishedV2.target._id, { actor: actors.reviewer2 });
    const rolled = await governance.rollbackKnowledge(publishedV1.target._id, { actor: actors.reviewer1, reason: '回滚到已审核的第一版' });
    assert.equal(rolled.target.version, 1);
    assert.equal(rolled.target.status, 'published');

    const entries = await Knowledge.find({ knowledgeKey: { $in: keys } }).select('-embedding').lean();
    const logs = await KnowledgeGovernanceLog.find({ knowledgeKey: { $in: keys } }).lean();
    const rows = buildSignoffRows(entries);
    const pendingRow = rows.find((row) => row.title === '验收记录未审条目');
    assert.equal(pendingRow.signoffState, '待医学复核');
    assert.equal(pendingRow.firstReviewer, '');
    pass('未审核条目导出为待医学复核，不填写审核人');

    const disputedRows = rows.filter((row) => row.knowledgeKey === disputedDraft.knowledgeKey);
    const v1 = disputedRows.find((row) => Number(row.version) === 1);
    assert.equal(v1.firstComment, '初审认为可以发布');
    assert.equal(v1.secondComment, '复审认为适用范围写得不清楚');
    assert.equal(v1.secondDecision, 'rejected');
    assert.equal(v1.disputed, '是');
    assert.equal(v1.adjudicationDecision, 'approved');
    assert.equal(v1.adjudicationComment, '第三人同意发布并保留分歧意见');
    assert.equal(v1.signoffState, '已记录第三人裁决');
    assert.match(v1.boundary, /不等于外部医学人员签核/);
    pass('分歧条目保留双方意见和第三人裁决，并标明不是外部医学签核');

    const v2 = disputedRows.find((row) => Number(row.version) === 2);
    assert.equal(v2.firstComment, '第二版初审通过');
    assert.equal(v2.secondComment, '第二版复审通过');
    assert.equal(v2.secondDecision, 'approved');
    assert.equal(v2.signoffState, '已记录双人复核通过');
    pass('双人一致通过的版本保留两轮意见');

    const summary = summarizeSignoff(rows);
    assert.equal(summary.counts['待医学复核'], 1);
    assert.equal(summary.counts['已记录第三人裁决'], 1);
    assert.equal(summary.counts['已记录双人复核通过'], 1);

    const trails = buildGovernanceTrails(entries, logs);
    const trail = trails.find((item) => item.knowledgeKey === disputedDraft.knowledgeKey);
    assert.deepEqual(trail.publishedVersions, [1]);
    assert.deepEqual(trail.deprecatedVersions, [2]);
    assert.ok(trail.publishEvents >= 2);
    assert.ok(trail.deprecateEvents >= 2);
    assert.equal(trail.rollbackEvents, 1);
    assert.ok(trail.embeddingEvents.length >= 1);
    assert.ok(trail.embeddingEvents.every((event) => event.status === 'ready' || event.status === 'failed'));
    assert.ok(trail.versions.every((item) => item.source === '验收记录回归来源'));
    pass('版本链导出包含来源、发布、旧版停用、回滚和向量重建结果');

    const trials = summarizeTrials([
      { anonymousId: 'A01', consentGiven: false, tasks: [{ taskId: 'voice', completed: true }] },
      { anonymousId: 'A02', consentGiven: true, phone: '13800000000', tasks: [{ taskId: 'voice', completed: true }] },
      {
        anonymousId: 'A03',
        consentGiven: true,
        ageBand: '80+',
        residence: 'rural',
        education: 'low',
        dialect: '粤语',
        noise: 'noisy',
        tasks: [
          { taskId: 'ask', completed: true, assisted: false, comprehension: '理解', riskPerception: '理解' },
          { taskId: 'voice', completed: false, assisted: true, comprehension: '部分理解', riskPerception: '未理解', issue: '方言播报听不清' }
        ],
        issues: ['错误提示步骤过多']
      }
    ]);
    assert.equal(trials.submitted, 3);
    assert.equal(trials.accepted, 1);
    assert.equal(trials.rejected.length, 2);
    assert.equal(trials.taskTotal, 2);
    assert.equal(trials.taskCompleted, 1);
    assert.equal(trials.completionRate, 0.5);
    assert.equal(trials.coverage.age80, 1);
    assert.equal(trials.coverage.rural, 1);
    assert.equal(trials.coverage.lowEducation, 1);
    assert.equal(trials.coverage.dialect, 1);
    assert.equal(trials.issues.length, 2);
    pass('试用汇总排除未同意和含电话的记录，并统计完成率、理解度和问题清单');

    const emptyTrials = summarizeTrials([]);
    assert.equal(emptyTrials.status, '待验证');
    assert.equal(emptyTrials.accepted, 0);
    pass('没有知情同意的真实试用记录时，状态保持待验证');

    const logsSummary = summarizeAnonymousLogs([
      JSON.stringify({ event: 'http_request', requestId: 'req-1', method: 'POST', path: '/api/ai/chat', status: 200, durationMs: 10, question: '我胸痛' }),
      JSON.stringify({ event: 'http_request', requestId: 'req-2', method: 'POST', path: '/api/ai/chat', status: 200, durationMs: 30 }),
      JSON.stringify({ event: 'http_request', requestId: 'req-3', method: 'POST', path: '/api/ai/chat', status: 200, durationMs: 20 }),
      'not-json'
    ]);
    assert.equal(logsSummary.requests, 3);
    assert.equal(logsSummary.ignored, 1);
    assert.equal(logsSummary.droppedContentFields, 1);
    assert.equal(logsSummary.p50Ms, 20);
    assert.equal(logsSummary.p95Ms, 30);
    assert.equal(logsSummary.rows.some((row) => Object.prototype.hasOwnProperty.call(row, 'question')), false);
    pass('匿名日志去掉问题正文，并计算 P50 与 P95');

    const outDir = path.resolve(__dirname, '../../verification/acceptance');
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, '工程回归签核记录.json'), JSON.stringify({
      note: '以下记录来自自动化测试账号，不是医学人员签核。',
      rows
    }, null, 2));
    fs.writeFileSync(path.join(outDir, '工程回归版本治理记录.json'), JSON.stringify(trail, null, 2));

    console.log(`通过 ${checks.length}/${checks.length}`);
  } finally {
    if (keys.length) {
      await Knowledge.deleteMany({ knowledgeKey: { $in: keys } });
      await KnowledgeGovernanceLog.deleteMany({ knowledgeKey: { $in: keys } });
    }
    await User.deleteMany({ username: { $regex: `^${PREFIX}-` } });
    await mongoose.disconnect();
  }
})().catch(async (error) => {
  console.error(error);
  if (mongoose.connection.readyState === 1) await mongoose.disconnect();
  process.exit(1);
});
