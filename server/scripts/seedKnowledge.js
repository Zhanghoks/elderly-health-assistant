// 知识库初始化脚本 - 导入健康知识条目 + 同步药品数据
// 用法: node scripts/seedKnowledge.js
const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const Knowledge = require('../models/Knowledge');
const DrugInfo = require('../models/DrugInfo');
const knowledgeSeed = require('../data/knowledgeSeed');
const journalEvidenceSeed = require('../data/journalEvidenceSeed');
const { createKnowledge } = require('../services/knowledgeGovernanceService');
const { inferSourceType } = require('../services/knowledgeQualityService');

async function seedKnowledge() {
  try {
    const mongoUrl = process.env.MONGODB_URI || 'mongodb://localhost:27017/elderly_health_assistant';
    await mongoose.connect(mongoUrl);
    console.log('MongoDB 连接成功');

    // 1. 导入权威健康知识条目与国际顶刊循证文献（幂等：按标题去重）
    const allSeedDocs = [
      ...knowledgeSeed.map((item) => ({ ...item, seedReason: '权威种子知识初始化' })),
      ...journalEvidenceSeed.map((item) => ({ ...item, seedReason: '国际顶刊循证知识初始化' }))
    ];
    let added = 0;
    let skipped = 0;
    for (const item of allSeedDocs) {
      const exists = await Knowledge.findOne({ title: item.title });
      if (exists) {
        skipped++;
        continue;
      }
      await createKnowledge({
        ...item,
        sourceType: item.sourceType || inferSourceType(item)
      }, { status: 'published', reason: item.seedReason });
      added++;
    }
    console.log(`健康知识条目: 新增 ${added} 条, 跳过已存在 ${skipped} 条`);

    // 2. 把药品数据同步为知识条目（用药安全分类）
    const drugs = await DrugInfo.find({});
    let drugAdded = 0;
    for (const drug of drugs) {
      const title = `药品说明：${drug.drugName}`;
      const exists = await Knowledge.findOne({ title });
      if (exists) continue;

      const content = [
        `${drug.drugName}（${drug.category || '未分类'}，主要成分：${drug.activeIngredient || '不详'}）`,
        drug.description,
        drug.indications ? `适应症：${drug.indications}` : '',
        drug.dosageInfo ? `用法用量：${drug.dosageInfo}` : '',
        drug.sideEffects ? `不良反应：${drug.sideEffects}` : '',
        drug.contraindications ? `禁忌：${drug.contraindications}` : '',
        drug.interactions ? `药物相互作用：${drug.interactions}` : ''
      ].filter(Boolean).join('\n');

      await createKnowledge({
        title,
        category: '用药安全',
        source: '药品数据库',
        sourceType: 'drug',
        authority: 2,
        tags: ['药品', drug.drugName, drug.category].filter(Boolean),
        content
      }, { status: 'published', reason: '药品数据库同步' });
      drugAdded++;
    }
    console.log(`药品知识条目: 新增 ${drugAdded} 条（共 ${drugs.length} 条药品数据）`);

    const total = await Knowledge.countDocuments({});
    console.log(`\n✅ 知识库初始化完成，当前共 ${total} 条知识`);

    await mongoose.disconnect();
  } catch (error) {
    console.error('❌ 知识库初始化失败:', error.message);
    console.error('请确认 MongoDB 已启动且 MONGODB_URI 配置正确');
    process.exit(1);
  }
}

seedKnowledge();
