const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { collectCandidates, renderMarkdown, renderCsv } = require('../scripts/buildHighRiskReviewChecklist');

test('待复核清单覆盖 30 到 50 条高风险候选，编号唯一', () => {
  const rows = collectCandidates();
  assert.ok(rows.length >= 30 && rows.length <= 50, `条数 ${rows.length} 不在 30—50 之间`);
  assert.equal(new Set(rows.map((row) => row.id)).size, rows.length);
  assert.equal(new Set(rows.map((row) => row.title)).size, rows.length);
});

test('清单只标记为待医学复核，不出现已审核结论', () => {
  const rows = collectCandidates();
  for (const row of rows) assert.equal(row.reviewState, '待医学复核');
  const md = renderMarkdown(rows);
  assert.match(md, /不代表任何条目已通过医学审核/);
  assert.doesNotMatch(md, /\| 已审核 \||\| 医学审核通过 \|/);
});

test('四个复核分组都有条目，且包含用药与急救内容', () => {
  const rows = collectCandidates();
  for (const group of ['用药安全', '急救与急症', '慢病管理', '心理健康与认知']) {
    assert.ok(rows.some((row) => row.group === group), `${group} 没有条目`);
  }
});

test('已生成的清单文件与当前种子数据一致', () => {
  const rows = collectCandidates();
  const md = fs.readFileSync(path.join(__dirname, '../../docs/高风险知识待复核清单.md'), 'utf8');
  const csv = fs.readFileSync(path.join(__dirname, '../../docs/高风险知识待复核清单.csv'), 'utf8');
  assert.equal(md, renderMarkdown(rows));
  assert.equal(csv, renderCsv(rows));
});
