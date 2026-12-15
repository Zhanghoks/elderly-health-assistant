// 批量文档导入管道：清洗 → 分块 → 去重 → 风险标注 → 批量入库
//
// 用法：
//   node scripts/importDocuments.js --dir=data/import --chunk=256 --source-type=official --authority=3
//   node scripts/importDocuments.js --dir=data/cmedqa --profile=cmedqa --source-type=dataset --authority=1
//   node scripts/importDocuments.js --dir=data/cmedqa/cMedQA2-master --profile=cmedqa --source-type=dataset --authority=1
//   node scripts/importDocuments.js --dir=data/import --dry-run   # 只统计不入库
//
// 参数：
//   --dir          源文件目录（支持 .txt / .md；CMedQA2 原始目录自动读取 question.csv + answer.csv）
//   --chunk        分块大小：256（默认）/ 512（匹配嵌入模型输入上限）
//   --profile      数据源配置：cmedqa 时启用高危/开药样本过滤
//   --source-type  official / guideline / dataset / drug / custom
//   --authority    权威级别 1-3（默认 1）
//   --category     统一分类（默认 预防保健）
//   --limit        最多读取多少条原始样本（用于小批量验证，默认不限）
//   --batch-size   每批写库条数（默认 500）
//   --dry-run      试运行，只输出统计不写数据库，也不加载线上库存

const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const Knowledge = require('../models/Knowledge');
const { assessRisk, shouldExcludeCMedQA } = require('../services/riskService');
const { chunkText, contentHash, DedupIndex } = require('../services/chunkService');
const { readCMedQAPairs } = require('../services/cmedqaService');
const { initialGovernance, record } = require('../services/knowledgeGovernanceService');
const { HIGH_RISK_SOURCE_TYPES, validateQualityMetadata, toDate } = require('../services/knowledgeQualityService');

// ---------- 参数解析 ----------
function parseArgs() {
  const args = process.argv.slice(2);
  const get = (name, def) => {
    const hit = args.find((a) => a.startsWith(`--${name}=`));
    return hit ? hit.slice(name.length + 3) : def;
  };
  const positiveInt = (name, def) => {
    const value = parseInt(get(name, String(def)), 10);
    if (!Number.isFinite(value) || value <= 0) throw new Error(`--${name} 必须是正整数`);
    return value;
  };
  const limitValue = get('limit', '');
  return {
    dir: get('dir', 'data/import'),
    chunkSize: positiveInt('chunk', 256),
    profile: get('profile', ''),
    sourceType: get('source-type', 'custom'),
    sourcePublisher: get('publisher', ''),
    sourcePublishedAt: get('source-date', ''),
    applicableScope: get('applicable-scope', ''),
    sourceUrl: get('source-url', ''),
    nextReviewAt: get('next-review', ''),
    authority: positiveInt('authority', 1),
    category: get('category', '预防保健'),
    limit: limitValue ? positiveInt('limit', 1) : Infinity,
    batchSize: positiveInt('batch-size', 500),
    dryRun: args.includes('--dry-run')
  };
}

// ---------- 主流程 ----------
async function main() {
  const opts = parseArgs();
  const startedAt = Date.now();
  const dirPath = path.join(__dirname, '..', opts.dir);

  if (!fs.existsSync(dirPath)) {
    console.error(`❌ 目录不存在: ${dirPath}`);
    console.error('请把官方文档（txt/md）或 CMedQA2 原始 CSV 放入该目录后重试');
    process.exit(1);
  }

  const isFullCMedQA = opts.profile === 'cmedqa'
    && fs.existsSync(path.join(dirPath, 'question.csv'))
    && fs.existsSync(path.join(dirPath, 'answer.csv'));
  const effectiveSourceType = opts.profile === 'cmedqa' ? 'community_qa' : opts.sourceType;
  const importMetadata = {
    sourceType: effectiveSourceType,
    sourcePublisher: opts.profile === 'cmedqa' ? 'CMedQA2 社区问答' : opts.sourcePublisher,
    sourcePublishedAt: opts.sourcePublishedAt,
    applicableScope: opts.profile === 'cmedqa'
      ? '网友经验分享，仅用于口语化问法参考，不作为医疗建议'
      : opts.applicableScope,
    sourceUrl: opts.sourceUrl,
    nextReviewAt: opts.nextReviewAt
  };
  if (effectiveSourceType !== 'community_qa' && HIGH_RISK_SOURCE_TYPES.has(effectiveSourceType)) {
    const issues = validateQualityMetadata({
      ...importMetadata,
      source: '批量导入',
      sourcePublishedAt: toDate(opts.sourcePublishedAt),
      nextReviewAt: toDate(opts.nextReviewAt)
    });
    if (issues.length) {
      console.error(`❌ 权威来源批量导入前需要完整来源元数据：${issues.join('；')}`);
      console.error('请补充 --publisher、--source-date、--applicable-scope、--next-review、--source-url 后重试。');
      process.exit(1);
    }
  }
  const files = isFullCMedQA
    ? ['question.csv + answer.csv']
    : fs.readdirSync(dirPath).filter((f) => /\.(txt|md)$/i.test(f));
  if (!files.length) {
    console.error(`❌ ${dirPath} 中没有可导入的 .txt / .md 文件`);
    process.exit(1);
  }
  console.log(`📂 数据源: ${isFullCMedQA ? 'CMedQA2 完整 CSV（每问取首答）' : `${files.length} 个文本文件`} | 分块 ${opts.chunkSize} 字符 | dryRun=${opts.dryRun}`);
  if (Number.isFinite(opts.limit)) console.log(`本次最多读取 ${opts.limit} 条原始样本`);

  // 连接数据库并加载已有条目的高性能去重索引。
  let existing = [];
  if (!opts.dryRun) {
    const mongoUrl = process.env.MONGODB_URI || 'mongodb://localhost:27017/elderly_health_assistant';
    await mongoose.connect(mongoUrl);
    console.log('MongoDB 连接成功');
    let docs = await Knowledge.find({}, { content: 1 }).lean();
    existing = docs.map((d) => d.content);
    docs = null;
    console.log(`已加载 ${existing.length} 条库存条目用于去重`);
  }
  const dedup = new DedupIndex(existing);
  existing = null;

  const stats = { files: isFullCMedQA ? 2 : files.length, raw: 0, excluded: 0, duplicated: 0, inserted: 0 };
  const riskDist = { emergency: 0, high: 0, normal: 0 };
  let batch = [];

  async function flushBatch() {
    if (opts.dryRun || !batch.length) return;
    const current = batch;
    batch = [];
    await Knowledge.insertMany(current, { ordered: true });
  }

  // 统一输出文本单元；完整 CMedQA 使用流式 CSV 配对，避免一次保存 22 万条回答。
  async function* iterUnits() {
    if (isFullCMedQA) {
      for await (const pair of readCMedQAPairs(dirPath, { limit: opts.limit })) {
        yield { ...pair, source: 'CMedQA2（社区问答）' };
      }
      return;
    }

    for (const file of files) {
      const raw = fs.readFileSync(path.join(dirPath, file), 'utf8');
      const sourceName = path.basename(file, path.extname(file));
      const units = opts.profile === 'cmedqa'
        ? raw.split(/\n+/).filter((line) => line.trim().length >= 10)
        : [raw];

      for (const content of units) {
        const question = opts.profile === 'cmedqa'
          ? content.split(' 答：')[0].replace(/^问：/, '').trim()
          : '';
        yield {
          content,
          title: question ? question.slice(0, 40) : sourceName,
          source: opts.profile === 'cmedqa' ? 'CMedQA2（社区问答）' : sourceName
        };
      }
    }
  }

  for await (const unit of iterUnits()) {
    if (stats.raw >= opts.limit) break;
    stats.raw++;

    // ① 高危/开药样本过滤
    if (opts.profile === 'cmedqa' && shouldExcludeCMedQA(unit.content)) {
      stats.excluded++;
      continue;
    }

    // ② 清洗 + 分块
    const chunks = opts.profile === 'cmedqa'
      ? [unit.content.trim()]
      : chunkText(unit.content, { chunkSize: opts.chunkSize });

    for (let i = 0; i < chunks.length; i++) {
      const content = chunks[i];

      // ③ 索引去重：精确哈希 + 前缀候选过滤 + Jaccard 校验
      if (!dedup.addIfUnique(content)) {
        stats.duplicated++;
        continue;
      }

      // ④ 风险自动标注
      const { riskLevel } = assessRisk(content);
      riskDist[riskLevel]++;
      const entry = {
        title: chunks.length > 1 ? `${unit.title}（片段${i + 1}）` : unit.title,
        content,
        category: opts.category,
        source: unit.source,
        sourceType: effectiveSourceType,
        sourcePublisher: importMetadata.sourcePublisher,
        sourcePublishedAt: toDate(importMetadata.sourcePublishedAt),
        applicableScope: importMetadata.applicableScope,
        sourceUrl: importMetadata.sourceUrl,
        nextReviewAt: toDate(importMetadata.nextReviewAt),
        authority: opts.authority,
        riskLevel,
        contentHash: contentHash(content),
        chunkIndex: i
      };
      // 批量导入保持原有“导入即可检索”行为，但明确标记为未经医学审核。
      batch.push({ ...entry, ...initialGovernance(entry, { status: 'published' }) });
      stats.inserted++;

      // ⑤ 批量入库，避免十万次单独网络往返
      if (batch.length >= opts.batchSize) await flushBatch();
    }

    if (stats.raw % 5000 === 0) {
      const seconds = (Date.now() - startedAt) / 1000;
      console.log(`进度：已读 ${stats.raw} 条｜待入/入库 ${stats.inserted}｜剔除 ${stats.excluded}｜重复 ${stats.duplicated}｜${seconds.toFixed(1)} 秒`);
    }
  }
  await flushBatch();

  console.log('\n========== 导入统计 ==========');
  console.log(`源文件:      ${stats.files} 个`);
  console.log(`原始样本:    ${stats.raw} 条`);
  console.log(`过滤剔除:    ${stats.excluded} 条（高危/开药样本）`);
  console.log(`去重跳过:    ${stats.duplicated} 条`);
  console.log(`${opts.dryRun ? '待入库' : '成功入库'}:  ${stats.inserted} 条`);
  console.log(`风险分布:    紧急 ${riskDist.emergency} / 高危 ${riskDist.high} / 普通 ${riskDist.normal}`);
  console.log(`总耗时:      ${((Date.now() - startedAt) / 1000).toFixed(1)} 秒`);

  if (!opts.dryRun) {
    await record({
      action: 'import',
      reason: '批量文档导入',
      metadata: { directory: opts.dir, profile: opts.profile, sourceType: effectiveSourceType, chunkSize: opts.chunkSize, ...stats, riskDist }
    });
    const total = await Knowledge.countDocuments({});
    console.log(`\n✅ 知识库当前共 ${total} 条`);
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error('❌ 导入失败:', err);
  process.exit(1);
});
