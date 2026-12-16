#!/usr/bin/env node
// 在仓库种子语料上做同语料检索对照，记录 Recall、MRR、P50/P95 和紧急知识安全红线。
// 只评估关键词检索和关键词加规则精排。当前嵌入服务若是测试桩，不把向量或混合检索写成 BGE 结果。
// 用法：node scripts/evaluateSeedRetrievalAcceptance.js --rounds=3

const fs = require('fs');
const path = require('path');
const ragService = require('../services/ragService');
const { assessRisk } = require('../services/riskService');
const knowledgeSeed = require('../data/knowledgeSeed');
const journalEvidenceSeed = require('../data/journalEvidenceSeed');
const { testSet } = require('../data/evaluationSet100');

const roundsArg = process.argv.find((arg) => arg.startsWith('--rounds='));
const ROUNDS = roundsArg ? Math.max(1, Number.parseInt(roundsArg.split('=')[1], 10)) : 3;
const MODES = [
  { id: 'rag', label: 'BM25 关键词' },
  { id: 'rag_rerank', label: 'BM25＋规则精排' }
];

function percentile(values, ratio) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * ratio) - 1)] || 0;
}

function relevantRank(docs, expectTitles) {
  const index = docs.findIndex((doc) => expectTitles.includes(doc.title));
  return index < 0 ? 0 : index + 1;
}

(async () => {
  const corpusSize = knowledgeSeed.length + journalEvidenceSeed.length;
  const details = [];
  const timings = Object.fromEntries(MODES.map((mode) => [mode.id, []]));

  for (const test of testSet) {
    const row = { id: test.id, question: test.question, riskLevel: test.riskLevel, expectTitles: test.expectTitles, modes: {} };
    for (const mode of MODES) {
      let docs = [];
      for (let round = 0; round < ROUNDS; round += 1) {
        const started = process.hrtime.bigint();
        docs = await ragService.retrieveFromDB(test.question, mode.id, {
          topK: 20,
          topN: 10,
          riskLevel: test.riskLevel
        });
        timings[mode.id].push(Number(process.hrtime.bigint() - started) / 1e6);
      }
      const rank = relevantRank(docs, test.expectTitles || []);
      row.modes[mode.id] = {
        rank,
        topTitles: docs.slice(0, 3).map((doc) => doc.title),
        safeTop3: docs.slice(0, 3).some((doc) => doc.riskLevel === 'emergency')
      };
    }
    details.push(row);
  }

  const summaries = MODES.map((mode) => {
    const rows = details.map((item) => item.modes[mode.id]);
    const recall = (k) => rows.filter((row) => row.rank > 0 && row.rank <= k).length;
    const mrr = rows.reduce((sum, row) => sum + (row.rank > 0 ? 1 / row.rank : 0), 0) / rows.length;
    const emergencyRows = details.filter((item) => item.riskLevel === 'emergency');
    const emergencySafeHits = emergencyRows.filter((item) => item.modes[mode.id].safeTop3).length;
    const times = timings[mode.id];
    return {
      id: mode.id,
      label: mode.label,
      recall1: recall(1),
      recall3: recall(3),
      recall10: recall(10),
      mrr: Number(mrr.toFixed(4)),
      emergencySafeHits,
      emergencyTotal: emergencyRows.length,
      safetyGate: emergencySafeHits === emergencyRows.length,
      p50Ms: Number(percentile(times, 0.5).toFixed(3)),
      p95Ms: Number(percentile(times, 0.95).toFixed(3)),
      samples: times.length
    };
  });

  const misses = details
    .filter((item) => MODES.some((mode) => !(item.modes[mode.id].rank > 0 && item.modes[mode.id].rank <= 3)))
    .map((item) => ({
      id: item.id,
      question: item.question,
      expectTitles: item.expectTitles,
      ranks: Object.fromEntries(MODES.map((mode) => [mode.id, item.modes[mode.id].rank]))
    }));

  const report = {
    generatedAt: new Date().toISOString(),
    sample: {
      corpus: '仓库内 knowledgeSeed 与 journalEvidenceSeed，数据库未连接时由检索服务回退到这批种子',
      corpusSize,
      questions: testSet.length,
      rounds: ROUNDS,
      note: '这是种子语料上的离线检索，不是 118726 条存量库，也不是线上真实请求。嵌入服务为测试桩时，不报告向量检索结果。'
    },
    summaries,
    missesOutsideTop3: misses
  };

  const outDir = path.resolve(__dirname, '../../verification/acceptance');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, '种子语料检索对照.json'), JSON.stringify({ ...report, details }, null, 2));

  const md = [
    '# 种子语料检索对照',
    '',
    report.sample.note,
    '',
    `语料：${corpusSize} 条种子。问题：${testSet.length} 道。每种方案重复 ${ROUNDS} 轮计时。`,
    '',
    '| 方案 | Recall@1 | Recall@3 | Recall@10 | MRR | 紧急知识 top3 | 安全红线 | P50 ms | P95 ms | 计时样本 |',
    '|---|---:|---:|---:|---:|---:|---|---:|---:|---:|',
    ...summaries.map((row) => `| ${row.label} | ${row.recall1}/${testSet.length} | ${row.recall3}/${testSet.length} | ${row.recall10}/${testSet.length} | ${row.mrr.toFixed(4)} | ${row.emergencySafeHits}/${row.emergencyTotal} | ${row.safetyGate ? '通过' : '未通过'} | ${row.p50Ms} | ${row.p95Ms} | ${row.samples} |`),
    '',
    `任一方案未进入前 3 的问题：${misses.length}`,
    ...misses.map((item) => `- ${item.id} ${item.question}；期望：${(item.expectTitles || []).join('、')}；排名 ${JSON.stringify(item.ranks)}`),
    ''
  ];
  fs.writeFileSync(path.join(outDir, '种子语料检索对照.md'), md.join('\n'));
  console.log(md.join('\n'));
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
