// 第一层：Index 结构化索引路由服务
// 在进入向量/BM25 原文检索之前，先通过轻量目录索引定位专题范围、风险线索与检索意图。
const { ensureWikiReady, loadWikiIndex } = require('./llmWikiService');
const { tokenize, expandSafetyQuery } = require('./ragService');

const COLLOQUIAL_SYNONYMS = [
  [/老年痴呆|痴呆|糊涂|健忘|记性变差|老忘事/g, '认知障碍 记性差 记忆'],
  [/低压|高压|血压值/g, '血压 高血压'],
  [/忘吃|漏吃/g, '漏服'],
  [/卡住|卡喉/g, '噎食 海姆立克'],
  [/摔倒|摔跤|滑倒/g, '跌倒 平衡训练'],
  [/吃啥|吃什么/g, '饮食 食物'],
  [/睡不着|睡不好|多梦|早醒/g, '睡眠 失眠'],
  [/打.*疫苗|接种/g, '疫苗 打疫苗'],
  [/好几种药|多种药|几样药/g, '多重用药'],
  [/心慌|手抖|冒冷汗/g, '低血糖 血糖'],
  [/喝.*水|多少水|喝水/g, '饮水 喝水'],
  [/柳叶刀|lancet/gi, '柳叶刀 Lancet'],
  [/自然|nature/gi, '自然 Nature'],
  [/细胞|cell/gi, '细胞 Cell'],
  [/多少步|走.*步|步数|日行一万步/g, '每日步数 6000-8000步 散步'],
  [/代盐|低钠盐|富钾/g, '低钠盐 代盐 DECIDE-Salt 控盐'],
  [/肌少症|肌肉流失|衰弱|握力/g, '肌少症 老年衰弱 抗阻运动 蛋白质'],
  [/肠道菌群|益生菌|肠道微生态/g, '肠道菌群 膳食纤维 健康老龄化'],
  [/带状疱疹.*痴呆|带状疱疹疫苗/g, '带状疱疹疫苗 痴呆风险 疫苗'],
  [/睡几小时|睡多久|7小时/g, '7小时睡眠 睡眠时长 睡眠'],
  [/14项|预防痴呆|预防老年痴呆/g, '14项风险因素 痴呆预防 认知障碍'],
  [/房颤|心衰|心力衰竭|抗凝药|利伐沙班|阿哌沙班/g, '房颤 心力衰竭 冠心病 抗凝'],
  [/慢阻肺|老慢支|肺气肿|喘憋|噻托溴铵|吸入剂/g, '慢阻肺 COPD 呼吸康复 噻托溴铵'],
  [/痛风|高尿酸|肾病|肌酐|护肾|别嘌醇|非布司他/g, '慢性肾病 痛风 高尿酸 护肾'],
  [/帕金森|手抖|白内障|耳背|听力|前列腺|夜尿/g, '帕金森 白内障 听力 前列腺增生'],
  [/zenodo|nejm|jama|bmj/gi, 'Zenodo NEJM JAMA BMJ 顶刊']
];

function normalizeQuery(question) {
  let text = expandSafetyQuery(String(question || ''));
  for (const [pattern, replacement] of COLLOQUIAL_SYNONYMS) {
    if (pattern.test(text)) {
      text = `${text} ${replacement}`;
    }
  }
  return text;
}

let compiledIndexCache = { indexRef: null, updatedAt: null, entries: [] };

function getCompiledEntries(index) {
  const pages = index?.pages || [];
  if (
    compiledIndexCache.indexRef === index &&
    compiledIndexCache.updatedAt === (index?.updatedAt || null) &&
    compiledIndexCache.entries.length === pages.length
  ) {
    return compiledIndexCache.entries;
  }

  const entries = pages.map((entry) => {
    const seenMeta = new Set();
    const metaTermsLower = [];
    const pushMeta = (list, weight) => {
      for (const term of list || []) {
        const lower = String(term || '').toLowerCase();
        if (!lower || seenMeta.has(lower)) continue;
        seenMeta.add(lower);
        metaTermsLower.push({ term, lower, weight });
      }
    };
    pushMeta(entry.keywords, 3.0);
    pushMeta(entry.drugs, 3.5);
    pushMeta(entry.symptoms, 2.5);

    return {
      entry,
      aliasesLower: (entry.aliases || []).map((a) => ({ raw: a, lower: String(a).toLowerCase() })).filter((a) => a.lower),
      metaTermsLower,
      titleTokens: new Set(tokenize(`${entry.title} ${entry.category}`)),
      summaryTokens: new Set(tokenize(entry.summary)),
      categoryPrefix: entry.category ? entry.category.slice(0, 2).toLowerCase() : ''
    };
  });

  compiledIndexCache = {
    indexRef: index,
    updatedAt: index?.updatedAt || null,
    entries
  };
  return entries;
}

function scoreWikiEntry(compiled, normalizedQuery, queryTokens, riskLevel) {
  const entry = compiled.entry || compiled;
  const aliasesLower = compiled.aliasesLower || (entry.aliases || []).map((a) => ({ raw: a, lower: String(a).toLowerCase() }));
  const metaTermsLower = compiled.metaTermsLower || [];
  const titleTokens = compiled.titleTokens || new Set(tokenize(`${entry.title} ${entry.category}`));
  const summaryTokens = compiled.summaryTokens || new Set(tokenize(entry.summary));
  const categoryPrefix = compiled.categoryPrefix ?? (entry.category ? entry.category.slice(0, 2).toLowerCase() : '');

  let score = 0;
  const matchedTerms = [];
  const qLower = normalizedQuery.toLowerCase();

  // 1. 别名精确命中（最强主题信号）
  let aliasHits = 0;
  for (const alias of aliasesLower) {
    if (alias.lower && qLower.includes(alias.lower)) {
      score += 5.5;
      aliasHits += 1;
      matchedTerms.push(alias.raw);
      if (aliasHits >= 3) break;
    }
  }

  // 2. 关键词 / 药物 / 症状命中
  for (const { term, lower, weight } of metaTermsLower) {
    if (qLower.includes(lower)) {
      score += weight;
      matchedTerms.push(term);
    }
  }

  // 3. 标题与摘要 token 重叠度（覆盖未被别名枚举的问法）
  let titleOverlap = 0;
  let summaryOverlap = 0;
  for (const token of queryTokens) {
    if (token.length >= 2 && titleTokens.has(token)) titleOverlap += 1;
    else if (token.length >= 2 && summaryTokens.has(token)) summaryOverlap += 1;
  }
  score += Math.min(titleOverlap * 2.0, 6.0);
  score += Math.min(summaryOverlap * 0.8, 3.2);

  // 4. 风险等级对齐（急症问题优先路由到急救专题）
  if (riskLevel === 'emergency' && entry.riskLevel === 'emergency') {
    score += 4.5;
  } else if (riskLevel === 'high' && entry.riskLevel === 'high') {
    score += 2.0;
  }

  // 5. 分类名直接命中
  if (categoryPrefix && qLower.includes(categoryPrefix)) {
    score += 1.5;
  }

  const uniqueMatched = [...new Set(matchedTerms)].slice(0, 6);
  const confidence = Math.round(Math.min(1, score / 14) * 100) / 100;

  return {
    slug: entry.slug,
    title: entry.title,
    category: entry.category,
    summary: entry.summary,
    riskLevel: entry.riskLevel,
    authority: entry.authority,
    sourceCount: entry.sourceCount,
    sourceTitles: entry.sourceTitles || [],
    related: entry.related || [],
    score: Math.round(score * 100) / 100,
    confidence,
    matchedTerms: uniqueMatched
  };
}

async function routeByIndex(question, { riskLevel = 'normal', maxPages = 3 } = {}) {
  const startedAt = performance.now();
  const index = loadWikiIndex() || await ensureWikiReady();
  const normalizedQuery = normalizeQuery(question);
  const queryTokens = [...new Set(tokenize(normalizedQuery))];
  const compiledEntries = getCompiledEntries(index);

  const ranked = compiledEntries
    .map((compiled) => scoreWikiEntry(compiled, normalizedQuery, queryTokens, riskLevel))
    .filter((item) => item.score >= 2.0)
    .sort((a, b) => b.score - a.score)
    .slice(0, maxPages);

  const topHit = ranked[0] || null;
  const topConfidence = topHit ? topHit.confidence : 0;

  let routeDecision = 'rag_fallback';
  let reason = '问题未命中明确的专题百科索引，交由第三层 RAG 全库检索原始知识';

  if (topHit && topConfidence >= 0.45) {
    if (riskLevel === 'emergency' || riskLevel === 'high') {
      routeDecision = 'wiki_plus_rag';
      reason = `命中专题《${topHit.title}》（置信度 ${Math.round(topConfidence * 100)}%），因属${riskLevel === 'emergency' ? '急症急救' : '高危用药'}场景，路由进入第二层 Wiki 并准备下钻第三层 RAG 核验原文`;
    } else {
      routeDecision = 'wiki_direct';
      reason = `命中专题《${topHit.title}》（置信度 ${Math.round(topConfidence * 100)}%），优先进入第二层 LLM Wiki 研读`;
    }
  } else if (topHit) {
    routeDecision = 'wiki_plus_rag';
    reason = `弱命中专题《${topHit.title}》（置信度 ${Math.round(topConfidence * 100)}%），将结合第二层 Wiki 与第三层 RAG 共同检索`;
  }

  return {
    durationMs: Math.round((performance.now() - startedAt) * 10) / 10,
    totalIndexedPages: index?.pages?.length || 0,
    normalizedQuery,
    queryTokens,
    topConfidence,
    routeDecision,
    reason,
    hits: ranked,
    suggestedCategories: [...new Set(ranked.map((item) => item.category))],
    suggestedSourceTitles: [...new Set(ranked.flatMap((item) => item.sourceTitles || []))]
  };
}

module.exports = {
  routeByIndex,
  normalizeQuery
};
