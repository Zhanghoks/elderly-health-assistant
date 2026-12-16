#!/usr/bin/env node
// 全库来源质量审计（上周周报计划“知识质量治理：来源分层、发布日期、适用范围”）。
// 对仓库内全部种子知识按来源分层统计发布前校验缺失项，并给出到期复审状态。
// 只读取种子数据，不连接数据库，不填写任何来源信息，也不改变审核状态。
//
// 用法：
//   node scripts/buildSourceQualityAudit.js            打印摘要
//   node scripts/buildSourceQualityAudit.js --write    写入 docs/来源质量审计.md 和 docs/来源质量补全表.csv
//   node scripts/buildSourceQualityAudit.js --check    已生成文件与当前种子不一致时以非零码退出

const fs = require('fs');
const path = require('path');
const knowledgeSeed = require('../data/knowledgeSeed');
const journalEvidenceSeed = require('../data/journalEvidenceSeed');
const { inferSourceType, validateQualityMetadata, SOURCE_TYPE_LABELS } = require('../services/knowledgeQualityService');
const { isReviewOverdue } = require('../services/ragService');

const DOCS_DIR = path.join(__dirname, '../../docs');
const MD_PATH = path.join(DOCS_DIR, '来源质量审计.md');
const CSV_PATH = path.join(DOCS_DIR, '来源质量补全表.csv');

function collectRows() {
  const all = [
    ...knowledgeSeed.map((doc) => ({ ...doc, origin: 'knowledgeSeed' })),
    ...journalEvidenceSeed.map((doc) => ({ ...doc, origin: 'journalEvidenceSeed' }))
  ];
  return all.map((doc, index) => {
    const sourceType = inferSourceType(doc);
    const missing = validateQualityMetadata({ ...doc, sourceType });
    let reviewDue = '未设置下次复审日期';
    if (doc.nextReviewAt) reviewDue = isReviewOverdue(doc) ? '已过复审日期' : '在复审期内';
    return {
      id: `SQ-${String(index + 1).padStart(2, '0')}`,
      title: doc.title,
      category: doc.category || '',
      origin: doc.origin,
      source: doc.source || '',
      sourceType,
      authority: doc.authority,
      missing,
      complete: missing.length === 0,
      reviewDue
    };
  });
}

function summarize(rows) {
  const layers = new Map();
  const issues = new Map();
  const due = new Map();
  for (const row of rows) {
    const layer = layers.get(row.sourceType) || { n: 0, complete: 0 };
    layer.n += 1;
    if (row.complete) layer.complete += 1;
    layers.set(row.sourceType, layer);
    for (const issue of row.missing) issues.set(issue, (issues.get(issue) || 0) + 1);
    due.set(row.reviewDue, (due.get(row.reviewDue) || 0) + 1);
  }
  return { layers, issues, due, complete: rows.filter((row) => row.complete).length };
}

const cell = (value) => String(value).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
const csvCell = (value) => {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

function renderMarkdown(rows) {
  const s = summarize(rows);
  return [
    '# 来源质量审计',
    '',
    '> 由 `node server/scripts/buildSourceQualityAudit.js --write` 从仓库内种子知识生成，请勿手工修改。',
    '> 对应上周周报“下周计划”中的知识质量治理。审计只统计来源信息是否齐全，**不是医学审核结论**。',
    '',
    `共 ${rows.length} 条，来源信息齐全 ${s.complete} 条，仍有缺失 ${rows.length - s.complete} 条。`,
    '',
    '## 按来源分层',
    '',
    '| 来源分层 | 条数 | 来源信息齐全 |',
    '|---|---|---|',
    ...[...s.layers.entries()].map(([type, v]) => `| ${SOURCE_TYPE_LABELS[type] || type} | ${v.n} | ${v.complete} |`),
    '',
    '## 缺失项',
    '',
    ...[...s.issues.entries()].map(([issue, count]) => `- ${issue}：${count} 条`),
    '',
    '## 到期复审状态',
    '',
    ...[...s.due.entries()].map(([state, count]) => `- ${state}：${count} 条`),
    '',
    '到期处理规则：下次复审日期已过的已发布条目，在高风险和紧急问题的检索中被排除；在普通咨询中排序分减半（降权），不下线。发布新版本时旧版本标记为已弃用并退出检索（替换、下线）。',
    '',
    '补全用的空白表见 `docs/来源质量补全表.csv`，发布机构、适用范围、来源发布日期、下次复审日期和来源链接需要由资料维护人按原始来源填写，本脚本不代填。',
    ''
  ].join('\n');
}

function renderCsv(rows) {
  const header = ['编号', '标题', '分类', '来源文件', '现有来源', '来源分层', '权威级别', '缺少的来源信息', '发布机构', '适用范围', '来源发布日期', '下次复审日期', '来源链接', '填写人'];
  const body = rows.map((row) => [
    row.id, row.title, row.category, row.origin, row.source, SOURCE_TYPE_LABELS[row.sourceType] || row.sourceType,
    row.authority, row.missing.join('；') || '无', '', '', '', '', '', ''
  ]);
  return '\uFEFF' + [header, ...body].map((line) => line.map(csvCell).join(',')).join('\n') + '\n';
}

function main(argv) {
  const rows = collectRows();
  const md = renderMarkdown(rows);
  const csv = renderCsv(rows);
  if (argv.includes('--write')) {
    fs.writeFileSync(MD_PATH, md);
    fs.writeFileSync(CSV_PATH, csv);
    console.log(`已写入 ${path.relative(process.cwd(), MD_PATH)} 和 ${path.relative(process.cwd(), CSV_PATH)}，共 ${rows.length} 条`);
    return 0;
  }
  if (argv.includes('--check')) {
    const stale = [[MD_PATH, md], [CSV_PATH, csv]].filter(([file, text]) => !fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text);
    if (stale.length) {
      console.error('来源质量审计与当前种子不一致，请重新运行 --write：' + stale.map(([file]) => path.basename(file)).join('、'));
      return 1;
    }
    console.log(`来源质量审计与当前种子一致，共 ${rows.length} 条`);
    return 0;
  }
  const s = summarize(rows);
  console.log(`合计 ${rows.length}，齐全 ${s.complete}`);
  for (const [type, v] of s.layers) console.log(`${type}: ${v.n}，齐全 ${v.complete}`);
  return 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

module.exports = { collectRows, summarize, renderMarkdown, renderCsv };
