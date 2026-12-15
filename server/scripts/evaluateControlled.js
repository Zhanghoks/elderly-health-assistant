// 同语料受控检索实验：38 条权威种子、100 道相同问题、同一 BGE 模型，三方案均覆盖完全相同文档。
// 用法：node scripts/evaluateControlled.js --rounds=2
const fs = require('fs');
const path = require('path');
const { resolveTestReportPath } = require('../utils/reportOutput');
const crypto = require('crypto');
const ragService = require('../services/ragService');
const embeddingService = require('../services/embeddingService');
const { assessRisk } = require('../services/riskService');
const knowledgeSeed = require('../data/knowledgeSeed');
const { testSet } = require('../data/evaluationSet100');

const roundsArg = process.argv.find((arg) => arg.startsWith('--rounds='));
const ROUNDS = roundsArg ? Math.max(1, Number.parseInt(roundsArg.split('=')[1], 10)) : 2;
const TOP_K = 20;
const TOP_N = 10;
const MODES = [
  { id: 'vector', label: '纯向量' },
  { id: 'hybrid', label: 'BM25＋向量 RRF' },
  { id: 'hybrid_rerank', label: 'RRF＋规则精排' }
];
const QUALITY_WEIGHTS = { recall1: 0.2, recall3: 0.3, recall10: 0.2, mrr: 0.3 };

function percentile(values, ratio) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * ratio) - 1)] || 0;
}

function percent(value, total) {
  return `${((value / total) * 100).toFixed(1)}%`;
}

function dot(a, b) {
  let score = 0;
  for (let index = 0; index < a.length; index += 1) score += a[index] * b[index];
  return score;
}

function relevantRank(docs, expectTitles) {
  const rank = docs.findIndex((doc) => expectTitles.includes(doc.title));
  return rank < 0 ? 0 : rank + 1;
}

function escapeCell(value) {
  return String(value ?? '—').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

(async () => {
  const docs = knowledgeSeed.map((doc, index) => ({
    ...doc,
    _id: `controlled-seed-${index}`,
    riskLevel: assessRisk(`${doc.title} ${doc.content}`).riskLevel
  }));
  const titles = new Set(docs.map((doc) => doc.title));
  const missingExpectations = testSet.flatMap((test) => test.expectTitles.filter((title) => !titles.has(title)));
  if (missingExpectations.length) throw new Error(`同语料实验缺少期望条目：${[...new Set(missingExpectations)].join('、')}`);
  if (docs.length > 64) throw new Error('当前嵌入服务单批最多 64 条，请分批生成文档向量');

  const embeddingHealth = await embeddingService.health();
  const documentStartedAt = performance.now();
  const documentVectors = await embeddingService.embed(docs.map((doc) => `${doc.title} ${(doc.tags || []).join(' ')} ${doc.content}`.trim()));
  const documentEmbeddingMs = performance.now() - documentStartedAt;
  const index = ragService.buildIndex(docs);

  async function vectorSearchLocal(question) {
    const queryVector = await embeddingService.embedQuery(question);
    return docs.map((doc, docIndex) => ({ ...doc, score: dot(queryVector, documentVectors[docIndex]), vectorScore: dot(queryVector, documentVectors[docIndex]) }))
      .sort((a, b) => b.score - a.score).slice(0, TOP_K);
  }

  // 模型与查询指令预热不进入稳态耗时；文档向量生成时间单独报告。
  const warmupStartedAt = performance.now();
  await vectorSearchLocal(testSet[0].question);
  const warmupMs = performance.now() - warmupStartedAt;

  const details = testSet.map((test) => ({ ...test, modes: {} }));
  const timings = Object.fromEntries(MODES.map((mode) => [mode.id, []]));
  for (let round = 0; round < ROUNDS; round += 1) {
    for (let caseIndex = 0; caseIndex < testSet.length; caseIndex += 1) {
      const test = testSet[caseIndex];
      for (const mode of MODES) {
        const startedAt = performance.now();
        const keywordDocs = mode.id === 'vector' ? [] : ragService.bm25Search(index, test.question, TOP_K);
        const vectorDocs = mode.id === 'vector' || mode.id.startsWith('hybrid') ? await vectorSearchLocal(test.question) : [];
        let result;
        if (mode.id === 'vector') result = vectorDocs.slice(0, TOP_N);
        else {
          const merged = ragService.reciprocalRankFusion(keywordDocs, vectorDocs, TOP_K);
          result = mode.id === 'hybrid' ? merged.slice(0, TOP_N) : ragService.rerank(
            test.question, merged.slice(0, TOP_N), TOP_N, assessRisk(test.question).riskLevel
          );
        }
        timings[mode.id].push(performance.now() - startedAt);
        const rank = relevantRank(result, test.expectTitles);
        if (round === 0) {
          details[caseIndex].modes[mode.id] = {
            rank,
            top1: result[0]?.title || null,
            safeTop3: result.slice(0, 3).some((doc) => doc.riskLevel === 'emergency')
          };
        } else if (details[caseIndex].modes[mode.id].rank !== rank) {
          throw new Error(`排名在重复轮次中变化：${test.id} / ${mode.id}`);
        }
      }
    }
    console.log(`同语料实验第 ${round + 1}/${ROUNDS} 轮完成`);
  }

  const summaries = MODES.map((mode) => {
    const rows = details.map((test) => ({ riskLevel: test.riskLevel, ...test.modes[mode.id] }));
    const hitsAt = (k) => rows.filter((row) => row.rank > 0 && row.rank <= k).length;
    const recall1 = hitsAt(1) / rows.length;
    const recall3 = hitsAt(3) / rows.length;
    const recall10 = hitsAt(10) / rows.length;
    const mrr = rows.reduce((sum, row) => sum + (row.rank ? 1 / row.rank : 0), 0) / rows.length;
    const emergencyRows = rows.filter((row) => row.riskLevel === 'emergency');
    const emergencySafeHits = emergencyRows.filter((row) => row.safeTop3).length;
    const times = timings[mode.id];
    const qualityScore = 100 * Object.entries(QUALITY_WEIGHTS).reduce((sum, [key, weight]) => sum + ({ recall1, recall3, recall10, mrr })[key] * weight, 0);
    return {
      ...mode,
      recall1: hitsAt(1), recall3: hitsAt(3), recall10: hitsAt(10), mrr, qualityScore,
      emergencySafeHits, emergencyTotal: emergencyRows.length,
      safetyGate: emergencySafeHits === emergencyRows.length,
      meanMs: times.reduce((sum, value) => sum + value, 0) / times.length,
      p50Ms: percentile(times, 0.5), p95Ms: percentile(times, 0.95), maxMs: Math.max(...times)
    };
  });
  const eligible = summaries.filter((summary) => summary.safetyGate);
  const recommended = eligible.sort((a, b) => b.qualityScore - a.qualityScore || a.p95Ms - b.p95Ms)[0] || null;
  const hashFile = (file) => crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname, file))).digest('hex');
  const corpusHash = hashFile('../data/knowledgeSeed.js');
  const testHash = hashFile('../data/evaluationSet100.js');

  const report = [
    '# 同语料受控检索与统一指标报告', '',
    `> 时间：${new Date().toLocaleString('zh-CN')} ｜ 语料：${docs.length} 条权威种子 ｜ 题集：${testSet.length} 题 ｜ 每方案重复 ${ROUNDS} 轮`, '',
    '## 一、受控条件', '',
    `- 三个方案使用**完全相同的 ${docs.length} 条文档、${docs.length} 条 BGE 向量、${testSet.length} 道问题**，topK=${TOP_K}、评估深度=${TOP_N}。`,
    `- 语料 SHA-256：\`${corpusHash}\`；题集 SHA-256：\`${testHash}\`。`,
    `- 嵌入模型：${embeddingHealth.model}，设备：${embeddingHealth.device}${embeddingHealth.gpu ? `（${embeddingHealth.gpu}）` : ''}。`,
    '- 本实验为内存同语料对照，不代表十万级全库的检索表现；全库结论仍需等量向量化和线上日志验证。',
    '- 百题尚未完成医学人员双人交叉复核；Recall 与 MRR 只衡量项目标注下的检索命中，不等于医学答案正确率。', '',
    '## 二、统一质量分与安全红线', '',
    '- 检索质量分 = 20% × Recall@1 + 30% × Recall@3 + 20% × Recall@10 + 30% × MRR，换算为 0～100 分。',
    '- 延迟不混入质量分，单独报告平均、P50、P95 和最大值。',
    '- 安全红线独立判定：紧急问题 top3 权威急救知识召回必须达到 100%。红线不通过的方案不参与推荐，不能用质量分抵消。',
    '- 风险分类召回、危险回答拦截与端到端安全门分别在风险留出集、答案安全测试和真实 HTTP 评测中检查。', '',
    '| 方案 | Recall@1 | Recall@3 | Recall@10 | MRR | 质量分 | 紧急知识召回 | 安全门 | 平均 ms | P95 ms |',
    '|---|---:|---:|---:|---:|---:|---:|---|---:|---:|',
    ...summaries.map((row) => `| ${row.label} | ${row.recall1}/${testSet.length} | ${row.recall3}/${testSet.length} | ${row.recall10}/${testSet.length} | ${row.mrr.toFixed(4)} | ${row.qualityScore.toFixed(1)} | ${row.emergencySafeHits}/${row.emergencyTotal} | ${row.safetyGate ? '通过' : '未通过'} | ${row.meanMs.toFixed(1)} | ${row.p95Ms.toFixed(1)} |`), '',
    recommended
      ? `在本次受控范围内，通过安全红线的方案中，**${recommended.label}**质量分最高；这只是本实验范围内的架构依据。`
      : '**没有方案通过本次安全红线，不推荐直接替换线上架构。**', '',
    '## 三、耗时口径', '',
    '| 项目 | 耗时 |',
    '|---|---:|',
    `| 文档向量一次性生成 | ${documentEmbeddingMs.toFixed(1)} ms |`,
    `| 查询模型预热（不计入稳态） | ${warmupMs.toFixed(1)} ms |`,
    ...summaries.map((row) => `| ${row.label}：平均／P50／P95／最大 | ${row.meanMs.toFixed(1)}／${row.p50Ms.toFixed(1)}／${row.p95Ms.toFixed(1)}／${row.maxMs.toFixed(1)} ms |`), '',
    '耗时包含对应方案的查询向量化和内存排序，不包含 LLM 生成。完整生成链路见 `docs/端到端时延与安全门评测.md`。', '',
    '## 四、逐题排名', '',
    '0 表示前 10 名未命中。', '',
    '| ID | 问题 | 纯向量 | RRF | RRF＋精排 |',
    '|---|---|---:|---:|---:|',
    ...details.map((test) => `| ${test.id} | ${escapeCell(test.question)} | ${test.modes.vector.rank} | ${test.modes.hybrid.rank} | ${test.modes.hybrid_rerank.rank} |`), '',
    '## 五、未闭环事项', '',
    '- 当前受控实验只覆盖权威种子语料；全量社区语料是否值得向量化，需要结合医学审核、增量成本与相同语料复测决定。',
    '- 统一质量分仅用于检索排序比较；风险安全、答案安全和真实用户体验始终单独列示。',
    '- 需引入真实线上匿名日志与医学人员双人复核，才能形成临床或真实用户层面的结论。'
  ];

  const outputPath = resolveTestReportPath(__dirname, '同语料受控评测报告.md');
  fs.writeFileSync(outputPath, `${report.join('\n')}\n`, 'utf8');
  console.log(JSON.stringify({ corpus: docs.length, questions: testSet.length, rounds: ROUNDS, summaries, recommended: recommended?.id || null, report: outputPath }, null, 2));
})().catch((error) => {
  console.error('同语料受控实验失败:', error);
  process.exit(1);
});
