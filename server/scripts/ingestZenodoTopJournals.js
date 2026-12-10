// Zenodo 顶刊关联文献与老年健康开放临床数据集采集入库脚本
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

const ZENODO_API = 'https://zenodo.org/api/records';
const HEADERS = {
  'User-Agent': 'elderly-health-assistant/1.0',
  Accept: 'application/json'
};

const ZENODO_QUERIES = [
  {
    name: 'top-journal-linked',
    q: '(journal.title:("Lancet" OR "Nature" OR "Nature Medicine" OR "Nature Aging" OR "Nature Communications" OR "Cell" OR "Cell Metabolism" OR "BMJ" OR "JAMA" OR "New England Journal of Medicine") OR related.identifier:("10.1038/" OR "10.1016/S0140-6736" OR "10.1016/j.cell" OR "10.1136/bmj" OR "10.1001/jama")) AND (aging OR ageing OR elderly OR "older adults" OR dementia OR alzheimer OR hypertension OR diabetes OR frailty OR sarcopenia OR osteoporosis OR stroke OR cardiovascular OR sleep OR longevity)',
    type: '',
    sort: 'bestmatch',
    pages: 4,
    size: 25,
    preferGuideline: true
  },
  {
    name: 'elderly-publications',
    q: '(elderly OR "older adults" OR geriatrics) AND (dementia OR hypertension OR frailty OR sarcopenia OR polypharmacy OR nutrition OR sleep OR cardiovascular) AND NOT covid',
    type: 'publication',
    sort: 'bestmatch',
    pages: 4,
    size: 25,
    preferGuideline: false
  },
  {
    name: 'elderly-datasets',
    q: '(elderly OR "older adults" OR geriatrics) AND (dementia OR hypertension OR frailty OR sarcopenia OR polypharmacy OR nutrition OR sleep OR cardiovascular) AND NOT covid',
    type: 'dataset',
    sort: 'bestmatch',
    pages: 4,
    size: 25,
    preferGuideline: false
  }
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchZenodoPage(queryCfg, page) {
  const params = new URLSearchParams({
    q: queryCfg.q,
    size: String(queryCfg.size),
    page: String(page),
    sort: queryCfg.sort
  });
  if (queryCfg.type) params.set('type', queryCfg.type);

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(`${ZENODO_API}?${params.toString()}`, {
        headers: HEADERS,
        signal: AbortSignal.timeout(20000)
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      return json.hits?.hits || [];
    } catch (err) {
      if (attempt === 2) {
        console.warn(`[Zenodo:${queryCfg.name} p${page}] 跳过: ${err.message}`);
        return [];
      }
      await sleep(600);
    }
  }
  return [];
}

function isHumanGeriatricRelevant(title, desc) {
  const combined = `${title} ${desc}`;
  if (!isCleanLanguage(combined)) return false;
  if (!/(elderly|older adults?|aging|ageing|geriatric|dementia|alzheimer|hypertension|diabetes|frailty|sarcopenia|osteoporosis|stroke|cardiovascular|heart failure|atrial fibrillation|polypharmacy|longevity|sleep|cognitive|parkinson|copd|renal)/i.test(combined)) {
    return false;
  }
  // 排除纯小鼠/果蝇/酵母等非临床基础模式生物研究
  if (/\b(mice|mouse|murine|rats|zebrafish|drosophila|c\. elegans|yeast|cell line|xenograft)\b/i.test(combined)
    && !/\b(human|humans|patients?|older adults?|elderly|cohort|clinical trial|participants)\b/i.test(combined)) {
    return false;
  }
  return true;
}

async function ingestZenodo({ maxItems = 240 } = {}) {
  const collected = [];
  const seenIds = new Set();

  for (const cfg of ZENODO_QUERIES) {
    for (let page = 1; page <= cfg.pages; page++) {
      const hits = await fetchZenodoPage(cfg, page);
      for (const hit of hits) {
        if (collected.length >= maxItems) break;
        if (!hit?.id || seenIds.has(hit.id)) continue;

        const meta = hit.metadata || {};
        const cleanTitle = stripHtml(meta.title || '');
        const cleanDesc = stripHtml(meta.description || '');
        if (!cleanTitle || cleanDesc.length < 120) continue;
        if (!isHumanGeriatricRelevant(cleanTitle, cleanDesc)) continue;

        seenIds.add(hit.id);
        const year = String(meta.publication_date || '').slice(0, 4) || '2024';
        const journal = stripHtml(meta.journal?.title || '');
        const resourceType = meta.resource_type?.type || cfg.type || 'publication';
        const isTopJournal = /(lancet|nature|cell|nejm|new england journal|jama|bmj)/i.test(
          `${journal} ${JSON.stringify(meta.related_identifiers || [])}`
        );

        const { zhTopic, zhTags, category } = extractBilingualTopicMeta(`${cleanTitle} ${cleanDesc}`);
        const sourceLabel = journal
          ? `Zenodo · ${journal} (${year})`
          : `Zenodo · ${resourceType === 'dataset' ? 'Open Dataset' : 'Open Research'} (${year})`;
        const journalOrType = journal ? journal.slice(0, 28) : (resourceType === 'dataset' ? '开放数据集' : '开放论文');
        const sourceUrl = normalizeUrl(hit.doi) || `https://zenodo.org/records/${hit.id}`;

        const title = `【Zenodo · ${journalOrType} ${year} · ${zhTopic}】${cleanTitle.slice(0, 82)}`;
        const content = [
          `【Zenodo 循证研究摘要】主题：${zhTopic}；分类：${category}；来源：${sourceLabel}；链接/DOI：${sourceUrl}；中文检索词：${zhTags.join('、')}。`,
          `原文标题：${cleanTitle}`,
          `研究与数据摘要：${cleanDesc.slice(0, 1200)}`
        ].join(' ');

        collected.push({
          title,
          content,
          category,
          source: sourceLabel,
          sourceType: (cfg.preferGuideline || isTopJournal) ? 'guideline' : 'dataset',
          authority: 2,
          sourceUrl,
          tags: ['Zenodo', journal || resourceType, ...zhTags]
        });
      }
      if (collected.length >= maxItems) break;
      await sleep(300);
    }
    if (collected.length >= maxItems) break;
  }

  const stats = await bulkInsertKnowledge(Knowledge, collected, {
    batchSize: 150,
    sourcePrefix: 'zenodo'
  });
  return { name: 'Zenodo', ...stats };
}

if (require.main === module) {
  const mongoUrl = process.env.MONGODB_URI || 'mongodb://localhost:27017/elderly_health_assistant';
  mongoose.connect(mongoUrl)
    .then(() => ingestZenodo())
    .then((res) => {
      console.log('✅ Zenodo 采集完成:', JSON.stringify(res));
      return mongoose.disconnect();
    })
    .catch((err) => {
      console.error('❌ Zenodo 采集失败:', err);
      process.exit(1);
    });
}

module.exports = { ingestZenodo };
