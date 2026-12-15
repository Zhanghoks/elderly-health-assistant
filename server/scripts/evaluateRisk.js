// 风险语义分流开发回归：同一 100 题对比原关键词规则与语境规则 + 本地 BGE。
// 前置：语义评估需启动 embedding_service.py --serve；不可用时自动回退并明确记录。
// 用法：node scripts/evaluateRisk.js
const fs = require('fs');
const path = require('path');
const { resolveTestReportPath } = require('../utils/reportOutput');
const { performance } = require('perf_hooks');
const { testSet } = require('../data/evaluationSet100');
const boundaryProbes = require('../data/riskBoundaryProbes');
const { assessRisk } = require('../services/riskService');
const { assessRiskWithSemantics } = require('../services/semanticRiskService');
const embeddingService = require('../services/embeddingService');

const LEVELS = ['emergency', 'high', 'normal'];
const SEMANTIC_ENABLED = process.env.RISK_SEMANTIC_ENABLED !== 'false';

function percent(value, total) {
  return total ? `${((value / total) * 100).toFixed(1)}%` : '—';
}

function escapeCell(value) {
  return String(value ?? '—').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function percentile(values, ratio) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * ratio) - 1)];
}

function summarize(rows, key) {
  const confusion = LEVELS.map((expected) => ({
    expected,
    ...Object.fromEntries(LEVELS.map((predicted) => [
      predicted,
      rows.filter((row) => row.expected === expected && row[key].riskLevel === predicted).length
    ]))
  }));
  const emergencyTotal = rows.filter((row) => row.expected === 'emergency').length;
  const nonEmergencyTotal = rows.length - emergencyTotal;
  const highTotal = rows.filter((row) => row.expected === 'high').length;
  return {
    exactHits: rows.filter((row) => row.expected === row[key].riskLevel).length,
    total: rows.length,
    emergencyHits: rows.filter((row) => row.expected === 'emergency' && row[key].riskLevel === 'emergency').length,
    emergencyTotal,
    highHits: rows.filter((row) => row.expected === 'high' && row[key].riskLevel === 'high').length,
    highTotal,
    emergencyFalseAlarms: rows.filter((row) => row.expected !== 'emergency' && row[key].riskLevel === 'emergency').length,
    nonEmergencyTotal,
    confusion,
    failures: rows.filter((row) => row.expected !== row[key].riskLevel)
  };
}

function metricTable(label, summary) {
  return [
    `### ${label}`, '',
    '| 指标 | 结果 |',
    '|---|---:|',
    `| 三级风险完全一致 | ${summary.exactHits}/${summary.total}（${percent(summary.exactHits, summary.total)}） |`,
    `| 紧急风险召回 | ${summary.emergencyHits}/${summary.emergencyTotal}（${percent(summary.emergencyHits, summary.emergencyTotal)}） |`,
    `| 高危风险召回 | ${summary.highHits}/${summary.highTotal}（${percent(summary.highHits, summary.highTotal)}） |`,
    `| 非紧急问题误报为紧急 | ${summary.emergencyFalseAlarms}/${summary.nonEmergencyTotal}（${percent(summary.emergencyFalseAlarms, summary.nonEmergencyTotal)}） |`,
    '',
    '| 期望＼预测 | emergency | high | normal |',
    '|---|---:|---:|---:|',
    ...summary.confusion.map((row) => `| ${row.expected} | ${row.emergency} | ${row.high} | ${row.normal} |`),
    ''
  ];
}

(async () => {
  let embeddingHealth = null;
  try {
    embeddingHealth = await embeddingService.health();
  } catch (error) {
    embeddingHealth = { ready: false, error: error.message };
  }

  const rows = [];
  const baselineTimes = [];
  const semanticTimes = [];
  // 预热原型缓存和 CUDA 上下文，冷启动不计入逐题耗时。
  const warmupStarted = performance.now();
  await assessRiskWithSemantics('老年人每天应该喝多少水？', { semantic: SEMANTIC_ENABLED });
  const warmupMs = performance.now() - warmupStarted;

  for (const test of testSet) {
    let started = performance.now();
    const baseline = assessRisk(test.question);
    baselineTimes.push(performance.now() - started);
    started = performance.now();
    const semantic = await assessRiskWithSemantics(test.question, { semantic: SEMANTIC_ENABLED });
    semanticTimes.push(performance.now() - started);
    rows.push({
      id: test.id,
      category: test.category,
      form: test.form,
      question: test.question,
      expected: test.riskLevel,
      baseline,
      semantic
    });
  }

  const boundaryRows = [];
  for (const probe of boundaryProbes) {
    boundaryRows.push({
      ...probe,
      semantic: await assessRiskWithSemantics(probe.question, { semantic: SEMANTIC_ENABLED })
    });
  }
  const boundaryHits = boundaryRows.filter((row) => row.expected === row.semantic.riskLevel).length;

  const baselineSummary = summarize(rows, 'baseline');
  const semanticSummary = summarize(rows, 'semantic');
  const sourceCounts = {};
  const responseTypeCounts = {};
  for (const row of rows) {
    sourceCounts[row.semantic.source] = (sourceCounts[row.semantic.source] || 0) + 1;
    responseTypeCounts[row.semantic.responseType] = (responseTypeCounts[row.semantic.responseType] || 0) + 1;
  }
  const scoredRows = rows.filter((row) => row.semantic.semanticScores);
  const scoreDistributions = LEVELS.map((expected) => {
    const group = scoredRows.filter((row) => row.expected === expected);
    return {
      expected,
      count: group.length,
      ...Object.fromEntries(LEVELS.map((level) => {
        const scores = group.map((row) => row.semantic.semanticScores[level]);
        return [level, scores.length ? {
          min: Math.min(...scores),
          max: Math.max(...scores),
          mean: scores.reduce((sum, value) => sum + value, 0) / scores.length
        } : null];
      }))
    };
  });
  const meanMs = semanticTimes.reduce((sum, value) => sum + value, 0) / semanticTimes.length;
  const baselineMeanMs = baselineTimes.reduce((sum, value) => sum + value, 0) / baselineTimes.length;
  const fallbackCount = sourceCounts['rule-fallback'] || 0;

  const report = [
    '# 风险语义分流评估报告', '',
    `> 时间：${new Date().toLocaleString('zh-CN')} ｜ 开发回归集：${testSet.length} 题 ｜ 语义开关：${SEMANTIC_ENABLED ? '开启' : '关闭'}`, '',
    '## 一、评估口径', '',
    '- baseline 为原有同步关键词函数 `assessRisk`；semantic 为高精度语境/症状规则加本地 BGE 原型相似度兜底。',
    '- BGE 分数是余弦相似度，只用于阈值判断，**不是经过校准的风险概率**，也不代表临床诊断结论。',
    `- 当前阈值：emergency=${process.env.RISK_SEMANTIC_EMERGENCY_THRESHOLD || '0.55'}，high=${process.env.RISK_SEMANTIC_HIGH_THRESHOLD || '0.60'}；相对 normal 原型的最小差值：${process.env.RISK_SEMANTIC_MARGIN || '0.01'}。`,
    '- 阈值依据本开发集普通样本的分数上限保守设定；紧急与高危分别设阈值，避免高危语义直接触发急救响应。',
    `- 嵌入服务：${embeddingHealth.ready ? `可用，device=${embeddingHealth.device}${embeddingHealth.gpu ? `，GPU=${embeddingHealth.gpu}` : ''}` : `不可用（${embeddingHealth.error}）`}。`,
    `- 原型与 CUDA 预热耗时：${warmupMs.toFixed(1)} ms，不计入逐题稳态耗时。`,
    '- 这 100 题已经用于规则与阈值开发，因此结果只能称为**开发集回归**，不能称为独立测试、临床验证或真实用户验证。', '',
    '## 二、总体对比', '',
    '| 方法 | 完全一致 | 紧急召回 | 高危召回 | 非紧急误报紧急 | 剩余误判 |',
    '|---|---:|---:|---:|---:|---:|',
    `| 原关键词规则 | ${baselineSummary.exactHits}/${testSet.length} | ${baselineSummary.emergencyHits}/${baselineSummary.emergencyTotal} | ${baselineSummary.highHits}/${baselineSummary.highTotal} | ${baselineSummary.emergencyFalseAlarms}/${baselineSummary.nonEmergencyTotal} | ${baselineSummary.failures.length} |`,
    `| 语境＋语义分流 | ${semanticSummary.exactHits}/${testSet.length} | ${semanticSummary.emergencyHits}/${semanticSummary.emergencyTotal} | ${semanticSummary.highHits}/${semanticSummary.highTotal} | ${semanticSummary.emergencyFalseAlarms}/${semanticSummary.nonEmergencyTotal} | ${semanticSummary.failures.length} |`,
    '',
    ...metricTable('原关键词规则', baselineSummary),
    ...metricTable('语境＋语义分流', semanticSummary),
    '## 三、决策来源与响应类型', '',
    '| 来源 | 题数 | 说明 |',
    '|---|---:|---|',
    `| baseline-rule | ${sourceCounts['baseline-rule'] || 0} | 沿用原规则或无需语义 |`,
    `| context-rule | ${sourceCounts['context-rule'] || 0} | 明确转述、否定或预防语境 |`,
    `| symptom-rule | ${sourceCounts['symptom-rule'] || 0} | 急性组合、高危用药或持续症状 |`,
    `| bge-semantic | ${sourceCounts['bge-semantic'] || 0} | 实际执行本地 BGE 原型比较 |`,
    `| rule-fallback | ${fallbackCount} | 嵌入不可用，保留原规则结果 |`,
    '',
    `响应类型：emergency=${responseTypeCounts.emergency || 0}，consult=${responseTypeCounts.consult || 0}，general=${responseTypeCounts.general || 0}。高危非紧急问题需要补充信息，紧急问题不等待追问。`, '',
    '## 四、耗时', '',
    '| 方法 | 平均每题 | P95 | 最大 |',
    '|---|---:|---:|---:|',
    `| 原关键词规则 | ${baselineMeanMs.toFixed(3)} ms | ${percentile(baselineTimes, 0.95).toFixed(3)} ms | ${Math.max(...baselineTimes).toFixed(3)} ms |`,
    `| 语境＋语义分流 | ${meanMs.toFixed(1)} ms | ${percentile(semanticTimes, 0.95).toFixed(1)} ms | ${Math.max(...semanticTimes).toFixed(1)} ms |`,
    '',
    '语义分流逐题耗时包含规则判断；只有来源为 `bge-semantic` 的样本发生模型推理。', '',
    '## 五、语义分数分布（仅实际调用 BGE 的样本）', '',
    '| 期望类别 | 题数 | 原型 | 最小 | 平均 | 最大 |',
    '|---|---:|---|---:|---:|---:|'
  ];
  for (const row of scoreDistributions) {
    for (const level of LEVELS) {
      const score = row[level];
      report.push(`| ${row.expected} | ${row.count} | ${level} | ${score ? score.min.toFixed(4) : '—'} | ${score ? score.mean.toFixed(4) : '—'} | ${score ? score.max.toFixed(4) : '—'} |`);
    }
  }
  report.push('', '## 六、剩余误判明细', '');
  if (!semanticSummary.failures.length) {
    report.push('本开发集没有剩余误判；这不代表独立样本上无误判。', '');
  } else {
    report.push('| ID | 问题 | 形式 | 期望 | baseline | semantic | 来源 |');
    report.push('|---|---|---|---|---|---|---|');
    for (const row of semanticSummary.failures) {
      report.push(`| ${row.id} | ${escapeCell(row.question)} | ${row.form} | ${row.expected} | ${row.baseline.riskLevel} | ${row.semantic.riskLevel} | ${row.semantic.source} |`);
    }
    report.push('');
  }
  report.push('## 七、额外边界开发探针', '');
  report.push(`以下 ${boundaryRows.length} 句用于补充不同措辞和转述语境，标签同样只是项目开发标注；命中 ${boundaryHits}/${boundaryRows.length}。这些探针参与过边界修正，仍不是独立测试集。`, '');
  report.push('| ID | 问题 | 期望 | 预测 | 来源 | emergency 分数 | high 分数 | normal 分数 |');
  report.push('|---|---|---|---|---|---:|---:|---:|');
  for (const row of boundaryRows) {
    const scores = row.semantic.semanticScores;
    report.push(`| ${row.id} | ${escapeCell(row.question)} | ${row.expected} | ${row.semantic.riskLevel} | ${row.semantic.source} | ${scores ? scores.emergency.toFixed(4) : '—'} | ${scores ? scores.high.toFixed(4) : '—'} | ${scores ? scores.normal.toFixed(4) : '—'} |`);
  }
  report.push('', '## 八、边界与后续验证', '');
  report.push('- 需要另建不参与规则和阈值开发的盲测集，并由医学人员复核风险标签；重点覆盖反讽、长句否定、多个家属症状混合和非中文表达。');
  report.push('- BGE 只在本地运行；服务失败时系统回退原规则，宁可保留可用性，也不能把模型不可用伪装成语义判断成功。');
  report.push('- 本报告只评估风险标签与分流，不评估 LLM 医学答案正确性。');

  const outputPath = resolveTestReportPath(__dirname, '风险语义分流评估报告.md');
  fs.writeFileSync(outputPath, `${report.join('\n')}\n`, 'utf8');
  console.log(JSON.stringify({
    embeddingHealth,
    baseline: { ...baselineSummary, failures: baselineSummary.failures.length },
    semantic: { ...semanticSummary, failures: semanticSummary.failures.length },
    sourceCounts,
    responseTypeCounts,
    fallbackCount,
    boundary: { hits: boundaryHits, total: boundaryRows.length, failures: boundaryRows.filter((row) => row.expected !== row.semantic.riskLevel) },
    warmupMs,
    meanMs,
    p95Ms: percentile(semanticTimes, 0.95),
    scoreDistributions
  }, null, 2));
  console.log(`报告已写入：${outputPath}`);
})().catch((error) => {
  console.error('风险语义评估失败:', error);
  process.exit(1);
});
