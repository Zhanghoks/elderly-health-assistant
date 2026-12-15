// GitHub QASystemOnMedicalKG 中文医学知识图谱（老年/慢病子集）采集入库脚本
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const Knowledge = require('../models/Knowledge');
const {
  stripHtml,
  classifyGeriatricCategory,
  extractBilingualTopicMeta,
  bulkInsertKnowledge
} = require('../services/corpusIngestionUtils');

const CACHE_DIR = '/tmp/elderly_ingest_cache';
const CACHE_FILE = path.join(CACHE_DIR, 'medical.json');
const RAW_URL = 'https://raw.githubusercontent.com/liuhuanyong/QASystemOnMedicalKG/master/data/medical.json';
const REPO_URL = 'https://github.com/liuhuanyong/QASystemOnMedicalKG';

const EXCLUDE_PEDIATRIC_OB = /小儿|儿童|婴儿|新生儿|幼儿|早产儿|妊娠|孕妇|产妇|产后|胎儿|不孕|避孕|宫外孕|流产|先兆/;
const ELDERLY_DISEASE_PATTERN = /老年|高血压|冠心病|心绞痛|心肌梗死|心衰|心力衰竭|房颤|心律失常|高脂血症|高血脂|动脉硬化|动脉粥样硬化|糖尿病|低血糖|脑卒中|脑梗|中风|脑出血|脑血栓|脑供血不足|阿尔茨海默|痴呆|帕金森|骨质疏松|骨关节炎|关节炎|类风湿|颈椎病|腰椎间盘|痛风|高尿酸|慢阻肺|慢性阻塞性肺|肺气肿|慢性支气管炎|肺炎|哮喘|肺心病|慢性肾病|肾炎|肾衰竭|尿毒症|白内障|青光眼|老花眼|黄斑变性|耳鸣|耳聋|前列腺增生|前列腺炎|失眠|抑郁|焦虑|便秘|慢性胃炎|胃溃疡|十二指肠溃疡|反流性食管炎|脂肪肝|胆结石|胆囊炎|甲状腺|甲亢|甲减|贫血|带状疱疹|静脉曲张|深静脉血栓|压疮|褥疮|尿失禁|晕厥|眩晕|骨刺|滑膜炎|股骨头|肩周炎/;

async function ensureMedicalKgFile() {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  if (fs.existsSync(CACHE_FILE) && fs.statSync(CACHE_FILE).size > 40 * 1024 * 1024) {
    return CACHE_FILE;
  }
  console.log('⬇️  正在流式下载 QASystemOnMedicalKG medical.json (约 47MB)...');
  const res = await fetch(RAW_URL, {
    headers: { 'User-Agent': 'elderly-health-assistant/1.0' },
    signal: AbortSignal.timeout(120000)
  });
  if (!res.ok) throw new Error(`下载 medical.json 失败: HTTP ${res.status}`);
  const tmpFile = `${CACHE_FILE}.part`;
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmpFile));
  fs.renameSync(tmpFile, CACHE_FILE);
  return CACHE_FILE;
}

function joinField(val, limit = 6) {
  if (!val) return '';
  if (Array.isArray(val)) return val.map((v) => String(v || '').trim()).filter(Boolean).slice(0, limit).join('、');
  return stripHtml(val);
}

function buildDiseaseEntry(obj) {
  const name = stripHtml(obj.name || '');
  const categories = Array.isArray(obj.category) ? obj.category.join('/') : String(obj.category || '');
  if (!name || EXCLUDE_PEDIATRIC_OB.test(`${name} ${categories}`)) return null;
  if (!ELDERLY_DISEASE_PATTERN.test(`${name} ${categories} ${obj.desc || ''}`)) return null;

  const desc = stripHtml(obj.desc || '').slice(0, 260);
  const symptom = joinField(obj.symptom, 8);
  const cause = stripHtml(obj.cause || '').slice(0, 220);
  const prevent = stripHtml(obj.prevent || '').slice(0, 220);
  const check = joinField(obj.check, 6);
  const acompany = joinField(obj.acompany, 5);
  const cureWay = joinField(obj.cure_way, 5);
  const drugs = joinField(obj.recommand_drug, 6);

  const completeness = [desc, symptom, cause, prevent, check, cureWay].filter((x) => x.length >= 6).length;
  if (completeness < 3 || desc.length < 25) return null;

  const sections = [
    `【疾病百科：${name}】${categories ? `所属科室/分类：${categories}。` : ''}`,
    `疾病简介：${desc}`,
    symptom ? `典型症状：${symptom}。` : '',
    cause ? `常见病因：${cause}` : '',
    prevent ? `预防与日常护理：${prevent}` : '',
    check ? `常用检查项目：${check}。` : '',
    acompany ? `常见并发风险：${acompany}。` : '',
    cureWay ? `临床干预方向：${cureWay}。` : '',
    drugs ? `常见参考用药（须遵医嘱评估）：${drugs}。` : ''
  ].filter(Boolean).join(' ');

  const { zhTags } = extractBilingualTopicMeta(`${name} ${sections}`);
  const category = classifyGeriatricCategory(`${name} ${sections}`);

  return {
    completeness,
    isCoreElderly: /老年|高血压|冠心病|心衰|房颤|糖尿病|脑梗|中风|痴呆|阿尔茨海默|帕金森|骨质疏松|慢阻肺|痛风|前列腺|白内障|失眠/.test(name) ? 1 : 0,
    doc: {
      title: `疾病百科：${name}`,
      content: sections.slice(0, 1000),
      category,
      source: 'GitHub · QASystemOnMedicalKG 中文医学知识图谱',
      sourceType: 'dataset',
      authority: 2,
      sourceUrl: REPO_URL,
      tags: ['GitHub', 'QASystemOnMedicalKG', '中文医学图谱', name, ...zhTags].slice(0, 10)
    }
  };
}

async function ingestGithubMedicalKG({ maxItems = 450 } = {}) {
  const filePath = await ensureMedicalKgFile();
  const candidates = [];
  const input = fs.createReadStream(filePath, { encoding: 'utf8' });
  const lines = readline.createInterface({ input, crlfDelay: Infinity });

  for await (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const obj = JSON.parse(trimmed);
      const built = buildDiseaseEntry(obj);
      if (built) candidates.push(built);
    } catch (_) {
      // 跳过格式异常行
    }
  }

  candidates.sort((a, b) => (b.isCoreElderly - a.isCoreElderly) || (b.completeness - a.completeness));
  const selected = candidates.slice(0, maxItems).map((c) => c.doc);

  const stats = await bulkInsertKnowledge(Knowledge, selected, {
    batchSize: 200,
    sourcePrefix: 'ghkg'
  });
  return { name: 'GitHub QASystemOnMedicalKG', scannedCandidates: candidates.length, ...stats };
}

if (require.main === module) {
  const mongoUrl = process.env.MONGODB_URI || 'mongodb://localhost:27017/elderly_health_assistant';
  mongoose.connect(mongoUrl)
    .then(() => ingestGithubMedicalKG())
    .then((res) => {
      console.log('✅ GitHub MedicalKG 采集完成:', JSON.stringify(res));
      return mongoose.disconnect();
    })
    .catch((err) => {
      console.error('❌ GitHub MedicalKG 采集失败:', err);
      process.exit(1);
    });
}

module.exports = { ingestGithubMedicalKG };
