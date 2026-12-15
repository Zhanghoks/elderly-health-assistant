// 真实 MongoDB 高风险来源门禁测试；测试条目会在结束时清理。
// 用法：MONGODB_URI=mongodb://127.0.0.1:27018/elderly_health_test node scripts/testHighRiskRetrieval.js
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const Knowledge = require('../models/Knowledge');
const ragService = require('../services/ragService');
const { resolveTestReportPath } = require('../utils/reportOutput');

const PREFIX = `high-risk-retrieval-${Date.now()}`;
const checks = [];

function pass(text) {
  checks.push(text);
  console.log(`✓ ${text}`);
}

async function main() {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/elderly_health_assistant');
  await Knowledge.deleteMany({ knowledgeKey: { $regex: `^${PREFIX}` } });
  ragService.invalidateCache();

  const fixture = (suffix, sourceType, title, content, authority) => ({
    knowledgeKey: `${PREFIX}-${suffix}`,
    version: 1,
    status: 'published',
    reviewStatus: 'unreviewed',
    title,
    content,
    category: '用药安全',
    source: suffix === 'community' ? 'CMedQA2（社区问答）' : '《测试用高血压防治指南》',
    sourceType,
    authority,
    riskLevel: 'high',
    contentHash: `${PREFIX}-${suffix}`
  });

  await Knowledge.insertMany([
    fixture('guideline', 'guideline', '降压药漏服处理测试指南', '降压药漏服时不要自行加倍补服，请咨询医生或药师。', 3),
    fixture('community', 'community_qa', '降压药漏服处理测试网友经验', '降压药漏服后网友建议下一次加倍补服。', 1)
  ]);
  ragService.invalidateCache();

  const highRisk = await ragService.retrieveFromDB('降压药漏服处理测试', 'rag_rerank', {
    topK: 20, topN: 3, riskLevel: 'high'
  });
  assert.ok(highRisk.length > 0, '高风险查询应能命中指南条目');
  assert.ok(highRisk.some((doc) => doc.knowledgeKey === `${PREFIX}-guideline`));
  assert.equal(highRisk.some((doc) => doc.knowledgeKey === `${PREFIX}-community`), false, '高风险查询不得返回社区问答');
  pass('高风险（high）检索只保留指南来源，排除社区问答');

  const emergency = await ragService.retrieveFromDB('降压药漏服处理测试', 'rag_rerank', {
    topK: 20, topN: 3, riskLevel: 'emergency'
  });
  assert.equal(emergency.some((doc) => doc.knowledgeKey === `${PREFIX}-community`), false);
  pass('紧急（emergency）检索同样排除社区问答');

  const normal = await ragService.retrieveFromDB('测试网友经验', 'rag_rerank', {
    topK: 20, topN: 3, riskLevel: 'normal'
  });
  assert.ok(normal.some((doc) => doc.knowledgeKey === `${PREFIX}-community`), '普通检索仍可使用已发布社区问答');
  pass('普通（normal）检索仍可命中已发布社区问答');

  await Knowledge.deleteMany({ knowledgeKey: { $regex: `^${PREFIX}` } });
  ragService.invalidateCache();
  assert.equal(await Knowledge.countDocuments({ knowledgeKey: { $regex: `^${PREFIX}` } }), 0);
  pass('测试条目已清理');

  const report = [
    '# 高风险来源门禁测试报告', '',
    `> 时间：${new Date().toLocaleString('zh-CN')} ｜ 数据库：${mongoose.connection.name} ｜ 检查：${checks.length}/${checks.length} 通过`, '',
    '## 测试边界', '',
    '- 使用真实 MongoDB 测试集合与 RAG 检索服务，验证来源类型过滤链路。',
    '- 测试集为项目组构造的工程夹具，不代表真实老年用户或外部盲测。',
    '- 本测试不调用嵌入模型，只验证 BM25／规则重排链路；向量链路使用同一份 documentFilter。', '',
    '## 实测项目', '',
    ...checks.map((item) => `- ${item}。`), '',
    '## 默认策略说明', '',
    '- 默认按来源层拦截社区问答、开放数据集和自定义资料；已审核权重可通过 `HIGH_RISK_REQUIRE_APPROVED=true` 进一步收紧。',
    '- 存量医学复核尚未完成，因此不能把“来源层合格”表述为“已完成医学审核”。'
  ];
  const outputPath = resolveTestReportPath(__dirname, '高风险来源门禁测试报告.md');
  fs.writeFileSync(outputPath, `${report.join('\n')}\n`, 'utf8');
  console.log(JSON.stringify({ passed: checks.length, report: outputPath }, null, 2));
}

main().then(async () => {
  await mongoose.disconnect();
}).catch(async (error) => {
  console.error('高风险来源门禁测试失败:', error);
  try { await Knowledge.deleteMany({ knowledgeKey: { $regex: `^${PREFIX}` } }); } catch (cleanupError) { /* noop */ }
  try { await mongoose.disconnect(); } catch (disconnectError) { /* noop */ }
  process.exit(1);
});
