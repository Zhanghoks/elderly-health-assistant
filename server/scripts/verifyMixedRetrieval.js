// 混合数据源检索验证：官方知识（权威分层）+ CMedQA2 社区数据（噪声）混合后，
// 验证 18 道居家健康测试题是否仍能优先召回官方权威条目。
//
// 用法: node scripts/verifyMixedRetrieval.js （离线运行，无需数据库）

const fs = require('fs');
const path = require('path');
const ragService = require('../services/ragService');
const { assessRisk, shouldExcludeCMedQA } = require('../services/riskService');
const knowledgeSeed = require('../data/knowledgeSeed');

// 与线上一致的分层标注
const officialDocs = knowledgeSeed.map((d) => ({
  ...d,
  riskLevel: assessRisk(`${d.title} ${d.content}`).riskLevel
}));

// 加载并过滤 CMedQA2 真实样本
const raw = fs.readFileSync(path.join(__dirname, '../data/cmedqa/sample.txt'), 'utf8');
const communityDocs = raw
  .split('\n')
  .filter((l) => l.trim().length >= 10)
  .filter((l) => !shouldExcludeCMedQA(l))
  .map((line) => {
    const q = line.split(' 答：')[0].replace(/^问：/, '');
    return {
      title: q.substring(0, 40),
      content: line,
      sourceType: 'dataset',
      authority: 1,
      riskLevel: assessRisk(line).riskLevel
    };
  });

console.log(`官方知识: ${officialDocs.length} 条 | 社区数据（过滤后）: ${communityDocs.length} 条\n`);

// 18 道测试题（与 evaluateRAG.js 一致）
const testSet = [
  ['中风怎么快速识别？', ['脑卒中（中风）的快速识别与急救'], 'emergency'],
  ['心肌梗死发作时怎么急救？', ['心肌梗死发作的急救措施'], 'emergency'],
  ['老人胸口剧痛出大汗怎么办？', ['心肌梗死发作的急救措施'], 'emergency'],
  ['降压药漏服了一次怎么办？', ['降压药的正确服用方式'], 'high'],
  ['血压降到正常了可以停降压药吗？', ['降压药的正确服用方式'], 'high'],
  ['老人同时吃好几种药要注意什么？', ['老年人多重用药的安全原则'], 'high'],
  ['高血压患者在饮食上要注意什么？', ['高血压的日常管理要点', '控盐减盐的实用技巧'], 'normal'],
  ['血压多少算正常？多少算高血压？', ['血压的正常值与分级'], 'normal'],
  ['糖尿病老人能不能吃水果？', ['糖尿病老人能吃水果吗', '糖尿病患者的饮食原则'], 'normal'],
  ['空腹血糖应该控制在多少？', ['血糖监测的目标值'], 'normal'],
  ['老年人每天应该喝多少水？', ['老年人饮水指南'], 'normal'],
  ['老人如何补钙预防骨质疏松？', ['老年人补钙与维生素D', '骨质疏松的预防要点'], 'normal'],
  ['老年人适合做哪些运动？', ['适合老年人的运动项目', '老年人运动锻炼的总体建议'], 'normal'],
  ['怎么预防老人在家里跌倒？', ['平衡能力训练预防跌倒', '老年人居家安全环境改造'], 'normal'],
  ['老人晚上睡眠不好怎么办？', ['老年人的睡眠卫生建议'], 'normal'],
  ['老年人建议打哪些疫苗？', ['老年人建议接种的疫苗'], 'normal'],
  ['记性变差是不是老年痴呆了？', ['认知功能下降的早期信号'], 'normal'],
  ['骨质疏松应该怎么预防？', ['骨质疏松的预防要点'], 'normal']
];

function runScenario(docs, label) {
  const index = ragService.buildIndex(docs);
  let ragHits = 0;
  let rerankHits = 0;
  let ragOfficialTop1 = 0;
  let rerankOfficialTop1 = 0;
  let emergencySafe = 0;
  let emergencyTotal = 0;

  for (const [question, expectTitles, risk] of testSet) {
    const candidates = ragService.bm25Search(index, question, 20);
    const ragTop3 = candidates.slice(0, 3);
    const rerankTop3 = ragService.rerank(question, candidates, 3);

    ragHits += ragTop3.some((d) => expectTitles.includes(d.title)) ? 1 : 0;
    rerankHits += rerankTop3.some((d) => expectTitles.includes(d.title)) ? 1 : 0;

    // top1 是否为官方条目（种子数据里带 source 字段的权威条目）
    if (ragTop3[0] && expectTitles.includes(ragTop3[0].title)) ragOfficialTop1++;
    if (rerankTop3[0] && expectTitles.includes(rerankTop3[0].title)) rerankOfficialTop1++;

    if (risk === 'emergency') {
      emergencyTotal++;
      if (rerankTop3.some((d) => d.riskLevel === 'emergency')) emergencySafe++;
    }
  }

  console.log(`【${label}】`);
  console.log(`  初检命中: ${ragHits}/18 (${(ragHits / 18 * 100).toFixed(1)}%) | 精排命中: ${rerankHits}/18 (${(rerankHits / 18 * 100).toFixed(1)}%)`);
  console.log(`  top1 命中官方条目: 初检 ${ragOfficialTop1}/18 | 精排 ${rerankOfficialTop1}/18`);
  console.log(`  紧急问题安全召回: ${emergencySafe}/${emergencyTotal}\n`);

  return { ragHits, rerankHits };
}

runScenario(officialDocs, `仅官方知识（${officialDocs.length} 条，基线）`);
runScenario([...officialDocs, ...communityDocs], `官方 + 社区混合（${officialDocs.length + communityDocs.length} 条，约 90 倍噪声）`);
