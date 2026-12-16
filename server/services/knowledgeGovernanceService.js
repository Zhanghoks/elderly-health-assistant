const crypto = require('crypto');
const Knowledge = require('../models/Knowledge');
const KnowledgeGovernanceLog = require('../models/KnowledgeGovernanceLog');
const User = require('../models/User');
const { contentHash } = require('./chunkService');
const { assessRisk } = require('./riskService');
const ragService = require('./ragService');
const embeddingService = require('./embeddingService');
const vectorService = require('./vectorService');
const { validateDraftFields, validateQualityMetadata } = require('./knowledgeQualityService');

const EDITABLE_FIELDS = [
  'title', 'content', 'category', 'source', 'sourceType', 'sourceUrl', 'sourcePublisher',
  'sourcePublishedAt', 'applicableScope', 'nextReviewAt', 'authority', 'tags'
];

function governanceError(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function createKnowledgeKey(data) {
  const normalized = [data.source || '', data.title || '', data.chunkIndex || 0]
    .join('|').replace(/\s+/g, '').toLowerCase();
  return `knowledge-${crypto.createHash('sha256').update(normalized, 'utf8').digest('hex').slice(0, 32)}`;
}

function initialGovernance(data, { status = 'draft' } = {}) {
  return {
    knowledgeKey: data.knowledgeKey || createKnowledgeKey(data),
    version: 1,
    status,
    reviewStatus: 'unreviewed',
    effectiveAt: new Date(),
    embeddingSyncStatus: 'pending',
    governanceSchemaVersion: 1
  };
}

async function assertEligibleReviewer(userId) {
  const user = await User.findById(userId).select('role isActive medicalReview.status');
  if (!user || !user.isActive || !['reviewer', 'admin'].includes(user.role)) {
    throw governanceError('审核员账号不存在、已停用或没有审核角色', 403);
  }
  if (user.medicalReview?.status !== 'verified') {
    throw governanceError('审核员尚未完成医学资质人工核验登记', 403);
  }
  return user;
}

function comparableValue(field, value) {
  if (value === undefined || value === null || value === '') return '';
  if (field === 'sourcePublishedAt' || field === 'nextReviewAt') {
    const time = new Date(value).getTime();
    return Number.isNaN(time) ? String(value) : String(time);
  }
  if (field === 'tags') return JSON.stringify((Array.isArray(value) ? value : []).map((tag) => String(tag)));
  if (field === 'authority') return String(Number(value));
  return String(value);
}

function hasEditableChange(latest, prepared) {
  return EDITABLE_FIELDS.some((field) => comparableValue(field, latest[field]) !== comparableValue(field, prepared[field]));
}

function snapshot(doc) {
  return Object.fromEntries(EDITABLE_FIELDS.map((field) => [field, doc[field]]));
}

async function record({ knowledge, action, actor, reason = '', fromVersion, toVersion, contentHashBefore, contentHashAfter, metadata }) {
  return KnowledgeGovernanceLog.create({
    knowledge: knowledge?._id,
    knowledgeKey: knowledge?.knowledgeKey || '',
    action,
    actor: actor || undefined,
    reason,
    fromVersion,
    toVersion,
    contentHashBefore,
    contentHashAfter,
    snapshot: knowledge ? snapshot(knowledge) : undefined,
    metadata
  });
}

function prepareKnowledge(data) {
  const prepared = Object.fromEntries(EDITABLE_FIELDS
    .filter((field) => data[field] !== undefined)
    .map((field) => [field, data[field]]));
  if (prepared.sourceType === undefined) prepared.sourceType = 'custom';
  prepared.contentHash = contentHash(prepared.content);
  prepared.riskLevel = assessRisk(`${prepared.title || ''} ${prepared.content || ''}`).riskLevel;
  const issues = validateDraftFields(prepared);
  if (issues.length) throw governanceError(issues.join('；'), 400);
  return prepared;
}

async function createKnowledge(data, { actor, reason = '手动新增', status = 'draft' } = {}) {
  const prepared = prepareKnowledge(data);
  const duplicate = await Knowledge.findOne({ contentHash: prepared.contentHash, status: { $ne: 'deprecated' } }, { _id: 1 }).lean();
  if (duplicate) throw governanceError('相同内容的有效知识条目已存在', 409);
  const entry = await Knowledge.create({
    ...prepared,
    ...initialGovernance(prepared, { status }),
    createdBy: actor || undefined
  });
  await record({ knowledge: entry, action: 'create', actor, reason, toVersion: 1, contentHashAfter: entry.contentHash });
  ragService.invalidateCache();
  return entry;
}

async function reviseKnowledge(id, changes, { actor, reason = '内容修订' } = {}) {
  const original = await Knowledge.findById(id);
  if (!original) throw governanceError('知识条目不存在', 404);
  const latest = await Knowledge.findOne({ knowledgeKey: original.knowledgeKey }).sort({ version: -1 });
  const data = { ...snapshot(latest), ...Object.fromEntries(Object.entries(changes).filter(([field]) => EDITABLE_FIELDS.includes(field))) };
  const prepared = prepareKnowledge(data);
  // 只补来源、发布机构、发布日期、适用范围、复审日期等治理字段时，标题和正文不变，
  // 但仍应生成新的未审核草稿，供双人复核；只有所有可编辑字段都没有变化才拒绝。
  if (!hasEditableChange(latest, prepared)) {
    throw governanceError('标题、正文和来源治理字段均未变化，无需创建新版本', 409);
  }
  const draft = await Knowledge.create({
    ...prepared,
    knowledgeKey: latest.knowledgeKey,
    version: latest.version + 1,
    status: 'draft',
    reviewStatus: 'unreviewed',
    createdBy: actor || undefined,
    previousVersion: latest._id,
    effectiveAt: new Date(),
    embeddingSyncStatus: 'pending',
    governanceSchemaVersion: 1
  });
  await record({
    knowledge: draft, action: 'revise', actor, reason, fromVersion: latest.version,
    toVersion: draft.version, contentHashBefore: latest.contentHash, contentHashAfter: draft.contentHash
  });
  return draft;
}

async function reviewKnowledge(id, decision, { actor, comment = '' } = {}) {
  if (!['approved', 'rejected'].includes(decision)) throw governanceError('审核结论必须是 approved 或 rejected');
  if (!actor) throw governanceError('审核必须记录审核员身份', 401);
  const entry = await Knowledge.findById(id);
  if (!entry) throw governanceError('知识条目不存在', 404);
  if (entry.status !== 'draft') throw governanceError('只有草稿版本可以执行审核', 409);
  if (!['unreviewed', 'pending_second_review'].includes(entry.reviewStatus)) {
    throw governanceError('该草稿已完成审核；如需变更，请创建新修订版本', 409);
  }
  if (entry.createdBy && String(entry.createdBy) === String(actor)) {
    throw governanceError('提交人不能审核自己创建的版本', 403);
  }
  await assertEligibleReviewer(actor);
  if (decision === 'approved') {
    const issues = validateQualityMetadata(entry);
    if (issues.length) {
      throw governanceError(`来源质量信息未达标，不能通过审核：${issues.join('；')}`, 400);
    }
  }
  if (entry.assignedReviewers?.length && !entry.assignedReviewers.some((id) => String(id) === String(actor))) {
    throw governanceError('该版本已分配给其他审核员', 403);
  }

  const isSecondReview = entry.reviewStatus === 'pending_second_review';
  if (isSecondReview && (!entry.firstReviewedBy || String(entry.firstReviewedBy) === String(actor))) {
    throw governanceError('双人复核必须由另一名审核员完成', 409);
  }

  const now = new Date();
  const normalizedComment = String(comment || '').slice(0, 500);
  let resultingStatus;
  let update;
  if (decision === 'rejected' && isSecondReview) {
    // 初审通过、复审退回，两人意见不一致。保留双方意见，交给第三人裁决，不直接写成退回。
    resultingStatus = 'disputed';
    update = { $set: { reviewStatus: 'disputed', reviewedBy: actor, reviewedAt: now, reviewComment: normalizedComment, secondReviewDecision: 'rejected' } };
  } else if (decision === 'rejected') {
    resultingStatus = 'rejected';
    update = { $set: { reviewStatus: 'rejected', reviewedBy: actor, reviewedAt: now, reviewComment: normalizedComment } };
  } else if (!isSecondReview) {
    resultingStatus = 'pending_second_review';
    update = { $set: { reviewStatus: 'pending_second_review', firstReviewedBy: actor, firstReviewedAt: now, firstReviewComment: normalizedComment } };
  } else {
    resultingStatus = 'approved';
    update = { $set: { reviewStatus: 'approved', reviewedBy: actor, reviewedAt: now, reviewComment: normalizedComment, secondReviewDecision: 'approved' } };
  }

  const query = { _id: id, status: 'draft', reviewStatus: entry.reviewStatus };
  if (entry.createdBy) query.createdBy = { $ne: actor };
  if (isSecondReview) query.firstReviewedBy = { $eq: entry.firstReviewedBy, $ne: actor };
  const reviewed = await Knowledge.findOneAndUpdate(query, update, { returnDocument: 'after', runValidators: true });
  if (!reviewed) throw governanceError('审核状态已变化，请刷新后重试', 409);
  await record({
    knowledge: reviewed, action: 'review', actor, reason: normalizedComment, toVersion: reviewed.version,
    metadata: { decision, reviewRound: isSecondReview ? 2 : 1, resultingStatus }
  });
  return reviewed;
}

async function assignReviewers(id, reviewerIds, { actor, reviewDueAt } = {}) {
  const ids = [...new Set((reviewerIds || []).map(String))];
  if (ids.length !== 2) throw governanceError('请分配两名不同的审核员');
  await Promise.all(ids.map(assertEligibleReviewer));
  const entry = await Knowledge.findById(id);
  if (!entry) throw governanceError('知识条目不存在', 404);
  if (entry.status !== 'draft' || entry.reviewStatus !== 'unreviewed') {
    throw governanceError('只有尚未开始初审的草稿可以分配审核员', 409);
  }
  entry.assignedReviewers = ids;
  entry.reviewDueAt = reviewDueAt ? new Date(reviewDueAt) : undefined;
  await entry.save();
  await record({ knowledge: entry, action: 'assign', actor, toVersion: entry.version, metadata: { reviewerIds: ids, reviewDueAt: entry.reviewDueAt } });
  return entry;
}

async function publishKnowledge(id, { actor, reason = '审核后发布' } = {}) {
  const target = await Knowledge.findById(id);
  if (!target) throw governanceError('知识条目不存在', 404);
  if (target.status !== 'draft') throw governanceError('只有草稿版本可以发布', 409);
  if (target.reviewStatus !== 'approved') throw governanceError('知识版本尚未完成双人审核，不能发布', 409);
  const qualityIssues = validateQualityMetadata(target);
  if (qualityIssues.length) {
    throw governanceError(`来源质量信息未达标，不能发布：${qualityIssues.join('；')}`, 400);
  }
  const adjudicatedApproval = target.adjudicationDecision === 'approved' && target.adjudicatedBy;
  if (adjudicatedApproval) {
    const participants = [target.firstReviewedBy, target.reviewedBy, target.createdBy].filter(Boolean).map(String);
    if (!target.firstReviewedBy || !target.reviewedBy || target.secondReviewDecision !== 'rejected') {
      throw governanceError('裁决发布前必须保留初审通过和复审退回的分歧记录', 409);
    }
    if (participants.includes(String(target.adjudicatedBy)) || String(target.firstReviewedBy) === String(target.reviewedBy)) {
      throw governanceError('裁决人必须是未参与初审、复审和提交的第三人', 409);
    }
    await Promise.all([
      assertEligibleReviewer(target.firstReviewedBy),
      assertEligibleReviewer(target.reviewedBy),
      assertEligibleReviewer(target.adjudicatedBy)
    ]);
  } else {
    if (!target.firstReviewedBy || !target.reviewedBy || String(target.firstReviewedBy) === String(target.reviewedBy)) {
      throw governanceError('发布前必须保留两名不同审核员的通过记录', 409);
    }
    if (target.secondReviewDecision === 'rejected') {
      throw governanceError('复审退回的分歧版本不能直接发布', 409);
    }
    // 发布时再次确认两名审核员仍有有效角色与资质登记，防止审核后撤权绕过。
    await Promise.all([assertEligibleReviewer(target.firstReviewedBy), assertEligibleReviewer(target.reviewedBy)]);
  }

  const current = await Knowledge.findOne({ knowledgeKey: target.knowledgeKey, status: 'published', _id: { $ne: target._id } });
  if (current) {
    current.status = 'deprecated';
    current.supersededBy = target._id;
    await current.save();
  }
  try {
    target.status = 'published';
    target.effectiveAt = new Date();
    target.embeddingSyncStatus = target.embeddingContentHash === target.contentHash ? 'ready' : 'pending';
    await target.save();
  } catch (error) {
    if (current) {
      current.status = 'published';
      current.supersededBy = undefined;
      await current.save();
    }
    throw error;
  }
  await record({ knowledge: target, action: 'publish', actor, reason, fromVersion: current?.version, toVersion: target.version });
  if (current) {
    await record({ knowledge: current, action: 'deprecate', actor, reason: `被版本 ${target.version} 替代`, fromVersion: current.version, toVersion: target.version });
  }
  ragService.invalidateCache();
  return { target, previous: current };
}

async function syncKnowledgeEmbedding(id, { actor } = {}) {
  const entry = await Knowledge.findById(id);
  if (!entry) throw governanceError('知识条目不存在', 404);
  if (entry.status !== 'published') throw governanceError('只有已发布版本需要生成检索向量', 409);
  const expectedHash = entry.contentHash;
  await Knowledge.updateOne({ _id: id, contentHash: expectedHash }, { $set: { embeddingSyncStatus: 'pending', embeddingError: '' } });
  try {
    const text = `${entry.title || ''} ${(entry.tags || []).join(' ')} ${entry.content || ''}`.trim();
    const [vector] = await embeddingService.embed([text]);
    if (!Array.isArray(vector) || vector.length !== 1024) throw new Error('向量维度不是 1024');
    const updated = await Knowledge.findOneAndUpdate(
      { _id: id, status: 'published', contentHash: expectedHash },
      {
        $set: {
          embedding: vector,
          embeddingModel: vectorService.MODEL_NAME,
          embeddingDimensions: 1024,
          embeddingAt: new Date(),
          embeddingContentHash: expectedHash,
          embeddingSyncStatus: 'ready',
          embeddingError: ''
        }
      },
      { returnDocument: 'after' }
    );
    if (!updated) throw governanceError('版本状态或正文已变化，请重新生成向量', 409);
    await record({ knowledge: updated, action: 'embedding', actor, toVersion: updated.version, metadata: { status: 'ready', contentHash: expectedHash } });
    ragService.invalidateCache();
    return updated;
  } catch (error) {
    await Knowledge.updateOne(
      { _id: id, contentHash: expectedHash },
      { $set: { embeddingSyncStatus: 'failed', embeddingError: String(error.message || error).slice(0, 300) } }
    );
    await record({ knowledge: entry, action: 'embedding', actor, toVersion: entry.version, metadata: { status: 'failed', error: String(error.message || error).slice(0, 300) } });
    throw error;
  }
}


async function adjudicateKnowledge(id, decision, { actor, comment = '' } = {}) {
  if (!['approved', 'rejected'].includes(decision)) throw governanceError('裁决结论必须是 approved 或 rejected');
  if (!actor) throw governanceError('裁决必须记录裁决人身份', 401);
  const entry = await Knowledge.findById(id);
  if (!entry) throw governanceError('知识条目不存在', 404);
  if (entry.status !== 'draft' || entry.reviewStatus !== 'disputed') {
    throw governanceError('只有两名审核员意见不一致的草稿可以裁决', 409);
  }
  if (entry.createdBy && String(entry.createdBy) === String(actor)) {
    throw governanceError('提交人不能裁决自己创建的版本', 403);
  }
  if (!entry.firstReviewedBy || !entry.reviewedBy) {
    throw governanceError('分歧记录不完整，不能裁决', 409);
  }
  if ([entry.firstReviewedBy, entry.reviewedBy].some((reviewerId) => String(reviewerId) === String(actor))) {
    throw governanceError('裁决必须由未参与初审和复审的第三人完成', 409);
  }
  await assertEligibleReviewer(actor);

  const now = new Date();
  const normalizedComment = String(comment || '').slice(0, 500);
  const resultingStatus = decision === 'approved' ? 'approved' : 'rejected';
  const adjudicated = await Knowledge.findOneAndUpdate(
    { _id: id, status: 'draft', reviewStatus: 'disputed' },
    {
      $set: {
        reviewStatus: resultingStatus,
        adjudicatedBy: actor,
        adjudicatedAt: now,
        adjudicationDecision: decision,
        adjudicationComment: normalizedComment
      }
    },
    { returnDocument: 'after', runValidators: true }
  );
  if (!adjudicated) throw governanceError('审核状态已变化，请刷新后重试', 409);
  await record({
    knowledge: adjudicated,
    action: 'adjudicate',
    actor,
    reason: normalizedComment,
    toVersion: adjudicated.version,
    metadata: {
      decision,
      resultingStatus,
      firstReviewedBy: String(entry.firstReviewedBy),
      firstReviewComment: entry.firstReviewComment || '',
      secondReviewedBy: String(entry.reviewedBy),
      secondReviewDecision: entry.secondReviewDecision || 'rejected',
      secondReviewComment: entry.reviewComment || ''
    }
  });
  return adjudicated;
}

async function rollbackKnowledge(id, { actor, reason = '回滚到该历史版本' } = {}) {
  const target = await Knowledge.findById(id);
  if (!target) throw governanceError('知识条目不存在', 404);
  if (target.status !== 'deprecated') throw governanceError('只有已停用的历史版本可以回滚', 409);
  if (target.reviewStatus !== 'approved') throw governanceError('只有曾经双人审核通过的版本可以回滚发布', 409);
  if (!target.firstReviewedBy || !target.reviewedBy) {
    throw governanceError('历史版本缺少双人审核记录，不能回滚发布', 409);
  }

  const current = await Knowledge.findOne({ knowledgeKey: target.knowledgeKey, status: 'published', _id: { $ne: target._id } });
  if (current) {
    current.status = 'deprecated';
    current.supersededBy = target._id;
    await current.save();
  }
  try {
    target.status = 'published';
    target.supersededBy = undefined;
    target.effectiveAt = new Date();
    target.embeddingSyncStatus = target.embeddingContentHash === target.contentHash ? 'ready' : 'pending';
    await target.save();
  } catch (error) {
    if (current) {
      current.status = 'published';
      current.supersededBy = undefined;
      await current.save();
    }
    throw error;
  }
  await record({
    knowledge: target,
    action: 'rollback',
    actor,
    reason,
    fromVersion: current?.version,
    toVersion: target.version,
    metadata: { restoredVersion: target.version, replacedVersion: current?.version || null }
  });
  if (current) {
    await record({
      knowledge: current,
      action: 'deprecate',
      actor,
      reason: `回滚到版本 ${target.version}`,
      fromVersion: current.version,
      toVersion: target.version
    });
  }
  ragService.invalidateCache();
  return { target, previous: current };
}

async function deprecateKnowledge(id, { actor, reason = '手动停用' } = {}) {
  const entry = await Knowledge.findById(id);
  if (!entry) throw governanceError('知识条目不存在', 404);
  if (entry.status === 'deprecated') return entry;
  const previousStatus = entry.status;
  entry.status = 'deprecated';
  await entry.save();
  await record({ knowledge: entry, action: 'deprecate', actor, reason, fromVersion: entry.version, metadata: { previousStatus } });
  ragService.invalidateCache();
  return entry;
}

module.exports = {
  EDITABLE_FIELDS,
  createKnowledgeKey,
  initialGovernance,
  prepareKnowledge,
  createKnowledge,
  reviseKnowledge,
  reviewKnowledge,
  assignReviewers,
  publishKnowledge,
  syncKnowledgeEmbedding,
  deprecateKnowledge,
  adjudicateKnowledge,
  rollbackKnowledge,
  assertEligibleReviewer,
  record
};
