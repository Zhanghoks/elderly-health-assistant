const test = require('node:test');
const assert = require('node:assert/strict');
const { collectRows, summarize, renderCsv } = require('../scripts/buildSourceQualityAudit');

test('来源质量审计覆盖全部种子知识，编号唯一', () => {
  const rows = collectRows();
  assert.equal(rows.length, 61);
  assert.equal(new Set(rows.map((row) => row.id)).size, rows.length);
});

test('分层条数之和等于总数', () => {
  const rows = collectRows();
  const total = [...summarize(rows).layers.values()].reduce((sum, layer) => sum + layer.n, 0);
  assert.equal(total, rows.length);
});

test('补全表不代填来源信息，留空给资料维护人', () => {
  const lines = renderCsv(collectRows()).trim().split('\n');
  assert.equal(lines.length, 62);
  for (const line of lines.slice(1)) {
    const cells = line.split(',');
    assert.deepEqual(cells.slice(-6), ['', '', '', '', '', '']);
  }
});
