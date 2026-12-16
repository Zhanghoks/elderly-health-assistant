#!/usr/bin/env node
// 汇总匿名问答日志：样本量、结果、风险等级分布、生成来源分布，以及总耗时和各阶段耗时的 P50/P95。
// 用法：node scripts/summarizeAnonymousQaLog.js [日志文件] [--json]

const fs = require('fs');
const { logPath, TIMING_KEYS } = require('../services/anonymousQaLogService');

function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index];
}

function countBy(records, key) {
  const counts = {};
  for (const record of records) counts[record[key]] = (counts[record[key]] || 0) + 1;
  return counts;
}

function summarize(records) {
  const timing = {};
  for (const key of TIMING_KEYS) {
    const values = records.map((r) => r.timing?.[key]).filter((v) => Number.isFinite(v));
    timing[key] = { samples: values.length, p50: percentile(values, 50), p95: percentile(values, 95) };
  }
  const over5s = records.filter((r) => Number.isFinite(r.timing?.serverTotalMs) && r.timing.serverTotalMs > 5000).length;
  return {
    samples: records.length,
    firstTimestamp: records[0]?.timestamp || null,
    lastTimestamp: records[records.length - 1]?.timestamp || null,
    outcome: countBy(records, 'outcome'),
    riskLevel: countBy(records, 'riskLevel'),
    generationProvider: countBy(records, 'generationProvider'),
    over5s,
    timing
  };
}

function readRecords(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line, i) => {
    try {
      return JSON.parse(line);
    } catch {
      throw new Error(`第 ${i + 1} 行不是合法 JSON`);
    }
  });
}

function main(argv) {
  const file = argv.find((arg) => !arg.startsWith('--')) || logPath();
  const records = readRecords(file);
  const summary = summarize(records);
  if (argv.includes('--json')) {
    console.log(JSON.stringify(summary, null, 2));
    return 0;
  }
  console.log(`匿名问答日志：${file}`);
  console.log(`样本数 ${summary.samples}，服务端总耗时超过 5 秒 ${summary.over5s} 条`);
  if (!summary.samples) {
    console.log('暂无记录。日志只在服务处理问答后写入。');
    return 0;
  }
  console.log(`时间范围 ${summary.firstTimestamp} 至 ${summary.lastTimestamp}`);
  console.log('结果', JSON.stringify(summary.outcome), '风险等级', JSON.stringify(summary.riskLevel));
  console.log('生成来源', JSON.stringify(summary.generationProvider));
  for (const [key, v] of Object.entries(summary.timing)) {
    if (v.samples) console.log(`${key}: 样本 ${v.samples}，P50 ${v.p50} ms，P95 ${v.p95} ms`);
  }
  return 0;
}

if (require.main === module) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { summarize, percentile, readRecords };
