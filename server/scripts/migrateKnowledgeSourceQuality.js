// 存量知识来源分层修正（默认演练，不自动把任何条目改成“已审核”）。
// 用法：
//   node scripts/migrateKnowledgeSourceQuality.js
//   node scripts/migrateKnowledgeSourceQuality.js --apply
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const mongoose = require('mongoose');
const Knowledge = require('../models/Knowledge');

function reportLine(label, value) {
  console.log(`${label}: ${value}`);
}

async function main() {
  const apply = process.argv.includes('--apply');
  const mongoUrl = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/elderly_health_assistant';
  await mongoose.connect(mongoUrl);

  const communityFilter = {
    sourceType: 'dataset',
    source: /CMedQA2|社区问答/i
  };
  const communityCount = await Knowledge.countDocuments(communityFilter);
  const publishedCount = await Knowledge.countDocuments({ status: 'published' });
  const missingPublisher = await Knowledge.countDocuments({ status: 'published', sourcePublisher: { $in: ['', null] } });
  const missingPublishedAt = await Knowledge.countDocuments({ status: 'published', sourcePublishedAt: { $exists: false } });
  const missingScope = await Knowledge.countDocuments({ status: 'published', applicableScope: { $in: ['', null] } });
  const reviewStatusRows = await Knowledge.aggregate([
    { $match: { status: 'published' } },
    { $group: { _id: '$reviewStatus', count: { $sum: 1 } } }
  ]);

  console.log(`模式：${apply ? 'APPLY（写库）' : 'DRY-RUN（仅报告）'}`);
  reportLine('已发布知识总量', publishedCount);
  reportLine('可识别为 CMedQA2 社区问答的 dataset 条目', communityCount);
  reportLine('已发布但缺少 sourcePublisher', missingPublisher);
  reportLine('已发布但缺少 sourcePublishedAt', missingPublishedAt);
  reportLine('已发布但缺少 applicableScope', missingScope);
  console.log('已发布条目的 reviewStatus 分布:', reviewStatusRows);

  if (!apply) {
    console.log('\n本次为演练。确认后使用 --apply 执行 sourceType 修正；不会修改 reviewStatus。');
    await mongoose.disconnect();
    return;
  }

  const result = await Knowledge.updateMany(communityFilter, { $set: { sourceType: 'community_qa' } });
  console.log(`已修正 sourceType=community_qa：${result.modifiedCount} 条`);
  console.log('注意：来源发布日期、发布机构、适用范围仍需人工补齐，未自动伪造。');
  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error('迁移失败:', error);
  try { await mongoose.disconnect(); } catch (disconnectError) { /* noop */ }
  process.exit(1);
});
