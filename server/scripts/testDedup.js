// 去重回归：快速索引必须与原始全量扫描在同一样本上给出一致结果。
const fs = require('fs');
const path = require('path');
const {
  DedupIndex,
  isDuplicate,
  makeDedupEntry
} = require('../services/chunkService');

const samplePath = path.join(__dirname, '../data/cmedqa/sample.txt');
const samples = fs.readFileSync(samplePath, 'utf8')
  .split(/\n+/)
  .filter((line) => line.trim().length >= 10);

const naive = [];
const fast = new DedupIndex();
let unique = 0;
let mismatches = 0;
const startedAt = Date.now();

for (const sample of samples) {
  const expectedUnique = !isDuplicate(sample, naive);
  const actualUnique = !fast.isDuplicate(sample);
  if (expectedUnique !== actualUnique) {
    mismatches++;
    console.error('结果不一致：', { expectedUnique, actualUnique, sample: sample.slice(0, 100) });
  }

  // 始终以原始算法的结果更新两边，确保后续比较使用相同的历史集合。
  if (expectedUnique) {
    naive.push(makeDedupEntry(sample));
    fast.add(sample);
    unique++;
  }
}

console.log(`回归样本：${samples.length} 条｜唯一：${unique} 条｜结果不一致：${mismatches} 条`);
console.log(`总耗时（含原始 O(n²) 对照）：${((Date.now() - startedAt) / 1000).toFixed(2)} 秒`);
if (mismatches) process.exit(1);

// 构造精确重复、轻微改写和完全不同文本，覆盖样本中未出现的近似重复场景。
const base = samples[0];
const variants = [
  base,
  base.replace('正常', '通常'),
  `${base.slice(0, -2)}异。`,
  '问：老年人适合哪些低强度运动？ 答：可选择散步、太极拳，并根据身体情况循序渐进。'
];
const syntheticNaive = [makeDedupEntry(base)];
const syntheticFast = new DedupIndex([base]);
for (const variant of variants) {
  const expected = isDuplicate(variant, syntheticNaive);
  const actual = syntheticFast.isDuplicate(variant);
  console.log(`合成场景：expected=${expected} actual=${actual}｜${variant.slice(0, 36)}`);
  if (expected !== actual) {
    console.error('近似重复合成场景回归失败');
    process.exit(1);
  }
}

// 独立测量快速索引，便于记录十万级导入前的性能改善。
const benchmark = new DedupIndex();
const fastStartedAt = Date.now();
let fastUnique = 0;
for (const sample of samples) {
  if (benchmark.addIfUnique(sample)) fastUnique++;
}
console.log(`快速索引：${((Date.now() - fastStartedAt) / 1000).toFixed(2)} 秒｜唯一 ${fastUnique} 条｜索引规模 ${benchmark.size} 条`);
if (fastUnique !== unique) process.exit(1);
