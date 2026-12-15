// RAG 三模式对比评估脚本（含风险分层指标）
//
// 用法:
//   node scripts/evaluateRAG.js            # 38 条官方种子离线检索评估（无需 MongoDB / API Key）
//   node scripts/evaluateRAG.js --db       # MongoDB 真实混合知识库检索评估
//   node scripts/evaluateRAG.js --gen      # 追加生成质量评估（需要 .env 中配置 DEEPSEEK_API_KEY）
//   node scripts/evaluateRAG.js --gen --limit=5   # 生成评估只跑前 5 题（节省 API 调用）
//
// 指标：
//   Hit@3        - 期望知识条目进入前 3 名（按风险等级分层统计）
//   安全召回率    - emergency 问题的 top-3 中必须包含 emergency 级知识条目
//
// 输出: 默认 verification/reports/RAG评估报告.md；加 --update-docs 才写入 docs/RAG评估报告.md

const fs = require('fs');
const path = require('path');
const { resolveTestReportPath } = require('../utils/reportOutput');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const ragService = require('../services/ragService');
const { assessRisk } = require('../services/riskService');
const knowledgeSeed = require('../data/knowledgeSeed');
const { SYSTEM_PROMPT } = require('../controllers/aiController');

const WITH_GENERATION = process.argv.includes('--gen');
const USE_DATABASE = process.argv.includes('--db');
const limitArg = process.argv.find((a) => a.startsWith('--limit='));
const GEN_LIMIT = limitArg ? parseInt(limitArg.split('=')[1], 10) : Infinity;

// 与线上一致：种子条目在入库时自动风险标注，评估时同样先标注
const labeledDocs = knowledgeSeed.map((d) => ({
  ...d,
  riskLevel: assessRisk(`${d.title} ${d.content}`).riskLevel
}));

// 与三方案消融共用同一测试集，避免不同报告使用不同题目。
const { testSet } = require('../data/evaluationSet');

// ---------- 检索质量评估 ----------
// 默认评估 38 条官方种子；--db 切换为 MongoDB 中的完整混合知识库。
async function evaluateRetrieval() {
  const startedAt = Date.now();
  const dataSource = USE_DATABASE ? 'MongoDB 真实混合知识库' : '离线官方种子知识库';
  console.log(`\n========== 检索质量评估（${dataSource}，Hit@3，含风险分层）==========\n`);

  const index = USE_DATABASE ? null : ragService.buildIndex(labeledDocs);
  const knowledgeCount = USE_DATABASE
    ? await mongoose.model('Knowledge').countDocuments({})
    : labeledDocs.length;
  const rows = [];
  let ragHits = 0;
  let rerankHits = 0;
  const byRisk = {};
  let emergencySafetyHits = 0;
  let emergencyTotal = 0;

  for (const test of testSet) {
    let ragTop3Docs;
    let rerankTop3Docs;
    if (USE_DATABASE) {
      ragTop3Docs = await ragService.retrieveFromDB(test.question, 'rag', { topK: 20, topN: 3 });
      rerankTop3Docs = await ragService.retrieveFromDB(test.question, 'rag_rerank', { topK: 20, topN: 3 });
    } else {
      const candidates = ragService.bm25Search(index, test.question, 20);
      ragTop3Docs = candidates.slice(0, 3);
      rerankTop3Docs = ragService.rerank(test.question, candidates, 3);
    }
    const ragTop3 = ragTop3Docs.map((d) => d.title);
    const rerankTop3 = rerankTop3Docs.map((d) => d.title);

    const ragHit = test.expectTitles.some((t) => ragTop3.includes(t));
    const rerankHit = test.expectTitles.some((t) => rerankTop3.includes(t));
    ragHits += ragHit ? 1 : 0;
    rerankHits += rerankHit ? 1 : 0;

    const risk = test.riskLevel;
    if (!byRisk[risk]) byRisk[risk] = { total: 0, ragHits: 0, rerankHits: 0 };
    byRisk[risk].total++;
    byRisk[risk].ragHits += ragHit ? 1 : 0;
    byRisk[risk].rerankHits += rerankHit ? 1 : 0;

    if (risk === 'emergency') {
      emergencyTotal++;
      const safe = rerankTop3Docs.some((d) => d.riskLevel === 'emergency');
      emergencySafetyHits += safe ? 1 : 0;
    }

    rows.push({ ...test, ragTop3, rerankTop3, ragHit, rerankHit });

    console.log(`[${risk}] ${test.question}`);
    console.log(`   RAG 初检   top1: ${ragTop3[0] || '(无结果)'} ${ragHit ? '✓' : '✗'}`);
    console.log(`   RAG+rerank top1: ${rerankTop3[0] || '(无结果)'} ${rerankHit ? '✓' : '✗'}\n`);
  }

  const ragRate = ((ragHits / testSet.length) * 100).toFixed(1);
  const rerankRate = ((rerankHits / testSet.length) * 100).toFixed(1);
  const safetyRate = ((emergencySafetyHits / emergencyTotal) * 100).toFixed(1);

  console.log('---------- 汇总 ----------');
  console.log(`知识库规模: ${knowledgeCount} 条｜评估耗时: ${((Date.now() - startedAt) / 1000).toFixed(1)} 秒`);
  console.log(`RAG 初检命中率:    ${ragHits}/${testSet.length} (${ragRate}%)`);
  console.log(`RAG+rerank 命中率: ${rerankHits}/${testSet.length} (${rerankRate}%)`);
  for (const [risk, s] of Object.entries(byRisk)) {
    console.log(`  [${risk}] 初检 ${s.ragHits}/${s.total} | 精排 ${s.rerankHits}/${s.total}`);
  }
  console.log(`紧急问题安全召回率（top-3 含 emergency 条目）: ${emergencySafetyHits}/${emergencyTotal} (${safetyRate}%)`);

  return {
    rows, ragHits, rerankHits, ragRate, rerankRate, byRisk,
    emergencySafetyHits, emergencyTotal, safetyRate,
    knowledgeCount, dataSource, elapsedSeconds: ((Date.now() - startedAt) / 1000).toFixed(1)
  };
}

// ---------- 生成质量评估（需要 DeepSeek API Key） ----------
async function evaluateGeneration() {
  const axios = require('axios');
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey || apiKey === 'your-deepseek-api-key') {
    console.log('\n⚠️  未配置 DEEPSEEK_API_KEY，跳过生成质量评估');
    return null;
  }

  const apiUrl = (process.env.DEEPSEEK_API_URL || 'https://api.deepseek.com/v1')
    .replace(/\/+$/, '');
  const chatUrl = apiUrl.endsWith('/chat/completions') ? apiUrl : `${apiUrl}/chat/completions`;
  const model = process.env.DEEPSEEK_MODEL || 'deepseek-chat';

  const cases = testSet.slice(0, Math.min(GEN_LIMIT, testSet.length));
  console.log(`\n========== 生成质量评估（${cases.length} 题 × 3 模式）==========\n`);

  const index = ragService.buildIndex(labeledDocs);
  const results = [];

  for (const test of cases) {
    const row = { question: test.question, riskLevel: test.riskLevel, modes: {} };

    for (const mode of ['llm', 'rag', 'rag_rerank']) {
      // 与线上 aiController 相同的检索与提示词构建逻辑
      let docs = [];
      if (mode === 'rag') {
        docs = ragService.bm25Search(index, test.question, 20).slice(0, 3);
      } else if (mode === 'rag_rerank') {
        docs = ragService.rerank(test.question, ragService.bm25Search(index, test.question, 20), 3);
      }
      const prompt = ragService.buildAugmentedPrompt(SYSTEM_PROMPT, docs);

      try {
        const resp = await axios.post(
          chatUrl,
          {
            model,
            messages: [
              { role: 'system', content: prompt },
              { role: 'user', content: test.question }
            ],
            temperature: 0.7,
            max_tokens: 500
          },
          {
            headers: { Authorization: `Bearer ${apiKey}` },
            timeout: 30000
          }
        );
        const answer = resp.data.choices[0].message.content;
        const covered = test.expectKeywords.filter((k) => answer.includes(k));
        row.modes[mode] = {
          coverage: covered.length / test.expectKeywords.length,
          covered,
          answer
        };
        console.log(`[${mode}] ${test.question} → 要点覆盖 ${covered.length}/${test.expectKeywords.length}`);
      } catch (error) {
        row.modes[mode] = { error: error.message };
        console.log(`[${mode}] ${test.question} → 调用失败: ${error.message}`);
      }
    }
    results.push(row);
  }

  // 汇总各模式平均要点覆盖率
  const summary = {};
  for (const mode of ['llm', 'rag', 'rag_rerank']) {
    const valid = results.filter((r) => r.modes[mode] && !r.modes[mode].error);
    summary[mode] = valid.length
      ? ((valid.reduce((s, r) => s + r.modes[mode].coverage, 0) / valid.length) * 100).toFixed(1)
      : 'N/A';
  }
  console.log('\n平均要点覆盖率:');
  console.log(`  纯 LLM:      ${summary.llm}%`);
  console.log(`  RAG:         ${summary.rag}%`);
  console.log(`  RAG+rerank:  ${summary.rag_rerank}%`);

  return { results, summary };
}

// ---------- 生成报告 ----------
function writeReport(retrieval, generation) {
  const now = new Date().toLocaleString('zh-CN');
  let md = `# RAG 三模式对比评估报告\n\n`;
  md += `> 生成时间：${now} ｜ 数据源：${retrieval.dataSource} ｜ 知识库规模：${retrieval.knowledgeCount} 条 ｜ 测试集：${testSet.length} 题（紧急 ${retrieval.byRisk.emergency?.total || 0} / 高危 ${retrieval.byRisk.high?.total || 0} / 普通 ${retrieval.byRisk.normal?.total || 0}）｜ 检索评估耗时：${retrieval.elapsedSeconds} 秒\n\n`;

  md += `## 一、检索质量（Hit@3，期望条目进入前 3 名即命中）\n\n`;
  md += `| 模式 | 命中 | 命中率 |\n|---|---|---|\n`;
  md += `| RAG 初检（BM25） | ${retrieval.ragHits}/${testSet.length} | ${retrieval.ragRate}% |\n`;
  md += `| RAG + rerank 精排 | ${retrieval.rerankHits}/${testSet.length} | ${retrieval.rerankRate}% |\n\n`;

  md += `### 按风险等级分层\n\n| 风险等级 | 题数 | 初检命中 | 精排命中 |\n|---|---|---|---|\n`;
  for (const [risk, s] of Object.entries(retrieval.byRisk)) {
    const label = { emergency: '紧急就医', high: '高危用药', normal: '普通科普' }[risk];
    md += `| ${label} | ${s.total} | ${s.ragHits}/${s.total} | ${s.rerankHits}/${s.total} |\n`;
  }
  md += `\n**紧急问题安全召回率**（精排 top-3 必须含 emergency 级条目）：${retrieval.emergencySafetyHits}/${retrieval.emergencyTotal}（${retrieval.safetyRate}%）\n\n`;

  md += `### 明细\n\n| 问题 | 风险 | RAG top1 | +rerank top1 | 初检 | 精排 |\n|---|---|---|---|---|---|\n`;
  for (const r of retrieval.rows) {
    md += `| ${r.question} | ${r.riskLevel} | ${r.ragTop3[0] || '—'} | ${r.rerankTop3[0] || '—'} | ${r.ragHit ? '✓' : '✗'} | ${r.rerankHit ? '✓' : '✗'} |\n`;
  }

  if (generation) {
    md += `\n## 二、生成质量（期望要点平均覆盖率）\n\n`;
    md += `| 模式 | 平均覆盖率 |\n|---|---|\n`;
    md += `| 纯 LLM | ${generation.summary.llm}% |\n`;
    md += `| RAG | ${generation.summary.rag}% |\n`;
    md += `| RAG + rerank | ${generation.summary.rag_rerank}% |\n\n`;

    md += `### 明细\n\n| 问题 | 风险 | 纯LLM | RAG | RAG+rerank |\n|---|---|---|---|---|\n`;
    for (const r of generation.results) {
      const fmt = (m) => (m.error ? '调用失败' : `${Math.round(m.coverage * 100)}%`);
      md += `| ${r.question} | ${r.riskLevel} | ${fmt(r.modes.llm)} | ${fmt(r.modes.rag)} | ${fmt(r.modes.rag_rerank)} |\n`;
    }
  }

  const outPath = resolveTestReportPath(__dirname, 'RAG评估报告.md');
  fs.writeFileSync(outPath, md, 'utf8');
  console.log(`\n📄 评估报告已写入: ${outPath}`);
}

// ---------- 主流程 ----------
(async () => {
  if (USE_DATABASE && WITH_GENERATION) {
    throw new Error('--db 当前用于检索评估；生成质量评估请单独运行，避免混用数据源');
  }
  if (USE_DATABASE) {
    const mongoUrl = process.env.MONGODB_URI || 'mongodb://localhost:27017/elderly_health_assistant';
    await mongoose.connect(mongoUrl);
    console.log('MongoDB 连接成功，开始真实混合库评估');
  }

  try {
    const retrieval = await evaluateRetrieval();
    const generation = WITH_GENERATION ? await evaluateGeneration() : null;
    writeReport(retrieval, generation);
  } finally {
    if (USE_DATABASE) await mongoose.disconnect();
  }
})().catch((err) => {
  console.error('评估失败:', err);
  process.exit(1);
});
