const mongoose = require('mongoose');

// 知识治理审计：版本级操作保存条目关联，批量导入/迁移只写汇总，避免审计表翻倍。
const knowledgeGovernanceLogSchema = new mongoose.Schema({
  knowledge: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Knowledge',
    default: undefined,
    index: true
  },
  knowledgeKey: {
    type: String,
    default: '',
    index: true
  },
  action: {
    type: String,
    enum: ['create', 'revise', 'review', 'publish', 'deprecate', 'import', 'migrate', 'assign', 'embedding', 'verify-reviewer', 'adjudicate', 'rollback'],
    required: true,
    index: true
  },
  fromVersion: Number,
  toVersion: Number,
  actor: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: undefined
  },
  contentHashBefore: String,
  contentHashAfter: String,
  reason: {
    type: String,
    default: ''
  },
  // 版本更新保留必要的业务字段，不保存 1024 维向量。
  snapshot: {
    type: mongoose.Schema.Types.Mixed,
    default: undefined
  },
  metadata: {
    type: mongoose.Schema.Types.Mixed,
    default: undefined
  },
  createdAt: {
    type: Date,
    default: Date.now,
    index: true
  }
});

module.exports = mongoose.model('KnowledgeGovernanceLog', knowledgeGovernanceLogSchema);
