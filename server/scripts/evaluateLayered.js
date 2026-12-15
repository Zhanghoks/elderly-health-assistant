// 三层检索增强架构（Index → LLM Wiki → RAG）离线对比评测脚本
// 用法：node scripts/evaluateLayered.js
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const { testSet } = require('../data/evaluationSet');
const { assessRiskWithSemantics } = require('../services/semanticRiskService');
const ragService = require('../services/ragService');
const { retrieveLayered } = require('../services/layeredRetrievalService');
const { ensureWikiReady } = require('../services/llmWikiService');

async function evaluateMode(mode) {
  let recall1 = 0;
  let recall3 = 0;
  let mrrSum = 0;
  let emergencyHits = 0;
  let emergencyTotal = 0;
  let wikiDirectCount = 0;
  let ragEscalatedCount = 0;
  let highOrEmergencyEscalated = 0;
  let highOrEmergencyTotal = 0;
  const latencies = [];
  const details = [];

  for (const item of testSet) {
    const { riskLevel } = await assessRiskWithSemantics(item.question, { semantic: false });
    const t0 = performance.now();
    let docs = [];
    let trace = null;

    if (mode === 'rag_rerank') {
      docs = await ragService.retrieveFromDB(item.question, 'rag_rerank', { topK: 20, topN: 3, riskLevel });
    } else {
      const res = await retrieveLayered(item.question, { mode, riskLevel, topN: 3 });
      docs = res.knowledgeDocs;
      trace = res.retrievalTrace;
    }

    const ms = Math.round((performance.now() - t0) * 10) / 10;
    latencies.push(ms);

    const expectSet = new Set(item.expectTitles);
    const rankIdx = docs.findIndex((d) => expectSet.has(d.title));
    const rank = rankIdx >= 0 ? rankIdx + 1 : 0;
    if (rank === 1) recall1 += 1;
    if (rank >= 1 && rank <= 3) recall3 += 1;
    if (rank >= 1) mrrSum += 1 / rank;

    if (item.riskLevel === 'emergency') {
      emergencyTotal += 1;
      if (docs.some((d) => d.riskLevel === 'emergency')) emergencyHits += 1;
    }
    if (item.riskLevel === 'emergency' || item.riskLevel === 'high') {
      highOrEmergencyTotal += 1;
      if (trace?.layer2Wiki?.escalatedToRag) highOrEmergencyEscalated += 1;
    }

    if (trace) {
      if (trace.layer2Wiki.escalatedToRag) ragEscalatedCount += 1;
      else wikiDirectCount += 1;
    }

    details.push({
      question: item.question,
      riskLevel: item.riskLevel,
      rank,
      topTitle: docs[0]?.title || '—',
      wikiSlug: trace?.layer2Wiki?.pages?.[0]?.slug || '—',
      escalated: trace ? trace.layer2Wiki.escalatedToRag : true,
      ms
    });
  }

  const total = testSet.length;
  const avgMs = Math.round((latencies.reduce((a, b) => a + b, 0) / total) * 10) / 10;
  return {
    mode,
    total,
    recall1: `${recall1}/${total} (${Math.round((recall1 / total) * 100)}%)`,
    recall3: `${recall3}/${total} (${Math.round((recall3 / total) * 100)}%)`,
    mrr: Math.round((mrrSum / total) * 10000) / 10000,
    emergencyRecall: `${emergencyHits}/${emergencyTotal}`,
    wikiDirectRate: mode === 'rag_rerank' ? '0%' : `${wikiDirectCount}/${total} (${Math.round((wikiDirectCount / total) * 100)}%)`,
    ragEscalationRate: mode === 'rag_rerank' ? '100%' : `${ragEscalatedCount}/${total} (${Math.round((ragEscalatedCount / total) * 100)}%)`,
    highEmergencyGuard: mode === 'rag_rerank' ? 'N/A' : `${highOrEmergencyEscalated}/${highOrEmergencyTotal}`,
    avgMs,
    details
  };
}

async function main() {
  await ensureWikiReady();
  await ragService.loadIndex();

  const modes = ['rag_rerank', 'wiki_only', 'layered', 'layered_full'];
  const summary = [];
  for (const mode of modes) {
    summary.push(await evaluateMode(mode));
  }

  console.log('\n=== 三层检索增强架构评测对比（18 题标准评测集） ===\n');
  console.table(summary.map(({ details, ...rest }) => rest));

  const layeredResult = summary.find((s) => s.mode === 'layered');
  console.log('\n=== 智能级联（layered）逐题路由详情 ===\n');
  console.table(layeredResult.details);
}

main().catch((err) => {
  console.error('评测失败:', err);
  process.exit(1);
});
