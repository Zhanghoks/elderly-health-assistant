// 多源外部循证语料统一采集编排脚本（Zenodo + Europe PMC 顶刊 + GitHub MedicalKG + GitHub cMedQA2）
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const Knowledge = require('../models/Knowledge');
const { ingestZenodo } = require('./ingestZenodoTopJournals');
const { ingestEuropePmc } = require('./ingestEuropePmcTopJournals');
const { ingestGithubMedicalKG } = require('./ingestGithubMedicalKG');
const { ingestGithubCmedqa } = require('./ingestGithubCmedqa');

const STATS_PATH = path.join(__dirname, '../data/corpusStats.json');

async function computeCorpusBreakdown() {
  const [totalDocs, bySourceTypeRows, byCategoryRows, journalCount, zenodoCount, githubKgCount, githubQaCount, officialCount, drugCount] = await Promise.all([
    Knowledge.countDocuments({ status: 'published' }),
    Knowledge.aggregate([{ $match: { status: 'published' } }, { $group: { _id: '$sourceType', count: { $sum: 1 } } }]),
    Knowledge.aggregate([{ $match: { status: 'published' } }, { $group: { _id: '$category', count: { $sum: 1 } } }]),
    Knowledge.countDocuments({ status: 'published', sourceType: 'guideline', sourceUrl: /doi\.org/i }),
    Knowledge.countDocuments({ status: 'published', source: /^Zenodo/i }),
    Knowledge.countDocuments({ status: 'published', source: /QASystemOnMedicalKG/i }),
    Knowledge.countDocuments({ status: 'published', source: /cMedQA2/i }),
    Knowledge.countDocuments({ status: 'published', sourceType: 'official' }),
    Knowledge.countDocuments({ status: 'published', sourceType: 'drug' })
  ]);

  const toMap = (rows) => Object.fromEntries(rows.map((r) => [r._id || 'unknown', r.count]));
  return {
    updatedAt: new Date().toISOString(),
    totalDocs,
    bySourceType: toMap(bySourceTypeRows),
    byCategory: toMap(byCategoryRows),
    byPlatform: {
      journals: journalCount,
      zenodo: zenodoCount,
      githubKg: githubKgCount,
      githubQa: githubQaCount,
      official: officialCount,
      drugs: drugCount
    }
  };
}

async function main() {
  const startedAt = Date.now();
  const mongoUrl = process.env.MONGODB_URI || 'mongodb://localhost:27017/elderly_health_assistant';
  await mongoose.connect(mongoUrl);
  console.log('🔗 MongoDB 连接成功，开始多源外部语料采集...');

  const results = [];
  for (const runner of [
    () => ingestZenodo({ maxItems: 240 }),
    () => ingestEuropePmc({ maxItems: 450 }),
    () => ingestGithubMedicalKG({ maxItems: 450 }),
    () => ingestGithubCmedqa({ maxItems: 600 })
  ]) {
    try {
      const res = await runner();
      results.push(res);
      console.log(`✅ [${res.name}] 候选 ${res.candidates} -> 新增 ${res.inserted} 条（跳过重复 ${res.skippedDup}），库内累计 ${res.totalInDb} 条`);
    } catch (err) {
      console.error('❌ 单源采集异常:', err.message);
      results.push({ name: 'error', error: err.message });
    }
  }

  const breakdown = await computeCorpusBreakdown();
  fs.writeFileSync(STATS_PATH, `${JSON.stringify({ ...breakdown, ingestionRuns: results }, null, 2)}\n`, 'utf8');
  console.log('\n📊 多源语料统计汇总:', JSON.stringify(breakdown, null, 2));
  console.log(`⏱️  总耗时: ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);

  await mongoose.disconnect();
}

if (require.main === module) {
  main().catch((err) => {
    console.error('❌ 外部语料编排失败:', err);
    process.exit(1);
  });
}

module.exports = { computeCorpusBreakdown };
