// 离线编译三层检索体系的第一层（Index）与第二层（LLM Wiki）
// 用法：
//   node scripts/buildWiki.js          # 使用确定性结构化编译（零 API 依赖）
//   node scripts/buildWiki.js --llm    # 若已配置 DEEPSEEK_API_KEY，则调用 LLM 综合提炼
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const mongoose = require('mongoose');
const { mongoConfig } = require('../config/db');
const { compileWiki } = require('../services/llmWikiService');

async function main() {
  const useLLM = process.argv.includes('--llm');
  let connected = false;

  if (process.env.MONGODB_URI && !process.argv.includes('--seed-only')) {
    try {
      await mongoose.connect(mongoConfig.uri, {
        ...mongoConfig.options,
        serverSelectionTimeoutMS: 2000
      });
      connected = true;
    } catch (err) {
      console.log('未检测到运行中的 MongoDB，将使用内置权威种子库编译 Wiki。');
    }
  }

  try {
    const { index, lint } = await compileWiki({
      useLLM,
      reason: useLLM ? 'CLI 脚本触发（LLM 提炼模式）' : 'CLI 脚本触发（结构化编译）'
    });

    console.log('✅ 三层知识百科编译完成');
    console.log(`- 专题百科数：${index.totalPages}`);
    console.log(`- 覆盖原始知识：${index.totalSourceDocs}`);
    console.log(`- 分类数：${index.categories.length}（${index.categories.join('、')}）`);
    if (index.corpusBreakdown?.byPlatform) {
      console.log('- 多源语料分布：', JSON.stringify(index.corpusBreakdown));
    }
    console.log('- Lint 健康检查：', JSON.stringify(lint.stats));
    if (!lint.healthy) {
      console.warn('⚠️ 发现 Wiki 校验问题：', { brokenLinks: lint.brokenLinks, missingSources: lint.missingSources });
      process.exitCode = 1;
    }
  } finally {
    if (connected) await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error('编译失败:', err);
  process.exit(1);
});
