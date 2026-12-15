// 知识治理真实数据库工作流测试；测试条目和测试审计在结束时清理。
// 用法：node scripts/testKnowledgeGovernance.js
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const Knowledge = require('../models/Knowledge');
const KnowledgeGovernanceLog = require('../models/KnowledgeGovernanceLog');
const User = require('../models/User');
const governance = require('../services/knowledgeGovernanceService');
const ragService = require('../services/ragService');
const { contentHash } = require('../services/chunkService');
const { resolveTestReportPath } = require('../utils/reportOutput');

const FIXTURE = {
  title: '治理自动化测试饮水条目',
  category: '预防保健',
  source: '治理自动化测试',
  sourceType: 'custom',
  authority: 1,
  sourcePublisher: '康伴测试团队',
  sourcePublishedAt: new Date(Date.now() - 7 * 86400000),
  applicableScope: '仅用于自动化测试，不构成医疗建议',
  nextReviewAt: new Date(Date.now() + 180 * 86400000)
};
const PREFIX = `governance-workflow-${Date.now()}`;
const ACTOR = {};
const checks = [];
let knowledgeKey = null;

function pass(name) {
  checks.push(name);
  console.log(`✓ ${name}`);
}

async function cleanup() {
  if (knowledgeKey) {
    await Knowledge.deleteMany({ knowledgeKey });
    await KnowledgeGovernanceLog.deleteMany({ knowledgeKey });
  } else {
    const existing = await Knowledge.find(FIXTURE, { knowledgeKey: 1 }).lean();
    const keys = existing.map((entry) => entry.knowledgeKey).filter(Boolean);
    if (keys.length) {
      await Knowledge.deleteMany({ knowledgeKey: { $in: keys } });
      await KnowledgeGovernanceLog.deleteMany({ knowledgeKey: { $in: keys } });
    }
  }
  await User.deleteMany({ username: { $regex: `^${PREFIX}-` } });
  ragService.invalidateCache();
}

(async () => {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/elderly_health_assistant');
  await cleanup();
  for (const [key, role] of [['editor', 'editor'], ['reviewer1', 'reviewer'], ['reviewer2', 'reviewer'], ['outsider', 'reviewer']]) {
    const user = await User.create({
      username: `${PREFIX}-${key}`,
      email: `${PREFIX}-${key}@example.com`,
      password: 'test-password-not-for-production',
      role,
      medicalReview: role === 'reviewer' ? {
        status: 'verified', organization: '自动化测试机构', professionalTitle: '测试医师', verifiedAt: new Date()
      } : { status: 'unverified' }
    });
    ACTOR[key] = user._id;
  }

  const first = await governance.createKnowledge(
    { ...FIXTURE, content: '治理自动化测试第一版内容：老人应主动饮水。' },
    { actor: ACTOR.editor }
  );
  knowledgeKey = first.knowledgeKey;
  assert.equal(first.status, 'draft');
  assert.equal(first.reviewStatus, 'unreviewed');
  assert.equal(first.version, 1);
  assert.equal(first.contentHash, contentHash(first.content));
  assert.equal(String(first.createdBy), String(ACTOR.editor));
  pass('新增知识默认为未审核草稿，并记录提交人、版本键与正文哈希');

  await assert.rejects(
    () => governance.reviewKnowledge(first._id, 'approved', { actor: ACTOR.editor }),
    /提交人不能审核/
  );
  pass('提交人不能审核自己创建的版本');

  await assert.rejects(() => governance.publishKnowledge(first._id), /尚未完成双人审核/);
  pass('未审核草稿不能发布');

  await User.updateOne({ _id: ACTOR.reviewer1 }, { $set: { 'medicalReview.status': 'unverified' } });
  await assert.rejects(
    () => governance.reviewKnowledge(first._id, 'approved', { actor: ACTOR.reviewer1 }),
    /医学资质人工核验/
  );
  await User.updateOne({ _id: ACTOR.reviewer1 }, { $set: { 'medicalReview.status': 'verified' } });
  pass('未完成医学资质核验登记的审核员不能提交审核');

  await governance.assignReviewers(first._id, [ACTOR.reviewer1, ACTOR.reviewer2], {
    actor: ACTOR.editor,
    reviewDueAt: new Date(Date.now() + 86400000)
  });
  await assert.rejects(
    () => governance.reviewKnowledge(first._id, 'approved', { actor: ACTOR.outsider }),
    /分配给其他审核员/
  );
  pass('审核任务可分配两名审核员，未分配人员不能越权处理');

  const initialReview = await governance.reviewKnowledge(first._id, 'approved', {
    actor: ACTOR.reviewer1,
    comment: '自动化初审测试'
  });
  assert.equal(initialReview.reviewStatus, 'pending_second_review');
  assert.equal(String(initialReview.firstReviewedBy), String(ACTOR.reviewer1));
  pass('第一名审核员通过后进入待双人复核状态');

  await assert.rejects(() => governance.publishKnowledge(first._id, { actor: ACTOR.reviewer1 }), /尚未完成双人审核/);
  pass('只有初审通过的版本仍不能发布');

  await assert.rejects(
    () => governance.reviewKnowledge(first._id, 'approved', { actor: ACTOR.reviewer1 }),
    /另一名审核员/
  );
  pass('同一审核员不能重复完成双人复核');

  await governance.reviewKnowledge(first._id, 'approved', { actor: ACTOR.reviewer2, comment: '自动化复审通过' });
  const publishedV1 = await governance.publishKnowledge(first._id, { actor: ACTOR.reviewer2 });
  assert.equal(publishedV1.target.status, 'published');
  assert.equal(String(publishedV1.target.reviewedBy), String(ACTOR.reviewer2));
  pass('两名不同审核员通过后版本 1 可以发布');

  const embedded = await governance.syncKnowledgeEmbedding(first._id, { actor: ACTOR.reviewer2 });
  assert.equal(embedded.embeddingSyncStatus, 'ready');
  assert.equal(embedded.embeddingContentHash, embedded.contentHash);
  const vectorEntry = await Knowledge.findById(first._id).select('+embedding').lean();
  assert.equal(vectorEntry.embedding.length, 1024);
  pass('发布版本可重新生成 1024 维向量，并绑定当前正文哈希');

  const second = await governance.reviseKnowledge(first._id, {
    content: '治理自动化测试第二版内容：老人应少量多次饮水。'
  }, { actor: ACTOR.editor, reason: '自动化修订测试' });
  assert.equal(second.version, 2);
  assert.equal(second.status, 'draft');
  assert.equal(String(second.previousVersion), String(first._id));
  assert.notEqual(second.contentHash, first.contentHash);
  pass('修订生成版本 2 草稿，原版本与原文哈希均保留');

  await governance.reviewKnowledge(second._id, 'rejected', { actor: ACTOR.reviewer1, comment: '模拟退回' });
  await assert.rejects(() => governance.publishKnowledge(second._id, { actor: ACTOR.reviewer1 }), /尚未完成双人审核/);
  pass('审核退回的新版本不能发布');

  await assert.rejects(
    () => governance.reviewKnowledge(second._id, 'approved', { actor: ACTOR.reviewer2 }),
    /已完成审核/
  );
  pass('已退回版本不能绕过修订直接改为通过');

  const third = await governance.reviseKnowledge(second._id, {
    content: '治理自动化测试第三版内容：老人应根据渴感少量多次饮水。'
  }, { actor: ACTOR.editor, reason: '退回后重新修订' });
  assert.equal(third.version, 3);
  assert.equal(third.reviewStatus, 'unreviewed');
  pass('退回后创建版本 3，审核状态重新从初审开始');

  await governance.reviewKnowledge(third._id, 'approved', { actor: ACTOR.reviewer1, comment: '第三版初审' });
  await governance.reviewKnowledge(third._id, 'approved', { actor: ACTOR.reviewer2, comment: '第三版复审' });
  const publishedV3 = await governance.publishKnowledge(third._id, { actor: ACTOR.reviewer2 });
  assert.equal(publishedV3.target.status, 'published');
  assert.equal(publishedV3.previous.status, 'deprecated');
  assert.equal(String(publishedV3.previous.supersededBy), String(third._id));
  assert.equal(await Knowledge.countDocuments({ knowledgeKey, status: 'published' }), 1);
  pass('版本 3 双人审核发布后旧版自动停用，且只有一条已发布记录');

  const retrieved = await ragService.retrieveFromDB('治理自动化测试饮水条目', 'rag_rerank', { topK: 20, topN: 5 });
  assert.ok(retrieved.some((entry) => String(entry._id) === String(third._id)));
  assert.ok(!retrieved.some((entry) => String(entry._id) === String(first._id)));
  assert.ok(!retrieved.some((entry) => String(entry._id) === String(second._id)));
  pass('RAG 检索命中版本 3，不返回旧版或已退回版本');

  const testAuditRecords = await KnowledgeGovernanceLog.countDocuments({ knowledgeKey });
  const reviewRounds = await KnowledgeGovernanceLog.find({ knowledgeKey, action: 'review', 'metadata.resultingStatus': 'approved' }).lean();
  assert.ok(testAuditRecords >= 11);
  assert.ok(reviewRounds.every((entry) => entry.metadata.reviewRound === 2));
  pass(`版本链与操作日志完整，本次生成 ${testAuditRecords} 条测试审计记录`);

  await governance.deprecateKnowledge(third._id, { actor: ACTOR.reviewer2, reason: '自动化停用测试' });
  assert.equal(await Knowledge.countDocuments({ knowledgeKey, status: 'published' }), 0);
  const afterDeprecate = await ragService.retrieveFromDB('治理自动化测试饮水条目', 'rag_rerank', { topK: 20, topN: 5 });
  assert.ok(!afterDeprecate.some((entry) => entry.knowledgeKey === knowledgeKey));
  pass('软删除后知识不再进入 RAG，数据库仍保留历史版本');

  await cleanup();
  assert.equal(await Knowledge.countDocuments({ knowledgeKey }), 0);
  pass('测试知识及测试审计已清理，不污染正式知识库');

  const [total, published, unreviewed, missingKey, missingHash, migrationLogs] = await Promise.all([
    Knowledge.countDocuments({}),
    Knowledge.countDocuments({ status: 'published' }),
    Knowledge.countDocuments({ reviewStatus: 'unreviewed' }),
    Knowledge.countDocuments({ knowledgeKey: { $exists: false } }),
    Knowledge.countDocuments({ contentHash: { $exists: false } }),
    KnowledgeGovernanceLog.countDocuments({ action: 'migrate' })
  ]);
  const report = [
    '# 知识版本治理报告', '',
    `> 时间：${new Date().toLocaleString('zh-CN')} ｜ 工作流检查：${checks.length}/${checks.length} 通过`, '',
    '## 一、治理规则', '',
    '- 每条知识具有 `knowledgeKey`、正文 SHA-256、递增 `version`、`draft/published/deprecated` 状态和审核状态。',
    '- 修订创建新草稿，不覆盖原文；初审通过后进入 `pending_second_review`，两名不同审核员通过后才为 `approved`；提交人不能审核自己创建的版本。',
    '- 新版发布后旧版自动停用并保留替代关系；原删除接口改为软删除；RAG 与向量服务只读取 `published` 条目。',
    '- `knowledgeKey + version` 唯一索引防止并发修订生成重复版本号。',
    '- 版本操作写入 `KnowledgeGovernanceLog`；批量导入与迁移只记录汇总，避免审计记录与十万级正文一一翻倍。', '',
    '## 二、存量迁移结果', '',
    '| 指标 | 结果 |',
    '|---|---:|',
    `| 正式知识总数 | ${total} |`,
    `| 已发布 | ${published} |`,
    `| 未经医学审核 | ${unreviewed} |`,
    `| 缺少 knowledgeKey | ${missingKey} |`,
    `| 缺少 contentHash | ${missingHash} |`,
    `| 迁移汇总审计 | ${migrationLogs} 条 |`, '',
    '- 预检发现 3003 条缺少内容哈希，已全部补齐；已有哈希不一致 0 条，重复内容哈希组 0 个。',
    '- 存量条目使用 `legacy-<ObjectId>` 作为稳定版本键，全部保留为版本 1。状态迁移为已发布只是保持原检索可用性，**不代表医学审核通过**。', '',
    '## 三、真实数据库工作流检查', '',
    ...checks.map((check) => `- ${check}。`),
    '',
    '## 四、权限与边界', '',
    '- 用户角色分为 `user/editor/reviewer/admin`；编辑与管理员可新增修订，审核员与管理员可审核发布，普通用户只能检索已发布知识。角色由数据库实时校验。',
    '- HTTP 权限、角色撤销及双人复核接口测试见 `docs/审核权限与双人复核报告.md`。',
    '- 当前 MongoDB 为单节点，发布与旧版停用使用顺序写入和失败补偿，不具备多文档事务保证；生产副本集应改用事务。',
    '- 已实现项目内医学资质人工核验登记、审核任务分配和前端治理工作台；这些记录不等于外部医学认证，真实身份与资质仍需人工核验。',
    '- 修订版本的向量不会继承；新版发布后需要重新向量化，才能进入纯向量或混合向量召回。',
    '- 未建立自动定时更新官方网页的机制；来源到期复审和医学内容审核仍需人工执行。'
  ];
  const outputPath = resolveTestReportPath(__dirname, '知识版本治理报告.md');
  fs.writeFileSync(outputPath, `${report.join('\n')}\n`, 'utf8');
  console.log(JSON.stringify({ passed: checks.length, total, published, unreviewed, missingKey, missingHash, migrationLogs, report: outputPath }, null, 2));
  await mongoose.disconnect();
})().catch(async (error) => {
  console.error('知识治理测试失败:', error);
  try { await cleanup(); } finally { await mongoose.disconnect(); }
  process.exit(1);
});
