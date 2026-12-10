// 外部多源医学语料清洗、双语主题提取与幂等批量入库工具
const { contentHash } = require('./chunkService');
const { assessRisk } = require('./riskService');

const VALID_CATEGORIES = [
  '慢病管理',
  '用药安全',
  '饮食营养',
  '运动指导',
  '骨骼健康',
  '急救常识',
  '预防保健',
  '心理健康'
];

function stripHtml(text) {
  return String(text || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

// 过滤乱码、过短或非中英文主体文献（如俄语/阿拉伯语等占比过高）
function isCleanLanguage(text) {
  const cleaned = stripHtml(text);
  const compact = cleaned.replace(/\s+/g, '');
  if (compact.length < 80) return false;
  const foreignChars = compact.match(/[\u0400-\u04FF\u0600-\u06FF\u0590-\u05FF\u0E00-\u0E7F]/g) || [];
  if (foreignChars.length / compact.length > 0.15) return false;
  const meaningful = compact.match(/[A-Za-z\u4E00-\u9FFF0-9]/g) || [];
  return meaningful.length / compact.length >= 0.55;
}

const TOPIC_RULES = [
  {
    pattern: /herpes zoster|shingles|带状疱疹/i,
    zhTopic: '带状疱疹与痴呆预防',
    zhTags: ['带状疱疹', '疫苗接种', '神经保护'],
    category: '预防保健'
  },
  {
    pattern: /dementia|alzheimer|cognitive decline|mild cognitive|认知障碍|痴呆|阿尔茨海默|记忆力/i,
    zhTopic: '痴呆预防与认知健康',
    zhTags: ['痴呆预防', '阿尔茨海默病', '认知健康'],
    category: '心理健康'
  },
  {
    pattern: /parkinson|帕金森|震颤|手抖/i,
    zhTopic: '帕金森病与运动神经照护',
    zhTags: ['帕金森病', '神经退行性疾病', '康复照护'],
    category: '慢病管理'
  },
  {
    pattern: /atrial fibrillation|heart failure|coronary|angina|myocardial|心衰|心力衰竭|房颤|心律失常|冠心病|心绞痛|心肌梗死/i,
    zhTopic: '冠心病房颤与心衰管理',
    zhTags: ['心血管疾病', '房颤', '心力衰竭', '冠心病'],
    category: '慢病管理'
  },
  {
    pattern: /stroke|cerebrovascular|脑卒中|脑梗|中风|脑出血/i,
    zhTopic: '脑卒中防治与急救',
    zhTags: ['脑卒中', '中风防治', '脑血管'],
    category: '急救常识'
  },
  {
    pattern: /hypertension|blood pressure|antihypertensive|salt substitute|potassium-enriched|高血压|血压|降压|代盐/i,
    zhTopic: '高血压与血管调控',
    zhTags: ['高血压', '血压管理', '低钠减盐'],
    category: '慢病管理'
  },
  {
    pattern: /diabetes|glycemic|insulin|metformin|empagliflozin|dapagliflozin|糖尿病|血糖|降糖/i,
    zhTopic: '糖尿病与血糖代谢',
    zhTags: ['糖尿病', '血糖控制', '代谢健康'],
    category: '慢病管理'
  },
  {
    pattern: /copd|chronic obstructive|asthma|bronchitis|pneumonia|respiratory|慢阻肺|肺气肿|支气管炎|呼吸|肺炎/i,
    zhTopic: '慢阻肺与老年呼吸防护',
    zhTags: ['慢阻肺', '呼吸康复', '肺部健康'],
    category: '慢病管理'
  },
  {
    pattern: /chronic kidney|renal|gout|hyperuricemia|uric acid|肾病|肾功能|痛风|高尿酸|肌酐/i,
    zhTopic: '慢性肾病与痛风护肾',
    zhTags: ['慢性肾病', '痛风', '高尿酸血症'],
    category: '慢病管理'
  },
  {
    pattern: /sarcopenia|muscle mass|muscle strength|frailty|肌少症|衰弱|握力|肌肉减少/i,
    zhTopic: '肌少症与老年衰弱干预',
    zhTags: ['肌少症', '老年衰弱', '肌肉健康'],
    category: '运动指导'
  },
  {
    pattern: /osteoporosis|bone mineral|fracture|calcium|vitamin d|fall prevention|falls|骨质疏松|骨折|骨密度|补钙|跌倒|关节炎/i,
    zhTopic: '骨质疏松与跌倒预防',
    zhTags: ['骨质疏松', '防跌倒', '骨骼健康'],
    category: '骨骼健康'
  },
  {
    pattern: /polypharmacy|deprescribing|medication adherence|drug interaction|potentially inappropriate|statin|warfarin|aspirin|rivaroxaban|多重用药|处方精简|用药安全|相互作用|抗凝|降压药/i,
    zhTopic: '老年多重用药与安全',
    zhTags: ['多重用药', '用药安全', '处方精简'],
    category: '用药安全'
  },
  {
    pattern: /nutrition|dietary|mediterranean|protein intake|malnutrition|饮食|营养|蛋白质|膳食纤维|饮水|控盐/i,
    zhTopic: '老年膳食营养与慢病饮食',
    zhTags: ['老年营养', '膳食模式', '蛋白质'],
    category: '饮食营养'
  },
  {
    pattern: /physical activity|exercise|daily steps|walking|aerobic|resistance training|运动|步数|抗阻|太极|康复训练/i,
    zhTopic: '老年科学运动与步数建议',
    zhTags: ['科学运动', '日常步数', '抗阻训练'],
    category: '运动指导'
  },
  {
    pattern: /sleep|insomnia|depression|anxiety|loneliness|mental health|失眠|睡眠|抑郁|焦虑|孤独/i,
    zhTopic: '老年睡眠节律与心理健康',
    zhTags: ['睡眠健康', '心理关怀', '情绪管理'],
    category: '心理健康'
  },
  {
    pattern: /gut microbiome|microbiota|biological aging|hallmarks of aging|longevity|healthspan|衰老标志|肠道菌群|健康老龄|长寿/i,
    zhTopic: '衰老生物学与肠道菌群',
    zhTags: ['健康老龄化', '肠道菌群', '衰老机制'],
    category: '预防保健'
  },
  {
    pattern: /cataract|glaucoma|hearing loss|prostate|bph|urinary|vaccine|immunization|screening|白内障|青光眼|听力|前列腺|体检|疫苗/i,
    zhTopic: '老年感官保护与预防保健',
    zhTags: ['预防保健', '视听健康', '前列腺健康'],
    category: '预防保健'
  }
];

function classifyGeriatricCategory(text) {
  const t = String(text || '');
  if (/脑卒中|中风|心肌梗死|心梗|急救|120|窒息|昏迷|大出血|stroke|cardiac arrest|emergency/i.test(t)) {
    // 仅纯急救/急性事件归入急救常识；常规血压/长寿队列不误入
    if (/急救|120|窒息|昏迷|急性|rapid recognition|emergency/i.test(t)) return '急救常识';
  }
  if (/多重用药|处方精简|用药安全|副作用|不良反应|相互作用|polypharmacy|deprescribing|inappropriate medication/i.test(t)) {
    return '用药安全';
  }
  if (/骨质疏松|骨密度|骨折|跌倒|补钙|维生素d|osteoporosis|fracture|bone mineral|falls/i.test(t)) {
    return '骨骼健康';
  }
  if (/痴呆|阿尔茨海默|认知|失眠|睡眠|抑郁|焦虑|孤独|dementia|alzheimer|cognitive|sleep|insomnia|depression/i.test(t)) {
    return '心理健康';
  }
  if (/肌少症|步数|运动|太极|抗阻|walking|daily steps|exercise|physical activity|sarcopenia/i.test(t)) {
    return '运动指导';
  }
  if (/饮食|营养|蛋白质|膳食|补水|地中海饮食|mediterranean|nutrition|dietary|malnutrition|protein/i.test(t)) {
    return '饮食营养';
  }
  if (/高血压|糖尿病|冠心病|房颤|心衰|慢阻肺|肾病|痛风|帕金森|高血压|血压|血糖|hypertension|diabetes|heart failure|atrial fibrillation|copd|kidney|gout|parkinson|stroke/i.test(t)) {
    return '慢病管理';
  }
  for (const rule of TOPIC_RULES) {
    if (rule.pattern.test(t)) return rule.category;
  }
  return '预防保健';
}

function extractBilingualTopicMeta(text) {
  const t = String(text || '');
  const matchedRules = TOPIC_RULES.filter((r) => r.pattern.test(t));
  const primary = matchedRules[0];
  const zhTags = [...new Set(matchedRules.slice(0, 3).flatMap((r) => r.zhTags))];
  const category = classifyGeriatricCategory(t);
  return {
    zhTopic: primary ? primary.zhTopic : '老年健康与慢病循证研究',
    zhTags: zhTags.length ? zhTags : ['老年健康', '循证研究'],
    category: VALID_CATEGORIES.includes(category) ? category : '预防保健'
  };
}

function normalizeUrl(url) {
  const raw = String(url || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  if (/^10\.\d{4,9}\//.test(raw)) return `https://doi.org/${raw}`;
  return '';
}

function prepareKnowledgeDoc(raw, { sourcePrefix = 'ext' } = {}) {
  const title = stripHtml(raw.title || '').slice(0, 140);
  const content = stripHtml(raw.content || '').slice(0, 2000);
  if (!title || content.length < 40) return null;

  const hash = contentHash(content);
  const cleanPrefix = String(sourcePrefix || 'ext').replace(/[^a-z0-9_-]/gi, '').toLowerCase() || 'ext';
  const category = VALID_CATEGORIES.includes(raw.category)
    ? raw.category
    : classifyGeriatricCategory(`${title} ${content}`);
  const authority = Math.min(3, Math.max(1, Number(raw.authority) || 1));
  const sourceType = ['official', 'guideline', 'dataset', 'drug', 'custom'].includes(raw.sourceType)
    ? raw.sourceType
    : 'dataset';
  const riskLevel = raw.riskLevel || assessRisk(`${title} ${content}`).riskLevel;
  const sourceUrl = normalizeUrl(raw.sourceUrl);
  const tags = [...new Set((raw.tags || []).map((t) => String(t || '').trim()).filter(Boolean))].slice(0, 10);

  return {
    title,
    content,
    category,
    source: String(raw.source || '').trim().slice(0, 160),
    sourceType,
    sourceUrl,
    authority,
    riskLevel,
    tags,
    contentHash: hash,
    knowledgeKey: raw.knowledgeKey || `ext-${cleanPrefix}-${hash.slice(0, 20)}`,
    version: 1,
    status: 'published',
    reviewStatus: 'unreviewed',
    effectiveAt: new Date(),
    embeddingSyncStatus: 'pending',
    governanceSchemaVersion: 1,
    chunkIndex: Number.isFinite(raw.chunkIndex) ? raw.chunkIndex : 0
  };
}

async function bulkInsertKnowledge(KnowledgeModel, rawDocs, { batchSize = 200, sourcePrefix = 'ext' } = {}) {
  const existingDocs = await KnowledgeModel.find(
    {},
    { contentHash: 1, sourceUrl: 1, knowledgeKey: 1, title: 1 }
  ).lean();

  const seenHashes = new Set();
  const seenUrls = new Set();
  const seenKeys = new Set();
  const seenTitles = new Set();

  for (const doc of existingDocs) {
    if (doc.contentHash) seenHashes.add(doc.contentHash);
    if (doc.knowledgeKey) seenKeys.add(doc.knowledgeKey);
    if (doc.title) seenTitles.add(doc.title);
    // 同 DOI 文献不重复入库；GitHub 仓库主页 URL 允许对应多条不同疾病/问答词条
    if (doc.sourceUrl && (/doi\.org\//i.test(doc.sourceUrl) || /zenodo\.org\/records\//i.test(doc.sourceUrl))) {
      seenUrls.add(doc.sourceUrl.toLowerCase());
    }
  }

  const prepared = [];
  let skippedDup = 0;

  for (const raw of rawDocs) {
    const doc = prepareKnowledgeDoc(raw, { sourcePrefix });
    if (!doc) continue;

    const urlKey = doc.sourceUrl && (/doi\.org\//i.test(doc.sourceUrl) || /zenodo\.org\/records\//i.test(doc.sourceUrl))
      ? doc.sourceUrl.toLowerCase()
      : '';

    if (
      seenHashes.has(doc.contentHash) ||
      seenKeys.has(doc.knowledgeKey) ||
      seenTitles.has(doc.title) ||
      (urlKey && seenUrls.has(urlKey))
    ) {
      skippedDup++;
      continue;
    }

    seenHashes.add(doc.contentHash);
    seenKeys.add(doc.knowledgeKey);
    seenTitles.add(doc.title);
    if (urlKey) seenUrls.add(urlKey);
    prepared.push(doc);
  }

  let inserted = 0;
  for (let i = 0; i < prepared.length; i += batchSize) {
    const batch = prepared.slice(i, i + batchSize);
    try {
      const res = await KnowledgeModel.insertMany(batch, { ordered: false });
      inserted += res.length;
    } catch (err) {
      if (err && (err.code === 11000 || err.name === 'MongoBulkWriteError')) {
        const okCount = err.insertedDocs?.length ?? err.result?.insertedCount ?? 0;
        inserted += okCount;
        skippedDup += Math.max(0, batch.length - okCount);
      } else {
        throw err;
      }
    }
  }

  const totalInDb = await KnowledgeModel.countDocuments({ status: 'published' });
  return {
    candidates: rawDocs.length,
    prepared: prepared.length,
    inserted,
    skippedDup,
    totalInDb
  };
}

module.exports = {
  VALID_CATEGORIES,
  stripHtml,
  isCleanLanguage,
  classifyGeriatricCategory,
  extractBilingualTopicMeta,
  normalizeUrl,
  prepareKnowledgeDoc,
  bulkInsertKnowledge
};
