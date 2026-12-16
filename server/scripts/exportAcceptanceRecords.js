#!/usr/bin/env node
// 导出上周计划要求的验收记录：双人复核签核、版本与回滚审计、匿名试用、匿名请求日志。
// 用法：
//   MONGODB_URI=mongodb://127.0.0.1:27018/某库 node scripts/exportAcceptanceRecords.js --out=../../verification/acceptance
//   node scripts/exportAcceptanceRecords.js --trials=../data/elderlyTrialRecords.json --logs=../../verification/http.log
// 没有数据库记录、没有知情同意试用、没有日志时，对应项保持“待验证”。

const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const Knowledge = require('../models/Knowledge');
const KnowledgeGovernanceLog = require('../models/KnowledgeGovernanceLog');
const {
  buildSignoffRows,
  summarizeSignoff,
  buildGovernanceTrails,
  summarizeTrials,
  summarizeAnonymousLogs,
  toCsv,
  SIGNOFF_COLUMNS
} = require('../services/acceptanceRecordService');

function argValue(name, fallback = '') {
  const arg = process.argv.find((value) => value.startsWith(`--${name}=`));
  return arg ? arg.slice(name.length + 3) : fallback;
}

function readJsonArray(file) {
  if (!file) return [];
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (Array.isArray(parsed)) return parsed;
  if (Array.isArray(parsed.records)) return parsed.records;
  throw new Error(`${file} 不是记录数组`);
}

(async () => {
  const outDir = path.resolve(__dirname, argValue('out', '../../verification/acceptance'));
  fs.mkdirSync(outDir, { recursive: true });

  let entries = [];
  let logs = [];
  let database = '未连接数据库';
  const uri = process.env.MONGODB_URI;
  if (uri) {
    await mongoose.connect(uri);
    database = mongoose.connection.name;
    entries = await Knowledge.find({}).select('-embedding').lean();
    logs = await KnowledgeGovernanceLog.find({}).lean();
  }

  const signoff = buildSignoffRows(entries);
  const signoffSummary = summarizeSignoff(signoff);
  fs.writeFileSync(path.join(outDir, '医学双人复核签核记录.csv'), toCsv(signoff, SIGNOFF_COLUMNS));

  const trails = buildGovernanceTrails(entries, logs);
  fs.writeFileSync(path.join(outDir, '知识版本治理记录.json'), JSON.stringify(trails, null, 2));

  const trials = summarizeTrials(readJsonArray(argValue('trials')));
  fs.writeFileSync(path.join(outDir, '老年用户匿名试用汇总.json'), JSON.stringify(trials, null, 2));

  const logFile = argValue('logs');
  const logLines = logFile ? fs.readFileSync(logFile, 'utf8').split(/\r?\n/) : [];
  const anonymousLogs = summarizeAnonymousLogs(logLines);
  fs.writeFileSync(path.join(outDir, '匿名请求日志汇总.json'), JSON.stringify({
    ...anonymousLogs,
    rows: anonymousLogs.rows
  }, null, 2));

  const lines = [
    '# 上周计划验收记录导出',
    '',
    `数据库：${database}`,
    `知识版本：${entries.length} 条`,
    `治理审计：${logs.length} 条`,
    '',
    '## 医学双人复核',
    '',
    `签核行数：${signoffSummary.total}`,
    ...Object.entries(signoffSummary.counts).map(([key, value]) => `- ${key}：${value}`),
    signoffSummary.total === 0 ? '- 没有可导出的审核记录，医学双人复核仍为待验证。' : '- 这些行是系统内审核记录，不等于外部医学人员签核。',
    '',
    '## 存量知识版本治理',
    '',
    `版本链分组：${trails.length}`,
    `发布事件：${trails.reduce((sum, item) => sum + item.publishEvents, 0)}`,
    `停用事件：${trails.reduce((sum, item) => sum + item.deprecateEvents, 0)}`,
    `回滚事件：${trails.reduce((sum, item) => sum + item.rollbackEvents, 0)}`,
    `向量重建事件：${trails.reduce((sum, item) => sum + item.embeddingEvents.length, 0)}`,
    '',
    '## 真实老年用户试用',
    '',
    `提交记录：${trials.submitted}`,
    `通过知情同意和匿名检查：${trials.accepted}`,
    `状态：${trials.status}`,
    '',
    '## 匿名请求日志',
    '',
    `保留的请求：${anonymousLogs.requests}`,
    `P50：${anonymousLogs.p50Ms == null ? '无' : anonymousLogs.p50Ms + ' ms'}`,
    `P95：${anonymousLogs.p95Ms == null ? '无' : anonymousLogs.p95Ms + ' ms'}`,
    anonymousLogs.requests === 0 ? '没有匿名请求日志，线上时延仍为待验证。' : anonymousLogs.boundary,
    ''
  ];
  fs.writeFileSync(path.join(outDir, '验收记录摘要.md'), lines.join('\n'));
  console.log(lines.join('\n'));
  if (mongoose.connection.readyState === 1) await mongoose.disconnect();
})().catch(async (error) => {
  console.error(error);
  if (mongoose.connection.readyState === 1) await mongoose.disconnect();
  process.exit(1);
});
