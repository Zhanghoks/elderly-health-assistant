// 小批量向量入库后的真实 MongoDB 冒烟评估。
// 前置：MongoDB 与本地 embedding_service.py --serve 均已启动。
const path = require('path');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const ragService = require('../services/ragService');
const Knowledge = require('../models/Knowledge');

const cases = [
  { question: '中风怎么快速识别？', expected: '脑卒中（中风）的快速识别与急救' },
  { question: '老年人每天应该喝多少水？', expected: '老年人饮水指南' },
  { question: '记性变差是不是老年痴呆了？', expected: '认知功能下降的早期信号' }
];
const modes = ['vector', 'hybrid', 'hybrid_rerank'];

(async () => {
  const mongoUrl = process.env.MONGODB_URI || 'mongodb://localhost:27017/elderly_health_assistant';
  await mongoose.connect(mongoUrl);
  const vectorCount = await Knowledge.countDocuments({
    embeddingModel: 'BAAI/bge-large-zh-v1.5',
    embeddingDimensions: 1024
  });
  const totalCount = await Knowledge.countDocuments({});
  console.log(JSON.stringify({ totalCount, vectorCount, modes }));

  const results = [];
  for (const mode of modes) {
    for (const test of cases) {
      const startedAt = performance.now();
      const docs = await ragService.retrieveFromDB(test.question, mode, { topK: 20, topN: 3 });
      const elapsedMs = Math.round(performance.now() - startedAt);
      const titles = docs.map((doc) => doc.title);
      const result = {
        mode,
        question: test.question,
        expected: test.expected,
        top1: titles[0] || null,
        top1Hit: titles[0] === test.expected,
        hitAt3: titles.includes(test.expected),
        sourceCount: docs.length,
        elapsedMs,
        titles
      };
      results.push(result);
      console.log(JSON.stringify(result));
    }
  }

  const passed = results.filter((result) => result.hitAt3).length;
  console.log(JSON.stringify({ hitAt3: `${passed}/${results.length}`, results }));
  await mongoose.disconnect();
})().catch(async (error) => {
  console.error('向量检索评估失败:', error);
  await mongoose.disconnect();
  process.exit(1);
});
