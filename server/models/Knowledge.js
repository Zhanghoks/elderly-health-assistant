const mongoose = require('mongoose');

// 健康知识库条目 - RAG 检索的数据源
const knowledgeSchema = new mongoose.Schema({
  title: {
    type: String,
    required: true,
    index: true
  },
  content: {
    type: String,
    required: true
  },
  category: {
    type: String,
    required: true,
    index: true,
    // 慢病管理 / 用药安全 / 饮食营养 / 运动指导 / 骨骼健康 / 急救常识 / 预防保健 / 心理健康
  },
  source: {
    type: String,
    default: '' // 出处，如《中国居民膳食指南（2022）》
  },
  authority: {
    type: Number,
    default: 1, // 权威级别 1-3，rerank 时加权：3=国家指南/权威机构，2=专业共识，1=一般科普
    min: 1,
    max: 3
  },
  sourceType: {
    type: String,
    enum: ['official', 'guideline', 'peer_reviewed', 'drug', 'dataset', 'community_qa', 'custom'],
    default: 'custom',
    index: true
  },
  riskLevel: {
    type: String,
    enum: ['emergency', 'high', 'normal'],
    default: 'normal', // 风险三级标签：emergency=紧急就医，high=高危警告，normal=普通科普
    index: true
  },
  contentHash: {
    type: String,
    index: true // 规范化内容哈希，用于导入去重
  },
  // 同一条目不同版本共享 knowledgeKey；存量迁移使用 legacy-<ObjectId> 保证唯一。
  knowledgeKey: {
    type: String,
    index: true
  },
  version: {
    type: Number,
    default: 1,
    min: 1
  },
  status: {
    type: String,
    enum: ['draft', 'published', 'deprecated'],
    default: 'published',
    index: true
  },
  reviewStatus: {
    type: String,
    enum: ['unreviewed', 'pending_second_review', 'disputed', 'approved', 'rejected'],
    default: 'unreviewed',
    index: true
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: undefined
  },
  effectiveAt: {
    type: Date,
    default: Date.now
  },
  previousVersion: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Knowledge',
    default: undefined
  },
  supersededBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Knowledge',
    default: undefined
  },
  firstReviewedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: undefined
  },
  firstReviewedAt: Date,
  firstReviewComment: {
    type: String,
    default: ''
  },
  reviewedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: undefined
  },
  reviewedAt: Date,
  reviewComment: {
    type: String,
    default: ''
  },
  secondReviewDecision: {
    type: String,
    enum: ['approved', 'rejected'],
    default: undefined
  },
  adjudicatedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: undefined
  },
  adjudicatedAt: Date,
  adjudicationDecision: {
    type: String,
    enum: ['approved', 'rejected'],
    default: undefined
  },
  adjudicationComment: {
    type: String,
    default: ''
  },
  governanceSchemaVersion: {
    type: Number,
    default: 1
  },
  sourceUrl: {
    type: String,
    default: ''
  },
  // 质量治理字段：来源发布日期与平台“生效时间”分开，适用范围在审批时必填。
  sourcePublisher: {
    type: String,
    default: '',
    trim: true,
    maxlength: 160
  },
  sourcePublishedAt: Date,
  applicableScope: {
    type: String,
    default: '',
    trim: true,
    maxlength: 500
  },
  nextReviewAt: {
    type: Date,
    index: true
  },
  assignedReviewers: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    index: true
  }],
  reviewDueAt: Date,
  // 新版本的正文哈希必须与向量绑定，避免修订后误用旧向量。
  embeddingSyncStatus: {
    type: String,
    enum: ['pending', 'ready', 'failed'],
    default: undefined,
    index: true
  },
  embeddingContentHash: String,
  embeddingError: { type: String, default: '' },
  chunkIndex: {
    type: Number,
    default: 0 // 长文档分块序号
  },
  // 语义向量默认不随普通查询返回，避免 1024 维数组拖慢 BM25 与列表接口。
  embedding: {
    type: [Number],
    select: false,
    default: undefined
  },
  embeddingModel: {
    type: String,
    index: true
  },
  embeddingDimensions: Number,
  embeddingAt: Date,
  tags: [String]
}, {
  timestamps: true
});

// 迁移后已验证无重复；防止并发修订生成相同的 knowledgeKey + version。
knowledgeSchema.index({ knowledgeKey: 1, version: 1 }, { unique: true });
knowledgeSchema.index({ status: 1, reviewStatus: 1, sourceType: 1 });

module.exports = mongoose.model('Knowledge', knowledgeSchema);
