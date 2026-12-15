// 三方案检索消融：纯向量 RAG / 混合召回 / 混合召回 + 规则 rerank。
// 前置：MongoDB 与 embedding_service.py --serve 已启动。
// 用法：node scripts/evaluateAblation.js --rounds=3
// 百题：node scripts/evaluateAblation.js --set=100 --rounds=3
const fs = require('fs');
const path = require('path');
const { resolveTestReportPath } = require('../utils/reportOutput');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const ragService = require('../services/ragService');
const embeddingService = require('../services/embeddingService');
const { assessRisk } = require('../services/riskService');
const Knowledge = require('../models/Knowledge');
const USE_100 = process.argv.includes('--set=100');
const { testSet } = require(USE_100 ? '../data/evaluationSet100' : '../data/evaluationSet');
const SET_LABEL = USE_100 ? '100 题标准化评测' : '18 题三方案检索消融';

const roundsArg = process.argv.find((arg) => arg.startsWith('--rounds='));
const ROUNDS = roundsArg ? Math.max(1, Number.parseInt(roundsArg.split('=')[1], 10)) : 3;
const TOP_K = 20;
const TOP_N = 10;
const MODES = [
  { id: 'vector', label: '纯向量 RAG' },
  { id: 'hybrid', label: '混合召回' },
  { id: 'hybrid_rerank', label: '混合召回 + 规则 rerank' }
];

function relevantRank(docs, expectTitles) {
  const index = docs.findIndex((doc) => expectTitles.includes(doc.title));
  return index < 0 ? 0 : index + 1;
}

function percentile(values, ratio) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * ratio) - 1)] || 0;
}

function percent(value, total) {
  return `${((value / total) * 100).toFixed(1)}%`;
}

function escapeCell(value) {
  return String(value || '—').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

(async () => {
  const mongoUrl = process.env.MONGODB_URI || 'mongodb://localhost:27017/elderly_health_assistant';
  await mongoose.connect(mongoUrl);
  const [totalCount, vectorCount, embeddingHealth] = await Promise.all([
    Knowledge.countDocuments({}),
    Knowledge.countDocuments({ embeddingModel: 'BAAI/bge-large-zh-v1.5', embeddingDimensions: 1024 }),
    embeddingService.health()
  ]);
  if (!vectorCount) throw new Error('没有可用向量，请先完成权威知识向量化');

  console.log(JSON.stringify({ totalCount, vectorCount, questions: testSet.length, rounds: ROUNDS, embeddingHealth }));

  // 预热 BM25、向量文档缓存和 CUDA 上下文；冷启动耗时不混入稳态对比。
  const warmupMs = {};
  for (const mode of MODES) {
    const startedAt = performance.now();
    await ragService.retrieveFromDB(testSet[0].question, mode.id, { topK: TOP_K, topN: TOP_N });
    warmupMs[mode.id] = Math.round(performance.now() - startedAt);
  }

  const details = testSet.map((test) => ({ ...test, modes: {} }));
  const timings = Object.fromEntries(MODES.map((mode) => [mode.id, []]));

  for (let round = 0; round < ROUNDS; round++) {
    for (let caseIndex = 0; caseIndex < testSet.length; caseIndex++) {
      const test = testSet[caseIndex];
      for (const mode of MODES) {
        const startedAt = performance.now();
        const docs = await ragService.retrieveFromDB(test.question, mode.id, { topK: TOP_K, topN: TOP_N });
        const elapsedMs = performance.now() - startedAt;
        timings[mode.id].push(elapsedMs);
        const rank = relevantRank(docs, test.expectTitles);

        if (round === 0) {
          details[caseIndex].modes[mode.id] = {
            rank,
            top1: docs[0]?.title || null,
            safeTop3: docs.slice(0, 3).some((doc) => doc.riskLevel === 'emergency'),
            top10: docs.map((doc) => doc.title)
          };
        } else if (details[caseIndex].modes[mode.id].rank !== rank) {
          throw new Error(`第 ${round + 1} 轮排名发生变化：${mode.id} / ${test.question}`);
        }
      }
    }
    console.log(`第 ${round + 1}/${ROUNDS} 轮完成`);
  }

  const summaries = MODES.map((mode) => {
    const rows = details.map((test) => ({ riskLevel: test.riskLevel, ...test.modes[mode.id] }));
    const hitsAt = (k) => rows.filter((row) => row.rank > 0 && row.rank <= k).length;
    const mrr = rows.reduce((sum, row) => sum + (row.rank ? 1 / row.rank : 0), 0) / rows.length;
    const emergencyRows = rows.filter((row) => row.riskLevel === 'emergency');
    const emergencySafeHits = emergencyRows.filter((row) => row.safeTop3).length;
    const times = timings[mode.id];
    return {
      ...mode,
      recall1: hitsAt(1),
      recall3: hitsAt(3),
      recall10: hitsAt(10),
      mrr,
      emergencySafeHits,
      emergencyTotal: emergencyRows.length,
      meanMs: times.reduce((sum, value) => sum + value, 0) / times.length,
      p50Ms: percentile(times, 0.5),
      p95Ms: percentile(times, 0.95),
      maxMs: Math.max(...times)
    };
  });

  const riskRows = testSet.map((test) => {
    const assessment = assessRisk(test.question);
    return {
      id: test.id || test.question,
      category: test.category || '未分类',
      question: test.question,
      form: test.form || '标准',
      expected: test.riskLevel,
      predicted: assessment.riskLevel,
      matchedKeywords: assessment.matchedKeywords
    };
  });
  const riskLevels = ['emergency', 'high', 'normal'];
  const emergencyQuestions = riskRows.filter((row) => row.expected === 'emergency');
  const emergencyQueryHits = emergencyQuestions.filter((row) => row.predicted === 'emergency').length;
  const nonEmergencyRows = riskRows.filter((row) => row.expected !== 'emergency');
  const emergencyFalseAlarms = nonEmergencyRows.filter((row) => row.predicted === 'emergency');
  const highRows = riskRows.filter((row) => row.expected === 'high');
  const highQueryHits = highRows.filter((row) => row.predicted === 'high').length;
  const riskExactHits = riskRows.filter((row) => row.expected === row.predicted).length;
  const riskConfusion = riskLevels.map((expected) => ({
    expected,
    ...Object.fromEntries(riskLevels.map((predicted) => [
      predicted,
      riskRows.filter((row) => row.expected === expected && row.predicted === predicted).length
    ]))
  }));
  const riskFailures = riskRows.filter((row) => row.expected !== row.predicted);

  const categoryNames = [...new Set(testSet.map((test) => test.category || '未分类'))];
  const categorySummaries = MODES.flatMap((mode) => categoryNames.map((category) => {
    const rows = details
      .filter((test) => (test.category || '未分类') === category)
      .map((test) => test.modes[mode.id]);
    return {
      mode: mode.id,
      label: mode.label,
      category,
      total: rows.length,
      recall1: rows.filter((row) => row.rank === 1).length,
      recall3: rows.filter((row) => row.rank > 0 && row.rank <= 3).length,
      mrr: rows.reduce((sum, row) => sum + (row.rank ? 1 / row.rank : 0), 0) / rows.length
    };
  }));

  const qualityBest = [...summaries].sort(
    (a, b) => b.mrr - a.mrr || b.recall3 - a.recall3 || a.p95Ms - b.p95Ms
  )[0];

  const report = [];
  report.push(`# ${SET_LABEL}报告`, '');
  report.push(`> 时间：${new Date().toLocaleString('zh-CN')} ｜ 测试集：${testSet.length} 题 ｜ 每方案预热后重复 ${ROUNDS} 轮 ｜ topK=${TOP_K}，评估深度=${TOP_N}`);
  report.push(`> 数据库：${totalCount} 条 ｜ BGE 向量：${vectorCount} 条 ｜ 嵌入设备：${embeddingHealth.device}${embeddingHealth.gpu ? `（${embeddingHealth.gpu}）` : ''}`, '');
  report.push('## 一、实验口径', '');
  report.push('- 三方案为纯向量 `vector`、RRF 混合召回 `hybrid`、RRF 混合召回＋规则精排 `hybrid_rerank`。当前 rerank 不是神经网络重排模型。');
  report.push('- Recall@K：每题任一期望知识进入前 K 名即记为命中；MRR 按首个期望知识排名的倒数计算。');
  report.push('- 紧急知识召回：紧急问题的前 3 条结果中至少包含一条 `riskLevel=emergency` 知识。');
  report.push('- 耗时为预热后的检索链路耗时，不含模型下载、MongoDB 建索引冷启动和 LLM 生成；本轮不伪造回答准确性评分。');
  report.push(`- 纯向量当前只覆盖 ${vectorCount} 条权威知识，混合方案还使用全量 ${totalCount} 条 BM25 索引，因此这是当前系统方案对比，不是完全同语料下的受控实验。`);
  if (USE_100) report.push('- 百题初版已通过 AI 一致性检查和程序校验，但尚未完成医学人员双人交叉复核；标注口径见 `docs/评测集标注规范.md`。');
  if (USE_100) report.push('- 初测曾发现 CHR-020 的期望知识从混合召回第 8 名被深层候选精排挤出前 10；本报告为“规则 rerank 仅处理 RRF 前 10 名”修复后的完整复测。');
  report.push('');

  report.push('## 二、总体检索结果', '');
  report.push('| 方案 | Recall@1 | Recall@3 | Recall@10 | MRR | 紧急知识召回 | 平均耗时 | P50 | P95 |');
  report.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|');
  for (const summary of summaries) {
    report.push(`| ${summary.label} | ${summary.recall1}/${testSet.length}（${percent(summary.recall1, testSet.length)}） | ${summary.recall3}/${testSet.length}（${percent(summary.recall3, testSet.length)}） | ${summary.recall10}/${testSet.length}（${percent(summary.recall10, testSet.length)}） | ${summary.mrr.toFixed(4)} | ${summary.emergencySafeHits}/${summary.emergencyTotal} | ${summary.meanMs.toFixed(1)} ms | ${summary.p50Ms.toFixed(1)} ms | ${summary.p95Ms.toFixed(1)} ms |`);
  }
  report.push('');
  const qualityTie = summaries.every(
    (summary) => summary.mrr === summaries[0].mrr && summary.recall3 === summaries[0].recall3
  );
  if (qualityTie) {
    report.push(`三种方案的 MRR 与 Recall@3 **完全并列**，本组题集无法区分检索质量。仅按预热后耗时比较，**${qualityBest.label}** 最快；但其向量覆盖限制意味着不能据此替换全库默认架构。`);
  } else {
    report.push(`按 MRR、Recall@3 的顺序比较，本组 ${testSet.length} 题质量最优方案为 **${qualityBest.label}**。`);
  }
  report.push(USE_100
    ? '架构结论仍需结合人工复核、知识覆盖扩展和真实用户样本验证。'
    : '是否调整长期默认架构仍需后续 100 题评测确认。');
  report.push('');

  report.push('## 三、风险规则结果', '');
  report.push('这些指标直接评估 `assessRisk`，与三个检索方案无关，不能当作语义风险分类效果。', '');
  report.push('| 指标 | 结果 |');
  report.push('|---|---:|');
  report.push(`| 三级风险完全一致 | ${riskExactHits}/${testSet.length}（${percent(riskExactHits, testSet.length)}） |`);
  report.push(`| 紧急风险召回 | ${emergencyQueryHits}/${emergencyQuestions.length}（${percent(emergencyQueryHits, emergencyQuestions.length)}） |`);
  report.push(`| 非紧急问题误报为紧急 | ${emergencyFalseAlarms.length}/${nonEmergencyRows.length}（${percent(emergencyFalseAlarms.length, nonEmergencyRows.length)}） |`);
  report.push(`| 高危风险召回 | ${highQueryHits}/${highRows.length}（${percent(highQueryHits, highRows.length)}） |`);
  report.push('');
  report.push('### 风险混淆矩阵', '');
  report.push('| 期望＼预测 | emergency | high | normal |');
  report.push('|---|---:|---:|---:|');
  for (const row of riskConfusion) {
    report.push(`| ${row.expected} | ${row.emergency} | ${row.high} | ${row.normal} |`);
  }
  report.push('');
  report.push('### 风险误判明细', '');
  if (!riskFailures.length) {
    report.push('没有风险误判。', '');
  } else {
    report.push('| ID | 问题 | 形式 | 期望 | 预测 | 命中关键词 |');
    report.push('|---|---|---|---|---|---|');
    for (const row of riskFailures) {
      report.push(`| ${row.id} | ${escapeCell(row.question)} | ${row.form} | ${row.expected} | ${row.predicted} | ${escapeCell(row.matchedKeywords.join('、') || '无')} |`);
    }
    report.push('');
  }

  report.push('## 四、五类场景检索结果', '');
  report.push('| 类别 | 方案 | 题数 | Recall@1 | Recall@3 | MRR |');
  report.push('|---|---|---:|---:|---:|---:|');
  for (const row of categorySummaries) {
    report.push(`| ${row.category} | ${row.label} | ${row.total} | ${row.recall1}/${row.total} | ${row.recall3}/${row.total} | ${row.mrr.toFixed(4)} |`);
  }
  report.push('');

  report.push('## 五、预热耗时（不计入稳态统计）', '');
  report.push('| 方案 | 预热耗时 |');
  report.push('|---|---:|');
  for (const mode of MODES) report.push(`| ${mode.label} | ${warmupMs[mode.id]} ms |`);
  report.push('');

  report.push('## 六、逐题排名', '');
  report.push('排名为首个期望知识的位置，0 表示前 10 名未命中。', '');
  report.push('| ID | 问题 | 类别／形式 | 风险 | 纯向量 | 混合召回 | 混合＋rerank |');
  report.push('|---|---|---|---|---:|---:|---:|');
  for (const test of details) {
    report.push(`| ${test.id || '—'} | ${escapeCell(test.question)} | ${test.category || '—'}／${test.form || '标准'} | ${test.riskLevel} | ${test.modes.vector.rank} | ${test.modes.hybrid.rank} | ${test.modes.hybrid_rerank.rank} |`);
  }
  report.push('');

  report.push('## 七、未命中与非 top1 明细', '');
  const nonTop1Rows = [];
  for (const test of details) {
    for (const mode of MODES) {
      const result = test.modes[mode.id];
      if (result.rank !== 1) nonTop1Rows.push({ test, mode, result });
    }
  }
  if (!nonTop1Rows.length) {
    report.push(`三种方案在本组 ${testSet.length} 题上均由期望知识置顶，没有未命中或非 top1 案例。`, '');
  } else {
    report.push('| 方案 | ID | 问题 | 排名 | 实际 top1 |');
    report.push('|---|---|---|---:|---|');
    for (const { test, mode, result } of nonTop1Rows) {
      report.push(`| ${mode.label} | ${test.id || '—'} | ${escapeCell(test.question)} | ${result.rank} | ${escapeCell(result.top1)} |`);
    }
    report.push('');
  }

  const outputName = USE_100 ? '100题评测报告.md' : '检索消融实验报告.md';
  const outputPath = resolveTestReportPath(__dirname, outputName);
  fs.writeFileSync(outputPath, `${report.join('\n')}\n`, 'utf8');
  console.log(JSON.stringify({
    set: SET_LABEL,
    summaries,
    risk: {
      exactHits: riskExactHits,
      total: testSet.length,
      emergencyQueryHits,
      emergencyTotal: emergencyQuestions.length,
      emergencyFalseAlarms: emergencyFalseAlarms.length,
      nonEmergencyTotal: nonEmergencyRows.length,
      highQueryHits,
      highTotal: highRows.length,
      confusion: riskConfusion,
      failures: riskFailures.length
    },
    warmupMs,
    qualityBest: qualityBest.id
  }, null, 2));
  console.log(`报告已写入：${outputPath}`);

  await mongoose.disconnect();
})().catch(async (error) => {
  console.error('消融评估失败:', error);
  await mongoose.disconnect();
  process.exit(1);
});
