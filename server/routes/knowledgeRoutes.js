const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const Knowledge = require('../models/Knowledge');
const KnowledgeGovernanceLog = require('../models/KnowledgeGovernanceLog');
const User = require('../models/User');
const ragService = require('../services/ragService');
const governance = require('../services/knowledgeGovernanceService');
const { auth, requireRole } = require('../middleware/auth');

router.use(auth);
const governanceViewer = requireRole('editor', 'reviewer', 'admin');
const editorOnly = requireRole('editor', 'admin');
const reviewerOnly = requireRole('reviewer', 'admin');
const adminOnly = requireRole('admin');

function handleError(res, error, fallback) {
  console.error(`${fallback}:`, error.message);
  res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : fallback });
}

// 普通用户可检索已发布知识；草稿、历史与审计列表只向治理角色开放。
router.get('/', governanceViewer, async (req, res) => {
  try {
    const { category, reviewStatus, sourceType, q, page = 1 } = req.query;
    const status = req.query.status || 'published';
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
    const pageNumber = Math.max(1, Number.parseInt(page, 10) || 1);
    const query = {};
    if (category) query.category = category;
    if (reviewStatus) query.reviewStatus = reviewStatus;
    if (sourceType) query.sourceType = sourceType;
    if (status !== 'all') query.status = status;
    if (q && String(q).trim()) {
      const escaped = String(q).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      query.$or = [
        { title: regex },
        { source: regex },
        { sourcePublisher: regex },
        { applicableScope: regex },
        { tags: regex }
      ];
    }

    const [items, total] = await Promise.all([
      Knowledge.find(query)
        .sort({ authority: -1, updatedAt: -1, knowledgeKey: 1, version: -1 })
        .skip((pageNumber - 1) * limit)
        .limit(limit)
        .populate('createdBy', 'username firstName')
        .populate('firstReviewedBy', 'username firstName')
        .populate('reviewedBy', 'username firstName')
        .populate('assignedReviewers', 'username firstName medicalReview.status')
        .lean(),
      Knowledge.countDocuments(query)
    ]);
    res.json({ success: true, data: { items, pagination: { page: pageNumber, limit, total } } });
  } catch (error) {
    handleError(res, error, '获取知识库列表失败');
  }
});

// 工作台汇总：状态、审核、向量同步和到期任务分开统计。
router.get('/stats', governanceViewer, async (req, res) => {
  try {
    const [statusRows, reviewRows, embeddingRows, sourceTypeRows, categoryRows, overdue, legacyUnreviewed] = await Promise.all([
      Knowledge.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      Knowledge.aggregate([{ $match: { status: 'draft' } }, { $group: { _id: '$reviewStatus', count: { $sum: 1 } } }]),
      Knowledge.aggregate([{ $group: { _id: '$embeddingSyncStatus', count: { $sum: 1 } } }]),
      Knowledge.aggregate([{ $match: { status: 'published' } }, { $group: { _id: '$sourceType', count: { $sum: 1 } } }]),
      Knowledge.aggregate([{ $match: { status: 'published' } }, { $group: { _id: '$category', count: { $sum: 1 } } }]),
      Knowledge.countDocuments({ status: 'draft', reviewDueAt: { $lt: new Date() } }),
      Knowledge.countDocuments({ status: 'published', reviewStatus: 'unreviewed' })
    ]);
    const normalize = (rows) => Object.fromEntries(rows.map((row) => [row._id || 'legacy', row.count]));
    res.json({
      success: true,
      data: {
        status: normalize(statusRows),
        review: normalize(reviewRows),
        embedding: normalize(embeddingRows),
        sourceType: normalize(sourceTypeRows),
        category: normalize(categoryRows),
        overdue,
        legacyUnreviewed
      }
    });
  } catch (error) {
    handleError(res, error, '获取治理汇总失败');
  }
});

// 管理员进行审核角色和医学资质人工核验登记；完整证件号只用于计算哈希，不落库。
router.get('/reviewers', adminOnly, async (req, res) => {
  try {
    const users = await User.find({ isActive: true })
      .select('username email firstName role medicalReview.status medicalReview.organization medicalReview.professionalTitle medicalReview.verifiedAt medicalReview.note')
      .sort({ role: 1, username: 1 }).limit(200).lean();
    res.json({ success: true, data: { items: users } });
  } catch (error) {
    handleError(res, error, '获取审核员列表失败');
  }
});

router.put('/reviewers/:userId/verification', adminOnly, async (req, res) => {
  try {
    const { organization, professionalTitle, credentialReference, decision = 'verified', note = '', role } = req.body;
    if (!['verified', 'rejected'].includes(decision)) return res.status(400).json({ success: false, message: '核验结论不正确' });
    if (decision === 'verified' && (!organization || !professionalTitle || !credentialReference)) {
      return res.status(400).json({ success: false, message: '核验通过前须填写机构、专业职称和证件引用' });
    }
    const target = await User.findById(req.params.userId);
    if (!target) return res.status(404).json({ success: false, message: '用户不存在' });
    if (role && !['reviewer', 'admin'].includes(role)) return res.status(400).json({ success: false, message: '只允许设置 reviewer 或 admin 角色' });
    if (role) target.role = role;
    if (!['reviewer', 'admin'].includes(target.role)) return res.status(409).json({ success: false, message: '请先指定审核员角色' });
    target.medicalReview = {
      status: decision,
      organization: String(organization || '').slice(0, 100),
      professionalTitle: String(professionalTitle || '').slice(0, 100),
      credentialHash: credentialReference ? crypto.createHash('sha256').update(String(credentialReference)).digest('hex') : '',
      verifiedBy: req.user.userId,
      verifiedAt: new Date(),
      note: String(note || '').slice(0, 500)
    };
    await target.save();
    await KnowledgeGovernanceLog.create({
      action: 'verify-reviewer', actor: req.user.userId, reason: target.medicalReview.note,
      metadata: { targetUser: target._id, decision, organization: target.medicalReview.organization, professionalTitle: target.medicalReview.professionalTitle }
    });
    res.json({ success: true, message: decision === 'verified' ? '资质人工核验登记完成' : '已记录核验不通过', data: target.toJSON() });
  } catch (error) {
    handleError(res, error, '保存审核员资质核验失败');
  }
});

// 审计日志支持按 knowledgeKey 查询，默认只返回最近 100 条。
router.get('/logs', governanceViewer, async (req, res) => {
  try {
    const query = req.query.knowledgeKey ? { knowledgeKey: req.query.knowledgeKey } : {};
    const limit = Math.min(200, Math.max(1, Number.parseInt(req.query.limit, 10) || 100));
    const logs = await KnowledgeGovernanceLog.find(query).sort({ createdAt: -1 }).limit(limit).lean();
    res.json({ success: true, data: { items: logs, total: logs.length } });
  } catch (error) {
    handleError(res, error, '获取知识治理日志失败');
  }
});

// 检索只返回已发布版本，所有登录用户均可使用。
router.get('/search', async (req, res) => {
  try {
    const { q, mode = 'rag_rerank' } = req.query;
    if (!q || !q.trim()) return res.status(400).json({ success: false, message: '请提供检索关键词 q' });
    const results = await ragService.retrieveFromDB(q, mode);
    res.json({
      success: true,
      data: {
        query: q,
        mode,
        count: results.length,
        results: results.map((d) => ({
          id: d._id,
          title: d.title,
          category: d.category,
          source: d.source,
          knowledgeKey: d.knowledgeKey,
          version: d.version,
          reviewStatus: d.reviewStatus,
          bm25Score: Math.round(d.score * 100) / 100,
          rerankScore: d.rerankScore !== undefined ? Math.round(d.rerankScore * 100) / 100 : undefined
        }))
      }
    });
  } catch (error) {
    handleError(res, error, '知识库检索失败');
  }
});

// 单个版本的完整版本链与审计记录。
router.get('/:id/history', governanceViewer, async (req, res) => {
  try {
    const entry = await Knowledge.findById(req.params.id).lean();
    if (!entry) return res.status(404).json({ success: false, message: '知识条目不存在' });
    const [versions, logs] = await Promise.all([
      Knowledge.find({ knowledgeKey: entry.knowledgeKey }).sort({ version: -1 }).lean(),
      KnowledgeGovernanceLog.find({ knowledgeKey: entry.knowledgeKey }).sort({ createdAt: -1 }).lean()
    ]);
    res.json({ success: true, data: { entry, versions, logs } });
  } catch (error) {
    handleError(res, error, '获取知识版本历史失败');
  }
});

// 新增与修订仅开放给编辑和管理员，默认创建未审核草稿。
router.post('/', editorOnly, async (req, res) => {
  try {
    const { title, content, category } = req.body;
    if (!title || !content || !category) {
      return res.status(400).json({ success: false, message: '缺少必要参数: title, content, category' });
    }
    const entry = await governance.createKnowledge(req.body, {
      actor: req.user.userId,
      reason: req.body.reason || '手动新增'
    });
    res.status(201).json({ success: true, message: '知识草稿创建成功，双人审核发布后生效', data: entry });
  } catch (error) {
    handleError(res, error, '新增知识条目失败');
  }
});

router.put('/:id', editorOnly, async (req, res) => {
  try {
    const draft = await governance.reviseKnowledge(req.params.id, req.body, {
      actor: req.user.userId,
      reason: req.body.reason || '内容修订'
    });
    res.status(201).json({ success: true, message: '新草稿版本已创建', data: draft });
  } catch (error) {
    handleError(res, error, '创建知识修订版本失败');
  }
});

router.put('/:id/assignment', adminOnly, async (req, res) => {
  try {
    const entry = await governance.assignReviewers(req.params.id, req.body.reviewerIds, {
      actor: req.user.userId,
      reviewDueAt: req.body.reviewDueAt
    });
    res.json({ success: true, message: '已分配两名审核员', data: entry });
  } catch (error) {
    handleError(res, error, '分配审核任务失败');
  }
});

router.post('/:id/review', reviewerOnly, async (req, res) => {
  try {
    const entry = await governance.reviewKnowledge(req.params.id, req.body.decision, {
      actor: req.user.userId,
      comment: req.body.comment
    });
    const message = entry.reviewStatus === 'pending_second_review'
      ? '初审已通过，等待另一名审核员复核'
      : entry.reviewStatus === 'disputed' ? '两名审核员意见不一致，等待第三人裁决'
      : entry.reviewStatus === 'approved' ? '双人复核已通过，可以发布' : '审核退回结论已记录';
    res.json({ success: true, message, data: entry });
  } catch (error) {
    handleError(res, error, '知识审核失败');
  }
});

router.post('/:id/adjudication', reviewerOnly, async (req, res) => {
  try {
    const entry = await governance.adjudicateKnowledge(req.params.id, req.body.decision, {
      actor: req.user.userId,
      comment: req.body.comment
    });
    const message = entry.reviewStatus === 'approved'
      ? '第三人裁决通过，可以发布'
      : '第三人裁决退回，需创建修订版本';
    res.json({ success: true, message, data: entry });
  } catch (error) {
    handleError(res, error, '分歧裁决失败');
  }
});

router.post('/:id/rollback', reviewerOnly, async (req, res) => {
  try {
    const result = await governance.rollbackKnowledge(req.params.id, {
      actor: req.user.userId,
      reason: req.body.reason
    });
    res.json({
      success: true,
      message: '已回滚到该历史版本；当前发布版本已停用，历史记录保留',
      data: { published: result.target, deprecated: result.previous || null }
    });
  } catch (error) {
    handleError(res, error, '知识版本回滚失败');
  }
});

router.post('/:id/publish', reviewerOnly, async (req, res) => {
  try {
    const result = await governance.publishKnowledge(req.params.id, {
      actor: req.user.userId,
      reason: req.body.reason
    });
    res.json({
      success: true,
      message: '知识版本发布成功；新正文需重新生成向量后进入向量召回',
      data: { published: result.target, deprecated: result.previous || null }
    });
  } catch (error) {
    handleError(res, error, '知识版本发布失败');
  }
});

router.post('/:id/reembed', reviewerOnly, async (req, res) => {
  try {
    const entry = await governance.syncKnowledgeEmbedding(req.params.id, { actor: req.user.userId });
    res.json({ success: true, message: '向量已按当前正文重新生成', data: entry });
  } catch (error) {
    handleError(res, error, '向量重建失败，可在服务恢复后重试');
  }
});

router.post('/:id/deprecate', reviewerOnly, async (req, res) => {
  try {
    const entry = await governance.deprecateKnowledge(req.params.id, {
      actor: req.user.userId,
      reason: req.body.reason
    });
    res.json({ success: true, message: '知识条目已停用，历史版本保留', data: entry });
  } catch (error) {
    handleError(res, error, '知识条目停用失败');
  }
});

// 兼容原删除入口，但改为软删除，保留版本链与审计记录。
router.delete('/:id', reviewerOnly, async (req, res) => {
  try {
    await governance.deprecateKnowledge(req.params.id, {
      actor: req.user.userId,
      reason: req.body?.reason || '通过删除入口停用'
    });
    res.json({ success: true, message: '知识条目已停用，历史版本保留' });
  } catch (error) {
    handleError(res, error, '知识条目停用失败');
  }
});

module.exports = router;
