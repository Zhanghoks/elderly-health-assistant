#!/usr/bin/env node
// 存量知识分批治理计划。对应上周周报“分批处置上周遗留的存量知识”：
// 优先急症、用药和慢病，列出每条的版本、来源缺口和审核状态。
// 只生成计划，不修改 reviewStatus，也不代表任何条目通过了医学审核。
//
// 用法：
//   node scripts/planLegacyKnowledgeBatches.js
//   node scripts/planLegacyKnowledgeBatches.js --write
//   MONGODB_URI=mongodb://127.0.0.1:27018/elderly_health_assistant node scripts/planLegacyKnowledgeBatches.js --from=db

const fs = require('fs');
const path = require('path');
const knowledgeSeed = require('../data/knowledgeSeed');
const journalEvidenceSeed = require('../data/journalEvidenceSeed');
const { inferSourceType, validateQualityMetadata } = require('../services/knowledgeQualityService');

const DOCS_DIR = path.join(__dirname, '../../docs');
const MD_PATH = path.join(DOCS_DIR, '存量知识分批治理计划.md');
const JSON_PATH = path.join(DOCS_DIR, '存量知识分批治理计划.json');

const BATCHES = [
  { key: '第一批', name: '急救与急症', match: (doc) => doc.category === '急救常识' || /低血糖|跌倒后/.test(doc.title || '') },
  { key: '第二批', name: '用药安全', match: (doc) => doc.category === '用药安全' || /用药/.test(doc.title || '') },
  { key: '第三批', name: '慢病管理', match: (doc) => doc.category === '慢病管理' },
  { key: '第四批', name: '其余存量', match: () => true }
];

function batchOf(doc) {
  return BATCHES.find((batch) => batch.match(doc));
}

function normalize(doc, origin) {
  const sourceType = doc.sourceType || inferSourceType(doc);
  const missing = validateQualityMetadata({ ...doc, sourceType });
  const batch = batchOf(doc);
  return {
    batch: batch.key,
    batchName: batch.name,
    title: doc.title || '',
    category: doc.category || '',
    origin,
    source: doc.source || '',
    sourceType,
    version: doc.version || 1,
    status: doc.status || 'seed',
    reviewStatus: doc.reviewStatus || 'unreviewed',
    knowledgeKey: doc.knowledgeKey || '',
    missing
  };
}

async function loadRows() {
  const fromDb = process.argv.includes('--from=db');
  if (!fromDb) {
    return [
      ...knowledgeSeed.map((doc) => normalize(doc, 'knowledgeSeed')),
      ...journalEvidenceSeed.map((doc) => normalize(doc, 'journalEvidenceSeed'))
    ];
  }
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('从数据库读取时请设置 MONGODB_URI');
  const mongoose = require('mongoose');
  const Knowledge = require('../models/Knowledge');
  await mongoose.connect(uri);
  try {
    const docs = await Knowledge.find({ status: { $ne: 'deprecated' } }).lean();
    return docs.map((doc) => normalize(doc, 'database'));
  } finally {
    await mongoose.disconnect();
  }
}

function summarize(rows) {
  return BATCHES.map((batch) => {
    const items = rows.filter((row) => row.batch === batch.key);
    const missingCounts = {};
    for (const item of items) {
      for (const issue of item.missing) missingCounts[issue] = (missingCounts[issue] || 0) + 1;
    }
    const reviewCounts = {};
    for (const item of items) reviewCounts[item.reviewStatus] = (reviewCounts[item.reviewStatus] || 0) + 1;
    return {
      batch: batch.key,
      name: batch.name,
      count: items.length,
      medicallyApproved: items.filter((item) => item.reviewStatus === 'approved').length,
      reviewCounts,
      missingCounts,
      items
    };
  });
}

function renderMarkdown(summary, sourceLabel) {
  const lines = [
    '# 存量知识分批治理计划',
    '',
    '> 由 `node server/scripts/planLegacyKnowledgeBatches.js --write` 生成。',
    '> 对应上周周报下周计划中的“分批处置上周遗留的存量知识”，优先急症、用药和慢病。',
    '> 本计划只排列处理顺序并列出缺失的来源信息，**不修改审核状态，也不代表任何条目已通过医学审核**。',
    '',
    `数据来源：${sourceLabel}。`,
    ''
  ];
  for (const batch of summary) {
    lines.push(`## ${batch.batch}：${batch.name}（${batch.count} 条）`, '');
    lines.push(`审核状态为 approved 的条目：${batch.medicallyApproved} 条。`, '');
    const missing = Object.entries(batch.missingCounts).map(([issue, count]) => `${issue} ${count} 条`);
    lines.push(`来源缺口：${missing.length ? missing.join('；') : '无'}。`, '');
    lines.push('| 标题 | 分类 | 版本 | 状态 | 审核状态 | 缺少的来源信息 |', '| --- | --- | ---: | --- | --- | --- |');
    for (const item of batch.items) {
      lines.push(`| ${item.title.replace(/\|/g, '\\|')} | ${item.category} | ${item.version} | ${item.status} | ${item.reviewStatus} | ${item.missing.join('；') || '无'} |`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

(async () => {
  const rows = await loadRows();
  const summary = summarize(rows);
  const sourceLabel = process.argv.includes('--from=db') ? 'MongoDB 中未停用的知识版本' : '仓库内置种子知识';
  for (const batch of summary) {
    console.log(`${batch.batch} ${batch.name}: ${batch.count} 条，approved ${batch.medicallyApproved} 条`);
  }
  console.log(`合计 ${rows.length} 条。计划不改变任何条目的审核状态。`);
  if (process.argv.includes('--write')) {
    fs.writeFileSync(MD_PATH, renderMarkdown(summary, sourceLabel));
    fs.writeFileSync(JSON_PATH, JSON.stringify({ source: sourceLabel, total: rows.length, batches: summary.map(({ items, ...rest }) => ({ ...rest, titles: items.map((item) => item.title) })) }, null, 2));
    console.log(`已写入 ${MD_PATH}`);
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
