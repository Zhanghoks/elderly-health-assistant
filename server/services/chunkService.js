// 文本分块与去重服务
//
// 分块策略：
//   - 按段落 → 句子的层级切分，避免截断语义
//   - chunkSize 以字符数近似 token（中文场景 1 字 ≈ 1 token 的保守近似）
//   - 支持 256 / 512 两档（匹配 bge 系列嵌入模型 512 token 输入上限）
//   - 相邻块保留 overlap 字符重叠，避免边界信息丢失
//
// 去重策略：
//   - 精确去重：规范化文本的 SHA-256 哈希
//   - 近似去重：词元集合的 Jaccard 相似度 > 0.85 判定为重复

const crypto = require('crypto');

// 清洗文本：压缩空白、去除页眉页脚式残留、统一换行
function cleanText(text) {
  return String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    // 去除常见的页码行（如 "- 3 -"、"第 3 页"）
    .replace(/^\s*[-–—]?\s*\d+\s*[-–—]?\s*$/gm, '')
    .replace(/^\s*第\s*\d+\s*页\s*$/gm, '')
    .trim();
}

// 把文本切为句子（中文句号/问号/叹号/分号为界）
function splitSentences(text) {
  return text
    .split(/(?<=[。！？；!?;])\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
}

// 分块：chunkSize 字符为目标块大小，overlap 为相邻块重叠字符数
function chunkText(text, { chunkSize = 256, overlap = 50 } = {}) {
  const cleaned = cleanText(text);
  if (!cleaned) return [];
  if (cleaned.length <= chunkSize) return [cleaned];

  const paragraphs = cleaned.split(/\n\n+/);
  const chunks = [];
  let current = '';

  const flush = () => {
    if (current.trim()) chunks.push(current.trim());
    current = '';
  };

  for (const para of paragraphs) {
    // 单段超长时按句子进一步切分
    if (para.length > chunkSize) {
      flush();
      let buf = '';
      for (const sentence of splitSentences(para)) {
        if (buf.length + sentence.length > chunkSize && buf) {
          chunks.push(buf.trim());
          // 保留重叠：取上一块末尾 overlap 字符
          buf = buf.slice(-overlap) + sentence;
        } else {
          buf += sentence;
        }
      }
      if (buf.trim()) chunks.push(buf.trim());
      continue;
    }

    if (current.length + para.length + 2 > chunkSize && current) {
      const tail = current.slice(-overlap);
      flush();
      current = tail + '\n\n' + para;
    } else {
      current += (current ? '\n\n' : '') + para;
    }
  }
  flush();
  return chunks;
}

// 规范化文本哈希（精确去重）
function contentHash(text) {
  const normalized = String(text || '').replace(/\s+/g, '').toLowerCase();
  return crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
}

// 词元集合（近似去重用，中文按 bigram）
function tokenSet(text) {
  const chars = String(text || '').replace(/\s+/g, '').match(/[一-龥a-z0-9]/g) || [];
  const set = new Set(chars);
  for (let i = 0; i < chars.length - 1; i++) {
    set.add(chars[i] + chars[i + 1]);
  }
  return set;
}

function jaccard(setA, setB) {
  if (!setA.size || !setB.size) return 0;
  let intersection = 0;
  for (const item of setA) {
    if (setB.has(item)) intersection++;
  }
  return intersection / (setA.size + setB.size - intersection);
}

// 在已有条目中查重：先哈希精确匹配，再 Jaccard > threshold 近似匹配
// 保留此实现用于小规模数据与回归测试；批量导入请使用 DedupIndex。
function isDuplicate(text, existing, { threshold = 0.85 } = {}) {
  const hash = contentHash(text);
  const tokens = tokenSet(text);

  for (const item of existing) {
    if (item.hash === hash) return true;
    if (item.tokenSet && jaccard(tokens, item.tokenSet) > threshold) return true;
  }
  return false;
}

// 构建去重索引条目（小规模兼容接口）
function makeDedupEntry(text) {
  return { hash: contentHash(text), tokenSet: tokenSet(text) };
}

function hashToken(text, seed = 2166136261) {
  let hash = seed;
  for (let i = 0; i < text.length; i++) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  }
  return hash >>> 0;
}

function sortedJaccard(setA, setB) {
  let i = 0;
  let j = 0;
  let intersection = 0;
  while (i < setA.length && j < setB.length) {
    if (setA[i] === setB[j]) {
      intersection++;
      i++;
      j++;
    } else if (setA[i] < setB[j]) {
      i++;
    } else {
      j++;
    }
  }
  return intersection / (setA.length + setB.length - intersection);
}

const LSH_BANDS = 12;
const LSH_ROWS = 4;
const LSH_PERMUTATIONS = LSH_BANDS * LSH_ROWS;
const HASH_PARAMS = (() => {
  let seed = 987654321;
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed;
  };
  return Array.from({ length: LSH_PERMUTATIONS }, () => ({
    a: next() | 1,
    b: next() | 1,
    c: next()
  }));
})();

/**
 * 面向十万级文档的去重索引。
 *
 * 精确重复使用 SHA-256；近似重复采用 12 band × 4 row 的 MinHash LSH
 * 生成高召回候选，再做长度过滤和精确 Jaccard 校验，不会把低相似文本误判为重复。
 * 对 Jaccard=0.85 的文本，至少共享一个分桶的理论概率约 99.986%。
 * 词元使用整数 ID 和 TypedArray，避免长期保存大量字符串 Set。
 */
class DedupIndex {
  constructor(texts = [], { threshold = 0.85 } = {}) {
    if (!(threshold > 0 && threshold < 1)) throw new Error('去重阈值必须在 0 和 1 之间');
    this.threshold = threshold;
    this.entries = [];
    this.exactHashes = new Set();
    this.bandIndex = new Map();
    this.tokenIds = new Map();
    this.tokenHashes1 = [];
    this.tokenHashes2 = [];
    for (const text of texts) this.add(text);
  }

  get size() {
    return this.entries.length;
  }

  _tokenId(token) {
    let id = this.tokenIds.get(token);
    if (id !== undefined) return id;
    id = this.tokenHashes1.length;
    this.tokenIds.set(token, id);
    this.tokenHashes1.push(hashToken(token));
    this.tokenHashes2.push(hashToken(token, 3335557771));
    return id;
  }

  _makeEntry(text) {
    const tokens = tokenSet(text);
    const ids = Array.from(tokens, (token) => this._tokenId(token));
    const signatures = new Uint32Array(LSH_PERMUTATIONS);
    signatures.fill(0xFFFFFFFF);

    for (const id of ids) {
      const hash1 = this.tokenHashes1[id];
      const hash2 = this.tokenHashes2[id];
      for (let p = 0; p < LSH_PERMUTATIONS; p++) {
        const params = HASH_PARAMS[p];
        const value = (
          Math.imul(params.a, hash1) + Math.imul(params.b, hash2) + params.c
        ) >>> 0;
        if (value < signatures[p]) signatures[p] = value;
      }
    }

    const bands = [];
    for (let band = 0; band < LSH_BANDS; band++) {
      let combined = 2166136261;
      const offset = band * LSH_ROWS;
      for (let row = 0; row < LSH_ROWS; row++) {
        combined = Math.imul(combined ^ signatures[offset + row], 16777619);
      }
      // band 与 32 位组合哈希共同构成 Number 范围内可精确表示的键。
      bands.push(band * 4294967296 + (combined >>> 0));
    }

    ids.sort((a, b) => a - b);
    return { hash: contentHash(text), tokens: Uint32Array.from(ids), bands };
  }

  _isDuplicateEntry(entry) {
    if (this.exactHashes.has(entry.hash)) return true;
    if (!entry.tokens.length) return false;

    const candidates = new Set();
    for (const band of entry.bands) {
      const postings = this.bandIndex.get(band);
      if (!postings) continue;
      for (const index of postings) candidates.add(index);
    }

    for (const index of candidates) {
      const other = this.entries[index];
      // Jaccard 的最大值是较短集合 / 较长集合，据此先排除不可能达标的候选。
      if (Math.min(entry.tokens.length, other.length) <= this.threshold * Math.max(entry.tokens.length, other.length)) {
        continue;
      }
      if (sortedJaccard(entry.tokens, other) > this.threshold) return true;
    }
    return false;
  }

  _addEntry(entry) {
    const index = this.entries.length;
    this.entries.push(entry.tokens);
    this.exactHashes.add(entry.hash);
    for (const band of entry.bands) {
      let postings = this.bandIndex.get(band);
      if (!postings) {
        postings = [];
        this.bandIndex.set(band, postings);
      }
      postings.push(index);
    }
  }

  isDuplicate(text) {
    return this._isDuplicateEntry(this._makeEntry(text));
  }

  add(text) {
    this._addEntry(this._makeEntry(text));
  }

  // 一次词元化同时完成检查和写入；返回 true 表示唯一且已加入索引。
  addIfUnique(text) {
    const entry = this._makeEntry(text);
    if (this._isDuplicateEntry(entry)) return false;
    this._addEntry(entry);
    return true;
  }
}

module.exports = {
  cleanText,
  chunkText,
  contentHash,
  isDuplicate,
  makeDedupEntry,
  DedupIndex
};
