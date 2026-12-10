// GitHub cMedQA2 老年慢性病中文医疗问答采集入库脚本
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const Knowledge = require('../models/Knowledge');
const { readCMedQAPairs } = require('../services/cmedqaService');
const { shouldExcludeCMedQA } = require('../services/riskService');
const {
  classifyGeriatricCategory,
  extractBilingualTopicMeta,
  bulkInsertKnowledge
} = require('../services/corpusIngestionUtils');

const CACHE_DIR = '/tmp/elderly_ingest_cache/cmedqa2';
const REPO_URL = 'https://github.com/zhangsheng93/cMedQA2';
const QUESTION_ZIP_URL = 'https://raw.githubusercontent.com/zhangsheng93/cMedQA2/master/question.zip';
const ANSWER_ZIP_URL = 'https://raw.githubusercontent.com/zhangsheng93/cMedQA2/master/answer.zip';

const ELDERLY_CHRONIC_INCLUDE = /老人|老年人|中老年|高龄|岁|爷爷|奶奶|外公|外婆|父亲|母亲|爸爸|妈妈|高血压|糖尿病|冠心病|脑梗|中风|脑卒中|心衰|心力衰竭|房颤|骨质疏松|关节炎|帕金森|痴呆|老年痴呆|阿尔茨海默|痛风|高尿酸|前列腺|白内障|青光眼|失眠|慢阻肺|肺气肿|降压药|降糖|血脂|血栓|补钙|心绞痛|支架|阿司匹林|他汀/;
const EXCLUDE_YOUNG_OB = /宝宝|婴儿|新生儿|幼儿|小儿|儿童|小学生|初中生|高中生|怀孕|孕妇|哺乳期|孕早期|孕晚期|胎动|月子|痛经|避孕|早产|剖腹产/;
const LOW_AGE_PATTERN = /(?:^|[^\d])([1-9]|[123]\d)\s*岁/;

function findFileRecursive(dir, targetName) {
  if (!fs.existsSync(dir)) return null;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('__MACOSX')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isFile() && entry.name === targetName) return full;
    if (entry.isDirectory()) {
      const nested = findFileRecursive(full, targetName);
      if (nested) return nested;
    }
  }
  return null;
}

async function downloadFile(url, destPath) {
  if (fs.existsSync(destPath) && fs.statSync(destPath).size > 1024 * 1024) return destPath;
  console.log(`⬇️  正在下载 ${path.basename(destPath)}...`);
  const res = await fetch(url, {
    headers: { 'User-Agent': 'elderly-health-assistant/1.0' },
    signal: AbortSignal.timeout(120000)
  });
  if (!res.ok) throw new Error(`下载失败 ${url}: HTTP ${res.status}`);
  const tmpFile = `${destPath}.part`;
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmpFile));
  fs.renameSync(tmpFile, destPath);
  return destPath;
}

async function ensureCmedqaCsvDir() {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  let qCsv = findFileRecursive(CACHE_DIR, 'question.csv');
  let aCsv = findFileRecursive(CACHE_DIR, 'answer.csv');

  if (!qCsv) {
    const qZip = await downloadFile(QUESTION_ZIP_URL, path.join(CACHE_DIR, 'question.zip'));
    execFileSync('unzip', ['-o', '-q', qZip, '-d', CACHE_DIR]);
    qCsv = findFileRecursive(CACHE_DIR, 'question.csv');
  }
  if (!aCsv) {
    const aZip = await downloadFile(ANSWER_ZIP_URL, path.join(CACHE_DIR, 'answer.zip'));
    execFileSync('unzip', ['-o', '-q', aZip, '-d', CACHE_DIR]);
    aCsv = findFileRecursive(CACHE_DIR, 'answer.csv');
  }

  if (!qCsv || !aCsv) {
    throw new Error('未能从 cMedQA2 压缩包定位 question.csv 或 answer.csv');
  }
  // cmedqaService.readCMedQAPairs 期望两者位于同一目录
  const qDir = path.dirname(qCsv);
  const targetA = path.join(qDir, 'answer.csv');
  if (aCsv !== targetA && !fs.existsSync(targetA)) {
    fs.copyFileSync(aCsv, targetA);
  }
  return qDir;
}

async function ingestGithubCmedqa({ maxItems = 600 } = {}) {
  const csvDir = await ensureCmedqaCsvDir();
  const docs = [];
  const seenQuestions = new Set();

  for await (const pair of readCMedQAPairs(csvDir)) {
    const content = String(pair.content || '').trim();
    if (content.length < 80 || content.length > 650) continue;
    if (shouldExcludeCMedQA(content)) continue;
    if (EXCLUDE_YOUNG_OB.test(content)) continue;

    const ageMatch = content.match(LOW_AGE_PATTERN);
    if (ageMatch && Number(ageMatch[1]) < 40) continue;
    if (!ELDERLY_CHRONIC_INCLUDE.test(content)) continue;

    const qPart = content.split(' 答：')[0].replace(/^问：/, '').trim();
    if (qPart.length < 10 || seenQuestions.has(qPart)) continue;
    seenQuestions.add(qPart);

    const { zhTags } = extractBilingualTopicMeta(content);
    const category = classifyGeriatricCategory(content);

    docs.push({
      title: `老年健康问答：${qPart.slice(0, 36)}`,
      content,
      category,
      source: 'GitHub · cMedQA2 中文医疗问答数据集',
      sourceType: 'dataset',
      authority: 1,
      sourceUrl: REPO_URL,
      tags: ['GitHub', 'cMedQA2', '临床问答', ...zhTags].slice(0, 10)
    });

    if (docs.length >= maxItems) break;
  }

  const stats = await bulkInsertKnowledge(Knowledge, docs, {
    batchSize: 200,
    sourcePrefix: 'cmedqa'
  });
  return { name: 'GitHub cMedQA2', ...stats };
}

if (require.main === module) {
  const mongoUrl = process.env.MONGODB_URI || 'mongodb://localhost:27017/elderly_health_assistant';
  mongoose.connect(mongoUrl)
    .then(() => ingestGithubCmedqa())
    .then((res) => {
      console.log('✅ GitHub cMedQA2 采集完成:', JSON.stringify(res));
      return mongoose.disconnect();
    })
    .catch((err) => {
      console.error('❌ GitHub cMedQA2 采集失败:', err);
      process.exit(1);
    });
}

module.exports = { ingestGithubCmedqa };
