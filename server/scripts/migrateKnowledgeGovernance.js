// 存量知识治理回填。默认仅预检；确认后使用 --apply 写入。
// node scripts/migrateKnowledgeGovernance.js
// node scripts/migrateKnowledgeGovernance.js --apply
const path = require('path');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const Knowledge = require('../models/Knowledge');
const { contentHash } = require('../services/chunkService');
const { record } = require('../services/knowledgeGovernanceService');

const APPLY = process.argv.includes('--apply');
const BATCH_SIZE = 1000;

(async () => {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/elderly_health_assistant');
  const total = await Knowledge.countDocuments({});
  const missingFilter = {
    $or: [
      { contentHash: { $exists: false } },
      { knowledgeKey: { $exists: false } },
      { version: { $exists: false } },
      { status: { $exists: false } },
      { reviewStatus: { $exists: false } },
      { effectiveAt: { $exists: false } },
      { governanceSchemaVersion: { $exists: false } }
    ]
  };
  const candidates = await Knowledge.find(missingFilter)
    .select('title content contentHash knowledgeKey version status reviewStatus effectiveAt governanceSchemaVersion createdAt')
    .lean();

  // 内容可能被历史手工修改过；除缺失项外，也检查已有哈希是否仍与正文一致。
  const hashCandidates = await Knowledge.find({ contentHash: { $type: 'string' } })
    .select('content contentHash').lean();
  const hashCorrections = hashCandidates.filter((doc) => contentHash(doc.content) !== doc.contentHash);
  const correctionIds = new Set(hashCorrections.map((doc) => String(doc._id)));
  const operationsById = new Map();

  const missing = { contentHash: 0, knowledgeKey: 0, version: 0, status: 0, reviewStatus: 0, effectiveAt: 0, governanceSchemaVersion: 0 };
  for (const doc of candidates) {
    const set = {};
    for (const field of Object.keys(missing)) {
      if (doc[field] === undefined || doc[field] === null) missing[field]++;
    }
    if (!doc.contentHash || correctionIds.has(String(doc._id))) set.contentHash = contentHash(doc.content);
    if (!doc.knowledgeKey) set.knowledgeKey = `legacy-${doc._id}`;
    if (doc.version === undefined || doc.version === null) set.version = 1;
    if (!doc.status) set.status = 'published';
    if (!doc.reviewStatus) set.reviewStatus = 'unreviewed';
    if (!doc.effectiveAt) set.effectiveAt = doc.createdAt || new Date();
    if (!doc.governanceSchemaVersion) set.governanceSchemaVersion = 1;
    operationsById.set(String(doc._id), set);
  }
  for (const doc of hashCorrections) {
    if (!operationsById.has(String(doc._id))) operationsById.set(String(doc._id), { contentHash: contentHash(doc.content) });
  }

  const duplicateGroups = await Knowledge.aggregate([
    { $match: { contentHash: { $type: 'string' } } },
    { $group: { _id: '$contentHash', count: { $sum: 1 }, titles: { $push: '$title' } } },
    { $match: { count: { $gt: 1 } } },
    { $limit: 5 }
  ], { allowDiskUse: true });
  const duplicateGroupCount = await Knowledge.aggregate([
    { $match: { contentHash: { $type: 'string' } } },
    { $group: { _id: '$contentHash', count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } },
    { $count: 'groups' }
  ], { allowDiskUse: true });

  const summary = {
    mode: APPLY ? 'apply' : 'dry-run',
    total,
    pendingDocuments: operationsById.size,
    missing,
    hashCorrections: hashCorrections.length,
    duplicateContentHashGroups: duplicateGroupCount[0]?.groups || 0,
    duplicateSamples: duplicateGroups.map((group) => ({ count: group.count, titles: group.titles.slice(0, 3) }))
  };
  console.log(JSON.stringify(summary, null, 2));

  if (APPLY) {
    let processed = 0;
    let operations = [];
    const flush = async () => {
      if (!operations.length) return;
      await Knowledge.bulkWrite(operations, { ordered: false });
      processed += operations.length;
      operations = [];
      console.log(`治理元数据回填进度：${processed}/${operationsById.size}`);
    };
    for (const [id, set] of operationsById) {
      operations.push({ updateOne: { filter: { _id: id }, update: { $set: set } } });
      if (operations.length >= BATCH_SIZE) await flush();
    }
    await flush();
    await record({ action: 'migrate', reason: '知识版本治理存量回填', metadata: summary });

    const remaining = await Knowledge.countDocuments(missingFilter);
    const [published, unreviewed, versionOne] = await Promise.all([
      Knowledge.countDocuments({ status: 'published' }),
      Knowledge.countDocuments({ reviewStatus: 'unreviewed' }),
      Knowledge.countDocuments({ version: 1 })
    ]);
    console.log(JSON.stringify({ applied: processed, remaining, published, unreviewed, versionOne }, null, 2));
    if (remaining !== 0) throw new Error(`仍有 ${remaining} 条知识缺少治理元数据`);
  }
  await mongoose.disconnect();
})().catch(async (error) => {
  console.error('知识治理迁移失败:', error);
  await mongoose.disconnect();
  process.exit(1);
});
