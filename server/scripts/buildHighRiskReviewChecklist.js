#!/usr/bin/env node
// 生成高风险知识的“待医学复核”清单（最后一周计划单 K6）。
// 只读取仓库内的种子知识，不连接数据库，不修改任何条目的审核状态。
// 清单用于交给医学审核人员逐条复核；它本身不是医学审核结论。
//
// 用法：
//   node scripts/buildHighRiskReviewChecklist.js            打印摘要
//   node scripts/buildHighRiskReviewChecklist.js --write    写入 docs/高风险知识待复核清单.md 和 .csv
//   node scripts/buildHighRiskReviewChecklist.js --check    已生成文件与当前种子不一致时以非零码退出

const fs = require('fs');
const path = require('path');
const knowledgeSeed = require('../data/knowledgeSeed');
const journalEvidenceSeed = require('../data/journalEvidenceSeed');
const { inferSourceType, validateQualityMetadata } = require('../services/knowledgeQualityService');

const DOCS_DIR = path.join(__dirname, '../../docs');
const MD_PATH = path.join(DOCS_DIR, '高风险知识待复核清单.md');
const CSV_PATH = path.join(DOCS_DIR, '高风险知识待复核清单.csv');

// 复核分组与选取规则。分组只按条目的分类和标题确定，属于工程筛选，不是风险医学分级。
const GROUPS = [
  { key: '用药安全', match: (doc) => doc.category === '用药安全' || /用药/.test(doc.title) },
  { key: '急救与急症', match: (doc) => doc.category === '急救常识' || /低血糖|跌倒后/.test(doc.title) },
  { key: '慢病管理', match: (doc) => doc.category === '慢病管理' },
  { key: '心理健康与认知', match: (doc) => doc.category === '心理健康' }
];

function reviewGroup(doc) {
  const group = GROUPS.find((item) => item.match(doc));
  return group ? group.key : null;
}

function collectCandidates() {
  const all = [
    ...knowledgeSeed.map((doc) => ({ ...doc, origin: 'knowledgeSeed' })),
    ...journalEvidenceSeed.map((doc) => ({ ...doc, origin: 'journalEvidenceSeed' }))
  ];
  const rows = [];
  for (const doc of all) {
    const group = reviewGroup(doc);
    if (!group) continue;
    const sourceType = inferSourceType(doc);
    const missing = validateQualityMetadata({ ...doc, sourceType });
    rows.push({
      group,
      title: doc.title,
      category: doc.category,
      origin: doc.origin,
      source: doc.source || '',
      sourceType,
      authority: doc.authority,
      missing,
      reviewState: '待医学复核'
    });
  }
  const order = new Map(GROUPS.map((group, index) => [group.key, index]));
  rows.sort((a, b) => order.get(a.group) - order.get(b.group) || a.title.localeCompare(b.title, 'zh-Hans-CN'));
  return rows.map((row, index) => ({ id: `HR-${String(index + 1).padStart(2, '0')}`, ...row }));
}

function escapeCell(value) {
  return String(value).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function csvCell(value) {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function renderMarkdown(rows) {
  const counts = GROUPS.map((group) => `${group.key} ${rows.filter((row) => row.group === group.key).length} 条`);
  const missingCounts = new Map();
  for (const row of rows) for (const issue of row.missing) missingCounts.set(issue, (missingCounts.get(issue) || 0) + 1);
  const lines = [
    '# 高风险知识待复核清单',
    '',
    '> 由 `node server/scripts/buildHighRiskReviewChecklist.js --write` 从仓库内种子知识生成，请勿手工修改。',
    '> 对应最后一周实施计划单 K6。本清单只是交给医学审核人员的待审列表，**不代表任何条目已通过医学审核**，也不改变数据库中的 `reviewStatus`。',
    '',
    `共 ${rows.length} 条：${counts.join('，')}。`,
    '',
    '“缺少的来源信息”按服务端发布前校验 `validateQualityMetadata` 计算。种子数据本身不带来源发布日期、发布机构等字段，所以这里列出的缺失项表示复核时需要补齐的信息。',
    '',
    '缺失项统计：',
    '',
    ...[...missingCounts.entries()].map(([issue, count]) => `- ${issue}：${count} 条`),
    '',
    '| 编号 | 复核分组 | 标题 | 分类 | 来源 | 来源分层 | 权威级别 | 缺少的来源信息 | 复核状态 | 复核人 | 复核日期 | 复核意见 |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|',
    ...rows.map((row) => `| ${[
      row.id, row.group, row.title, row.category, row.source, row.sourceType, row.authority,
      row.missing.join('；') || '无', row.reviewState, '', '', ''
    ].map(escapeCell).join(' | ')} |`),
    ''
  ];
  return lines.join('\n');
}

function renderCsv(rows) {
  const header = ['编号', '复核分组', '标题', '分类', '来源文件', '来源', '来源分层', '权威级别', '缺少的来源信息', '复核状态', '复核人', '复核日期', '复核意见'];
  const body = rows.map((row) => [
    row.id, row.group, row.title, row.category, row.origin, row.source, row.sourceType, row.authority,
    row.missing.join('；') || '无', row.reviewState, '', '', ''
  ]);
  return '\uFEFF' + [header, ...body].map((line) => line.map(csvCell).join(',')).join('\n') + '\n';
}

function main(argv) {
  const rows = collectCandidates();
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
      console.error('待复核清单与当前种子不一致，请重新运行 --write：' + stale.map(([file]) => path.basename(file)).join('、'));
      return 1;
    }
    console.log(`待复核清单与当前种子一致，共 ${rows.length} 条`);
    return 0;
  }
  for (const group of GROUPS) console.log(`${group.key}: ${rows.filter((row) => row.group === group.key).length}`);
  console.log(`合计: ${rows.length}`);
  return 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

module.exports = { collectCandidates, renderMarkdown, renderCsv, GROUPS };
