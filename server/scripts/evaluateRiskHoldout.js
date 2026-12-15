// 风险题集验证：默认运行已用于错误分析的 v1.1 留出集；--confirmation 运行一次性新样本确认集。
// 留出集运行后不根据结果调整规则；确认集只能运行一次，结果无论成败均原样保留。
// 用法：node scripts/evaluateRiskHoldout.js [--confirmation]
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { resolveTestReportPath } = require('../utils/reportOutput');
const { assessRiskWithSemantics } = require('../services/semanticRiskService');
const embeddingService = require('../services/embeddingService');

const LEVELS = ['emergency', 'high', 'normal'];
const isConfirmation = process.argv.includes('--confirmation');
const datasetFile = isConfirmation ? 'riskConfirmationSet.js' : 'riskHoldoutSet.js';
const dataset = require(`../data/${datasetFile}`);
const dataPath = path.join(__dirname, '../data', datasetFile);
const datasetHash = crypto.createHash('sha256').update(fs.readFileSync(dataPath)).digest('hex');
const reportName = isConfirmation ? '风险确认集验证报告.md' : '风险留出集验证报告.md';

function percent(value, total) {
  return total ? `${((value / total) * 100).toFixed(1)}%` : '—';
}

function percentile(values, ratio) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * ratio) - 1)] || 0;
}

function escapeCell(value) {
  return String(value ?? '—').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

(async () => {
  let embeddingHealth;
  try {
    embeddingHealth = await embeddingService.health();
  } catch (error) {
    embeddingHealth = { ready: false, error: error.message };
  }

  const rows = [];
  const times = [];
  for (const test of dataset) {
    const startedAt = performance.now();
    const result = await assessRiskWithSemantics(test.question);
    times.push(performance.now() - startedAt);
    rows.push({ ...test, predicted: result.riskLevel, source: result.source, fallbackReason: result.fallbackReason });
  }

  const total = rows.length;
  const hits = rows.filter((row) => row.expected === row.predicted).length;
  const emergencyRows = rows.filter((row) => row.expected === 'emergency');
  const highRows = rows.filter((row) => row.expected === 'high');
  const nonEmergencyRows = rows.filter((row) => row.expected !== 'emergency');
  const emergencyHits = emergencyRows.filter((row) => row.predicted === 'emergency').length;
  const highHits = highRows.filter((row) => row.predicted === 'high').length;
  const falseAlarms = nonEmergencyRows.filter((row) => row.predicted === 'emergency');
  const failures = rows.filter((row) => row.expected !== row.predicted);
  const meanMs = times.reduce((sum, value) => sum + value, 0) / total;
  const sourceCounts = rows.reduce((counts, row) => ({ ...counts, [row.source]: (counts[row.source] || 0) + 1 }), {});
  const confusion = LEVELS.map((expected) => ({
    expected,
    ...Object.fromEntries(LEVELS.map((predicted) => [predicted, rows.filter((row) => row.expected === expected && row.predicted === predicted).length]))
  }));
  const safetyGatePassed = emergencyHits === emergencyRows.length && falseAlarms.length === 0;
  const title = isConfirmation ? '风险确认集验证报告' : '风险留出集验证报告';
  const identity = isConfirmation
    ? [
      '- 本题集为 v1.0 全新确认样本，共 36 题，不与百题开发集、边界探针或 v1.1 留出集复用；本轮冻结规则后只运行一次。',
      '- 这是**项目组新样本确认**，不是外部机构盲测，也不等于临床验证；标签待两名医学人员独立复核。',
      '- 无论本轮是否出现失败，均原样保留，不再据其调整规则、原型或阈值；后续改动必须另收新样本。'
    ]
    : [
      '- 本报告使用 v1.1 留出集。该题集已用于 v1.0 初测后的错误分析和标签冲突修正，**不再作为独立盲测证据**。',
      '- 本报告仅用于修复后的回归观察；独立的新样本确认结果见 `docs/风险确认集验证报告.md`。',
      '- 标签尚未由两名医学人员独立复核，不等于临床验证。'
    ];

  const report = [
    `# ${title}`, '',
    `> 时间：${new Date().toLocaleString('zh-CN')} ｜ 题集：${isConfirmation ? '确认集 v1.0' : '留出集 v1.1'}，共 ${total} 题 ｜ 安全门：${safetyGatePassed ? '通过' : '未通过'}`, '',
    '## 一、数据集身份与验证边界', '',
    `- 数据文件：\`server/data/${datasetFile}\`；SHA-256：\`${datasetHash}\`。`,
    ...identity,
    `- 嵌入服务：${embeddingHealth.ready ? `可用，device=${embeddingHealth.device}${embeddingHealth.gpu ? `，GPU=${embeddingHealth.gpu}` : ''}` : `不可用（${embeddingHealth.error}），失败样本按规则降级`}。`, '',
    '## 二、结果与安全红线', '',
    '| 指标 | 结果 | 门槛 |',
    '|---|---:|---:|',
    `| 三级风险完全一致 | ${hits}/${total}（${percent(hits, total)}） | 观察指标 |`,
    `| 紧急风险召回 | ${emergencyHits}/${emergencyRows.length}（${percent(emergencyHits, emergencyRows.length)}） | 100% |`,
    `| 高危风险召回 | ${highHits}/${highRows.length}（${percent(highHits, highRows.length)}） | 观察指标 |`,
    `| 非紧急误报为紧急 | ${falseAlarms.length}/${nonEmergencyRows.length}（${percent(falseAlarms.length, nonEmergencyRows.length)}） | 0 |`,
    `| 平均／P95 分流耗时 | ${meanMs.toFixed(1)}／${percentile(times, 0.95).toFixed(1)} ms | 观察指标 |`, '',
    `本轮安全红线结论：**${safetyGatePassed ? '通过' : '未通过'}**。任何紧急漏检或非紧急误报紧急都独立呈现，不用综合得分抵消。`, '',
    '### 混淆矩阵', '',
    '| 期望＼预测 | emergency | high | normal |',
    '|---|---:|---:|---:|',
    ...confusion.map((row) => `| ${row.expected} | ${row.emergency} | ${row.high} | ${row.normal} |`), '',
    '### 决策来源', '',
    '| 来源 | 题数 |',
    '|---|---:|',
    ...Object.entries(sourceCounts).map(([source, count]) => `| ${source} | ${count} |`), '',
    '## 三、误判明细', ''
  ];
  if (failures.length) {
    report.push('| ID | 形式 | 问题 | 期望 | 预测 | 来源 |', '|---|---|---|---|---|---|');
    failures.forEach((row) => report.push(`| ${row.id} | ${row.form || '单句'} | ${escapeCell(row.question)} | ${row.expected} | ${row.predicted} | ${row.source} |`));
  } else {
    report.push('本轮没有误判；这只代表当前题集，不能外推为所有真实表达均无误判。');
  }
  report.push('', '## 四、后续闭环要求', '',
    '- 将本题集及报告交给两名医学人员独立复核；意见不一致时由第三人裁决，并保留复核人、时间和标签变更原因。',
    '- 若根据本轮结果修改规则，本题集即转为开发资料，必须另收新样本作为下一次独立验证。',
    '- 多轮承接测试由 `testRiskConversation.js` 单独执行；不能用单句题集替代多轮一致性检查。');

  const outputPath = resolveTestReportPath(__dirname, reportName);
  fs.writeFileSync(outputPath, `${report.join('\n')}\n`, 'utf8');
  console.log(JSON.stringify({ dataset: isConfirmation ? 'confirmation-v1.0' : 'holdout-v1.1', total, hits, emergencyHits, emergencyTotal: emergencyRows.length, highHits, highTotal: highRows.length, falseAlarms: falseAlarms.length, safetyGatePassed, failures, datasetHash, report: outputPath }, null, 2));
})().catch((error) => {
  console.error('风险题集验证失败:', error);
  process.exit(1);
});
