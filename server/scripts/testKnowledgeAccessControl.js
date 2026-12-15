// 真实 HTTP 权限与双人复核测试；测试用户、知识和审计在结束时清理。
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const express = require('express');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const User = require('../models/User');
const Knowledge = require('../models/Knowledge');
const KnowledgeGovernanceLog = require('../models/KnowledgeGovernanceLog');
const knowledgeRoutes = require('../routes/knowledgeRoutes');
const ragService = require('../services/ragService');
const { JWT_SECRET } = require('../config/jwt');
const { resolveTestReportPath } = require('../utils/reportOutput');

const PREFIX = `governance-access-${Date.now()}`;
const FIXTURE_TITLE = '权限自动化测试饮水条目';
const INCOMPLETE_FIXTURE_TITLE = `${FIXTURE_TITLE}缺少来源资料`;
const checks = [];
const users = {};
let knowledgeKey = null;
let incompleteKnowledgeKey = null;
let server = null;

function pass(name) {
  checks.push(name);
  console.log(`✓ ${name}`);
}

function tokenFor(user) {
  return jwt.sign({ userId: user._id, email: user.email }, JWT_SECRET, { expiresIn: '10m' });
}

async function request(baseUrl, method, route, { token, body } = {}) {
  const response = await fetch(`${baseUrl}${route}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  return { status: response.status, body: await response.json() };
}

async function cleanup() {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
    server = null;
  }
  if (knowledgeKey) {
    await Knowledge.deleteMany({ knowledgeKey });
    await KnowledgeGovernanceLog.deleteMany({ knowledgeKey });
  }
  if (incompleteKnowledgeKey) {
    await Knowledge.deleteMany({ knowledgeKey: incompleteKnowledgeKey });
    await KnowledgeGovernanceLog.deleteMany({ knowledgeKey: incompleteKnowledgeKey });
  }
  const fixtures = await Knowledge.find(
    { title: { $in: [FIXTURE_TITLE, INCOMPLETE_FIXTURE_TITLE] } },
    { knowledgeKey: 1 }
  ).lean();
  const keys = fixtures.map((entry) => entry.knowledgeKey).filter(Boolean);
  if (keys.length) {
    await Knowledge.deleteMany({ knowledgeKey: { $in: keys } });
    await KnowledgeGovernanceLog.deleteMany({ knowledgeKey: { $in: keys } });
  }
  await User.deleteMany({ username: { $regex: '^governance-access-' } });
  ragService.invalidateCache();
}

(async () => {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/elderly_health_assistant');
  await cleanup();

  for (const role of ['user', 'editor', 'reviewer', 'admin']) {
    const count = role === 'reviewer' ? 2 : 1;
    for (let index = 1; index <= count; index += 1) {
      const key = count === 1 ? role : `${role}${index}`;
      const user = await User.create({
        username: `${PREFIX}-${key}`,
        email: `${PREFIX}-${key}@example.com`,
        password: 'test-password-not-for-production',
        role,
        medicalReview: ['reviewer', 'admin'].includes(role) ? {
          status: 'verified', organization: 'HTTP 自动化测试机构', professionalTitle: '测试医师', verifiedAt: new Date()
        } : { status: 'unverified' }
      });
      users[key] = { id: user._id, token: tokenFor(user) };
    }
  }

  const app = express();
  app.use(express.json());
  app.use('/api/knowledge', knowledgeRoutes);
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/knowledge`;

  let response = await request(baseUrl, 'POST', '/000000000000000000000000/review', { body: { decision: 'approved' } });
  assert.equal(response.status, 401);
  pass('未登录请求不能进入审核接口');

  response = await request(baseUrl, 'GET', '/', { token: users.user.token });
  assert.equal(response.status, 403);
  pass('普通用户不能查看治理列表');

  response = await request(baseUrl, 'GET', '/search?q=%E8%80%81%E5%B9%B4%E4%BA%BA%E9%A5%AE%E6%B0%B4', { token: users.user.token });
  assert.equal(response.status, 200);
  assert.equal(response.body.success, true);
  pass('普通用户仍可检索已发布知识');

  response = await request(baseUrl, 'POST', '/', {
    token: users.editor.token,
    body: {
      title: FIXTURE_TITLE,
      content: '权限自动化测试内容：老人应少量多次饮水。',
      category: '预防保健',
      source: '权限自动化测试',
      sourceType: 'custom',
      sourcePublisher: '康伴测试团队',
      sourcePublishedAt: new Date(Date.now() - 7 * 86400000).toISOString(),
      applicableScope: '仅用于自动化测试，不构成医疗建议',
      nextReviewAt: new Date(Date.now() + 180 * 86400000).toISOString()
    }
  });
  assert.equal(response.status, 201);
  const draft = response.body.data;
  knowledgeKey = draft.knowledgeKey;
  assert.equal(draft.reviewStatus, 'unreviewed');
  assert.equal(String(draft.createdBy), String(users.editor.id));
  pass('编辑可以创建草稿并记录提交人');

  response = await request(baseUrl, 'POST', '/', {
    token: users.editor.token,
    body: {
      title: INCOMPLETE_FIXTURE_TITLE,
      content: '缺少来源、发布日期和适用范围的测试草稿。',
      category: '预防保健'
    }
  });
  assert.equal(response.status, 201);
  incompleteKnowledgeKey = response.body.data.knowledgeKey;
  response = await request(baseUrl, 'POST', `/${response.body.data._id}/review`, {
    token: users.reviewer1.token,
    body: { decision: 'approved', comment: '缺少来源信息时不应通过' }
  });
  assert.equal(response.status, 400);
  assert.match(response.body.message, /来源质量信息未达标/);
  pass('缺少来源、发布日期、适用范围和复审日期的草稿不能通过审核');

  response = await request(baseUrl, 'POST', '/', {
    token: users.reviewer1.token,
    body: { title: `${FIXTURE_TITLE}越权`, content: '不应创建。', category: '预防保健' }
  });
  assert.equal(response.status, 403);
  pass('审核员不能越过编辑权限创建知识');

  response = await request(baseUrl, 'POST', `/${draft._id}/review`, { token: users.user.token, body: { decision: 'approved' } });
  assert.equal(response.status, 403);
  pass('普通用户不能审核知识');

  response = await request(baseUrl, 'GET', `/search?q=${encodeURIComponent(FIXTURE_TITLE)}`, { token: users.user.token });
  assert.equal(response.status, 200);
  assert.ok(!response.body.data.results.some((entry) => String(entry.id) === String(draft._id)));
  pass('未发布草稿不会通过普通检索接口泄露');

  response = await request(baseUrl, 'POST', `/${draft._id}/review`, {
    token: users.reviewer1.token,
    body: { decision: 'approved', comment: 'HTTP 初审' }
  });
  assert.equal(response.status, 200);
  assert.equal(response.body.data.reviewStatus, 'pending_second_review');
  pass('审核员初审后进入待复核状态');

  response = await request(baseUrl, 'POST', `/${draft._id}/publish`, { token: users.reviewer1.token, body: {} });
  assert.equal(response.status, 409);
  pass('初审后发布请求被拒绝');

  response = await request(baseUrl, 'POST', `/${draft._id}/review`, {
    token: users.reviewer1.token,
    body: { decision: 'approved', comment: '重复审核' }
  });
  assert.equal(response.status, 409);
  pass('同一审核员不能完成第二次复核');

  response = await request(baseUrl, 'POST', `/${draft._id}/review`, {
    token: users.reviewer2.token,
    body: { decision: 'approved', comment: 'HTTP 复审' }
  });
  assert.equal(response.status, 200);
  assert.equal(response.body.data.reviewStatus, 'approved');
  assert.notEqual(String(response.body.data.firstReviewedBy), String(response.body.data.reviewedBy));
  pass('另一名审核员复审后草稿达到可发布状态');

  response = await request(baseUrl, 'POST', `/${draft._id}/publish`, { token: users.editor.token, body: {} });
  assert.equal(response.status, 403);
  pass('编辑不能越过审核员权限发布知识');

  response = await request(baseUrl, 'POST', `/${draft._id}/publish`, { token: users.reviewer2.token, body: {} });
  assert.equal(response.status, 200);
  assert.equal(response.body.data.published.status, 'published');
  pass('审核员可以发布已完成双人复核的版本');

  const approvals = await KnowledgeGovernanceLog.find({ knowledgeKey, action: 'review', 'metadata.decision': 'approved' }).lean();
  assert.equal(approvals.length, 2);
  assert.deepEqual(approvals.map((entry) => entry.metadata.reviewRound).sort(), [1, 2]);
  assert.notEqual(String(approvals[0].actor), String(approvals[1].actor));
  pass('审计日志分别记录初审、复审及不同审核员');

  await User.updateOne({ _id: users.reviewer2.id }, { $set: { role: 'user' } });
  response = await request(baseUrl, 'POST', `/${draft._id}/deprecate`, { token: users.reviewer2.token, body: {} });
  assert.equal(response.status, 403);
  pass('角色撤销后旧 Token 立即失去审核权限');

  await User.updateOne({ _id: users.editor.id }, { $set: { isActive: false } });
  response = await request(baseUrl, 'PUT', `/${draft._id}`, {
    token: users.editor.token,
    body: { content: '停用账号不应能创建修订。' }
  });
  assert.equal(response.status, 401);
  pass('账号停用后旧 Token 立即失去编辑权限');

  await cleanup();
  assert.equal(await Knowledge.countDocuments({ knowledgeKey }), 0);
  assert.equal(await User.countDocuments({ username: { $regex: `^${PREFIX}-` } }), 0);
  pass('测试用户、知识与测试审计已清理');

  const report = [
    '# 审核权限与双人复核报告', '',
    `> 时间：${new Date().toLocaleString('zh-CN')} ｜ HTTP 与数据库检查：${checks.length}/${checks.length} 通过`, '',
    '## 权限矩阵', '',
    '| 能力 | user | editor | reviewer | admin |',
    '|---|:---:|:---:|:---:|:---:|',
    '| 检索已发布知识 | ✓ | ✓ | ✓ | ✓ |',
    '| 查看草稿、历史与审计 | — | ✓ | ✓ | ✓ |',
    '| 新增与修订 | — | ✓ | — | ✓ |',
    '| 初审、复审、发布与停用 | — | — | ✓ | ✓ |', '',
    '## 双人复核约束', '',
    '- 新草稿为 `unreviewed`；第一次通过变为 `pending_second_review`，第二次由不同审核员通过才变为 `approved`。',
    '- 提交人不能审核自己创建的版本；同一审核员重复审核、初审后发布、编辑发布均被拒绝。',
    '- 审核采用带阶段条件的原子更新，避免并发请求基于同一旧状态重复写入。',
    '- 角色和账号状态每次从数据库校验，不依赖 Token 中的角色，因此权限撤销立即生效。', '',
    '## 实测项目', '',
    ...checks.map((check) => `- ${check}。`), '',
    '## 边界', '',
    '- 角色只是系统权限，不代表已完成医学资质核验；真实审核仍需确认审核员身份和专业资质。',
    '- 已提供知识审核工作台和管理员资质核验登记；仍不等于外部医学认证。其他账号的角色可通过 `node scripts/setUserRole.js --username=<用户名> --role=<user|editor|reviewer|admin>` 设置。',
    '- 多文档发布仍未使用副本集事务，测试通过不等于已完成临床审核或生产安全认证。'
  ];
  const outputPath = resolveTestReportPath(__dirname, '审核权限与双人复核报告.md');
  fs.writeFileSync(outputPath, `${report.join('\n')}\n`, 'utf8');
  console.log(JSON.stringify({ passed: checks.length, report: outputPath }, null, 2));
  await mongoose.disconnect();
})().catch(async (error) => {
  console.error('权限与双人复核测试失败:', error);
  try { await cleanup(); } finally { await mongoose.disconnect(); }
  process.exit(1);
});
