// Europe PMC 顶刊（Lancet / Nature / Cell / NEJM / JAMA / BMJ）老年健康循证文献采集脚本
const path = require('path');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const Knowledge = require('../models/Knowledge');
const {
  stripHtml,
  isCleanLanguage,
  extractBilingualTopicMeta,
  normalizeUrl,
  bulkInsertKnowledge
} = require('../services/corpusIngestionUtils');

const EPMC_API = 'https://www.ebi.ac.uk/europepmc/webservices/rest/search';
const JOURNAL_FILTER = [
  'JOURNAL:"Lancet"',
  'JOURNAL:"Lancet Public Health"',
  'JOURNAL:"Lancet Neurol"',
  'JOURNAL:"Lancet Healthy Longev"',
  'JOURNAL:"Nature"',
  'JOURNAL:"Nat Med"',
  'JOURNAL:"Nat Aging"',
  'JOURNAL:"Nat Commun"',
  'JOURNAL:"Cell"',
  'JOURNAL:"Cell Metab"',
  'JOURNAL:"N Engl J Med"',
  'JOURNAL:"JAMA"',
  'JOURNAL:"BMJ"'
].join(' OR ');

const TOPIC_QUERIES = [
  { name: 'dementia-cognition', filter: '(dementia OR alzheimer OR "cognitive decline") AND ("older adults" OR elderly OR aging)' },
  { name: 'cardiovascular-bp', filter: '(hypertension OR "heart failure" OR "atrial fibrillation" OR "blood pressure") AND ("older adults" OR elderly OR trial)' },
  { name: 'stroke-acute', filter: '(stroke OR cerebrovascular OR "myocardial infarction") AND ("older adults" OR elderly OR prevention)' },
  { name: 'diabetes-nutrition', filter: '("type 2 diabetes" OR glycemic OR "mediterranean diet" OR nutrition) AND ("older adults" OR elderly OR aging)' },
  { name: 'sarcopenia-bone-falls', filter: '(sarcopenia OR frailty OR osteoporosis OR fracture OR falls) AND ("older adults" OR elderly)' },
  { name: 'aging-microbiome', filter: '("biological aging" OR longevity OR "gut microbiome" OR "healthy aging") AND (human OR cohort OR adults)' },
  { name: 'sleep-mental-vaccine', filter: '(sleep OR depression OR vaccine OR "herpes zoster") AND ("older adults" OR elderly OR dementia)' },
  { name: 'copd-ckd-polypharmacy', filter: '(COPD OR "chronic kidney disease" OR polypharmacy OR deprescribing OR parkinson) AND ("older adults" OR elderly)' }
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function formatJournalMeta(rawTitle) {
  const t = String(rawTitle || '').trim();
  if (/lancet public health/i.test(t)) return { short: 'Lancet Public Health', zh: '柳叶刀·公共卫生' };
  if (/lancet neurol/i.test(t)) return { short: 'Lancet Neurology', zh: '柳叶刀·神经病学' };
  if (/lancet healthy longev/i.test(t)) return { short: 'Lancet Healthy Longevity', zh: '柳叶刀·健康长寿' };
  if (/lancet/i.test(t)) return { short: 'The Lancet', zh: '柳叶刀' };
  if (/nat med/i.test(t)) return { short: 'Nature Medicine', zh: '自然·医学' };
  if (/nat aging/i.test(t)) return { short: 'Nature Aging', zh: '自然·衰老' };
  if (/nat commun/i.test(t)) return { short: 'Nature Communications', zh: '自然·通讯' };
  if (/^nature$/i.test(t)) return { short: 'Nature', zh: '自然' };
  if (/cell metab/i.test(t)) return { short: 'Cell Metabolism', zh: '细胞·代谢' };
  if (/^cell$/i.test(t)) return { short: 'Cell', zh: '细胞' };
  if (/new england|n engl j med/i.test(t)) return { short: 'NEJM', zh: '新英格兰医学杂志' };
  if (/^jama$/i.test(t)) return { short: 'JAMA', zh: '美国医学会杂志' };
  if (/^bmj$/i.test(t)) return { short: 'BMJ', zh: '英国医学杂志' };
  return { short: t || 'Top Journal', zh: '国际顶刊' };
}

async function fetchTopicPage(topicCfg) {
  const fullQuery = `(${JOURNAL_FILTER}) AND (${topicCfg.filter}) AND HAS_ABSTRACT:Y AND PUB_YEAR:[2018 TO 2026] AND NOT ("COVID-19" OR "SARS-CoV-2")`;
  const params = new URLSearchParams({
    query: fullQuery,
    format: 'json',
    resultType: 'core',
    pageSize: '65',
    sort: 'CITED desc'
  });

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(`${EPMC_API}?${params.toString()}`, {
        headers: { 'User-Agent': 'elderly-health-assistant/1.0', Accept: 'application/json' },
        signal: AbortSignal.timeout(20000)
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      return json.resultList?.result || [];
    } catch (err) {
      if (attempt === 2) {
        console.warn(`[EPMC:${topicCfg.name}] 跳过: ${err.message}`);
        return [];
      }
      await sleep(500);
    }
  }
  return [];
}

async function ingestEuropePmc({ maxItems = 450 } = {}) {
  const collected = [];
  const seenDois = new Set();

  for (const cfg of TOPIC_QUERIES) {
    const results = await fetchTopicPage(cfg);
    for (const item of results) {
      if (collected.length >= maxItems) break;
      const doi = String(item.doi || '').trim();
      if (!doi) continue;
      const doiLower = doi.toLowerCase();
      if (seenDois.has(doiLower)) continue;

      const cleanTitle = stripHtml(item.title || '').replace(/\.$/, '');
      const cleanAbs = stripHtml(item.abstractText || '');
      if (!cleanTitle || cleanAbs.length < 150) continue;
      if (!isCleanLanguage(`${cleanTitle} ${cleanAbs}`)) continue;

      // 过滤纯模式生物实验，保留临床与人群队列研究
      if (/\b(mice|mouse|murine|drosophila|zebrafish|c\. elegans)\b/i.test(`${cleanTitle} ${cleanAbs}`)
        && !/\b(human|humans|patients?|older adults?|elderly|clinical|participants|cohort|trial)\b/i.test(`${cleanTitle} ${cleanAbs}`)) {
        continue;
      }

      seenDois.add(doiLower);
      const rawJournal = item.journalInfo?.journal?.title || item.journalTitle || '';
      const { short, zh } = formatJournalMeta(rawJournal);
      const pubYear = String(item.pubYear || item.journalInfo?.yearOfPublication || '2024');
      const citedByCount = Number(item.citedByCount) || 0;
      const sourceUrl = normalizeUrl(doi);
      const { zhTopic, zhTags, category } = extractBilingualTopicMeta(`${cleanTitle} ${cleanAbs}`);

      const title = `【${short} ${pubYear} · ${zhTopic}】${cleanTitle.slice(0, 88)}`;
      const content = [
        `【${zh}（${short}）${pubYear}年循证文献 · 被引 ${citedByCount} 次】主题：${zhTopic}；分类：${category}；DOI：${sourceUrl}；中文关键概念：${zhTags.join('、')}。`,
        `英文原题：${cleanTitle}`,
        `研究摘要：${cleanAbs.slice(0, 1200)}`
      ].join(' ');

      collected.push({
        title,
        content,
        category,
        source: `${short} (${pubYear}) · 被引 ${citedByCount}`,
        sourceType: 'guideline',
        authority: 2,
        sourceUrl,
        tags: [short, zh, '顶刊文献', ...zhTags]
      });
    }
    if (collected.length >= maxItems) break;
    await sleep(250);
  }

  const stats = await bulkInsertKnowledge(Knowledge, collected, {
    batchSize: 150,
    sourcePrefix: 'epmc'
  });
  return { name: 'Europe PMC 顶刊', ...stats };
}

if (require.main === module) {
  const mongoUrl = process.env.MONGODB_URI || 'mongodb://localhost:27017/elderly_health_assistant';
  mongoose.connect(mongoUrl)
    .then(() => ingestEuropePmc())
    .then((res) => {
      console.log('✅ Europe PMC 顶刊采集完成:', JSON.stringify(res));
      return mongoose.disconnect();
    })
    .catch((err) => {
      console.error('❌ Europe PMC 采集失败:', err);
      process.exit(1);
    });
}

module.exports = { ingestEuropePmc };
