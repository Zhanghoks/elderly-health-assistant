// 纯向量检索：BGE 查询向量与库内归一化文档向量计算余弦相似度。
// 首版只检索已经生成向量的条目；未向量化的社区问答不会被假装纳入向量结果。
const Knowledge = require('../models/Knowledge');
const embeddingService = require('./embeddingService');

const MODEL_NAME = 'BAAI/bge-large-zh-v1.5';
const CACHE_TTL = 60 * 1000;
let cache = { docs: null, loadedAt: 0 };
let loadingPromise = null;

function cosineSimilarity(a, b) {
  let score = 0;
  for (let i = 0; i < a.length; i++) score += a[i] * b[i];
  return score;
}

async function loadVectorDocs() {
  const now = Date.now();
  if (cache.docs && now - cache.loadedAt < CACHE_TTL) return cache.docs;
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    const docs = await Knowledge.find({
      status: 'published',
      embeddingModel: MODEL_NAME,
      embeddingDimensions: 1024,
      $or: [
        // 新版必须满足向量与当前正文哈希一致；存量 46 条在迁移前按 legacy 保留。
        { embeddingSyncStatus: 'ready', $expr: { $eq: ['$embeddingContentHash', '$contentHash'] } },
        { embeddingSyncStatus: { $exists: false } }
      ]
    })
      .select('+embedding')
      .lean();
    cache = { docs, loadedAt: Date.now() };
    return docs;
  })();
  try {
    return await loadingPromise;
  } finally {
    loadingPromise = null;
  }
}

async function vectorSearch(question, { topK = 20, topN = topK, documentFilter = null } = {}) {
  const [docs, queryVector] = await Promise.all([loadVectorDocs(), embeddingService.embedQuery(question)]);
  if (!docs.length) throw new Error('知识库尚无 bge-large-zh-v1.5 有效向量，请先运行批量向量化');

  return docs
    .filter((doc) => !documentFilter || documentFilter(doc))
    .map((doc) => ({ doc, similarity: cosineSimilarity(queryVector, doc.embedding) }))
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, topK)
    .map(({ doc, similarity }) => {
      const { embedding, ...plainDoc } = doc;
      return { ...plainDoc, score: similarity, vectorScore: similarity };
    })
    .slice(0, topN);
}

function invalidateVectorCache() {
  cache = { docs: null, loadedAt: 0 };
  loadingPromise = null;
}

module.exports = { vectorSearch, invalidateVectorCache, MODEL_NAME };
