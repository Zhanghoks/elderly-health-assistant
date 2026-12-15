// 知识来源分层与发布质量规则。
// 该服务只处理确定性的来源/元数据规则，不替代医学事实审核。
const SOURCE_TYPES = [
  'official',
  'guideline',
  'peer_reviewed',
  'drug',
  'dataset',
  'community_qa',
  'custom'
];

const SOURCE_TYPE_LABELS = {
  official: '官方机构',
  guideline: '权威指南/专家共识',
  peer_reviewed: '同行评议研究',
  drug: '药品说明书/药物库',
  dataset: '开放数据集/知识图谱',
  community_qa: '社区问答',
  custom: '自定义资料'
};

// 高风险问答可进入检索的来源层。社区问答、开放数据集和自定义资料必须排除。
const HIGH_RISK_SOURCE_TYPES = new Set(['official', 'guideline', 'peer_reviewed', 'drug']);
const LINK_REQUIRED_SOURCE_TYPES = new Set(['official', 'guideline', 'peer_reviewed']);

function toDate(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function isHttpUrl(value) {
  try {
    const url = new URL(String(value || '').trim());
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch (error) {
    return false;
  }
}

// 历史数据补充分层时使用；显式 sourceType 永远优先。
function inferSourceType(doc = {}) {
  if (SOURCE_TYPES.includes(doc.sourceType)) return doc.sourceType;
  const haystack = `${doc.title || ''} ${doc.source || ''}`;
  if (/CMedQA2?|社区问答|网友问答|健康问答社区/i.test(haystack)) return 'community_qa';
  if (/药品说明|药品数据库|药物数据库|drug\s*label|prescribing information/i.test(haystack)) return 'drug';
  if (/卫健委|卫生健康委|疾控|国家老年|国家药监|药监局|人民政府|WHO|World Health Organization|\.gov(?:\.|$)/i.test(haystack)) return 'official';
  if (/指南|共识|规范|指导原则|技术方案|guideline/i.test(haystack)) return 'guideline';
  if (/柳叶刀|Lancet|Nature|自然|JAMA|NEJM|BMJ|Cell|随机对照|队列研究|\bDOI\b|doi\.org/i.test(haystack)) return 'peer_reviewed';
  return 'custom';
}

function normalizeSourceType(value) {
  return SOURCE_TYPES.includes(value) ? value : 'custom';
}

function validateDraftFields(entry = {}) {
  const issues = [];
  if (!SOURCE_TYPES.includes(entry.sourceType)) issues.push('来源类型不合法');
  const authority = Number(entry.authority);
  if (entry.authority !== undefined && (!Number.isInteger(authority) || authority < 1 || authority > 3)) {
    issues.push('权威级别只能是 1、2 或 3');
  }
  if (entry.sourceType === 'community_qa' && Number(entry.authority || 1) > 1) {
    issues.push('社区问答不能标记为权威级别 2 以上');
  }
  if (entry.sourcePublishedAt && !toDate(entry.sourcePublishedAt)) issues.push('来源发布日期格式不正确');
  if (entry.nextReviewAt && !toDate(entry.nextReviewAt)) issues.push('下次复审日期格式不正确');
  if (entry.sourceUrl && !isHttpUrl(entry.sourceUrl)) issues.push('来源网址必须是有效的 http(s) 地址');
  return issues;
}

// 审批/发布前检查：来源、发布机构、发布日期、适用范围和复审日期必须完整；
// 权威来源还必须有可核验的链接。日期缺失时不能靠“先发布后补”绕过。
function validateQualityMetadata(entry = {}, now = new Date()) {
  const issues = [];
  if (!SOURCE_TYPES.includes(entry.sourceType)) issues.push('缺少或不合法的来源类型');
  if (!String(entry.source || '').trim()) issues.push('缺少来源');
  if (!String(entry.sourcePublisher || '').trim()) issues.push('缺少发布机构');
  if (!String(entry.applicableScope || '').trim()) issues.push('缺少适用范围');

  const publishedAt = toDate(entry.sourcePublishedAt);
  if (!publishedAt) issues.push('缺少有效的来源发布日期');
  else if (publishedAt.getTime() > now.getTime()) issues.push('来源发布日期不能晚于当前日期');

  const nextReviewAt = toDate(entry.nextReviewAt);
  if (!nextReviewAt) issues.push('缺少有效的下次复审日期');
  else if (nextReviewAt.getTime() <= now.getTime()) issues.push('下次复审日期已过期，请先完成复审');

  if (LINK_REQUIRED_SOURCE_TYPES.has(entry.sourceType) && !isHttpUrl(entry.sourceUrl)) {
    issues.push('官方、指南或同行评议来源需要可核验的 http(s) 来源链接');
  }
  if (entry.sourceType === 'community_qa' && Number(entry.authority || 1) > 1) {
    issues.push('社区问答不能标记为权威级别 2 以上');
  }
  return issues;
}

function isHighRiskApprovalRequired() {
  return process.env.HIGH_RISK_REQUIRE_APPROVED === 'true';
}

function isHighRiskDocumentEligible(doc = {}, { requireApproved = isHighRiskApprovalRequired() } = {}) {
  if (!doc || (doc.status && doc.status !== 'published')) return false;
  if (!HIGH_RISK_SOURCE_TYPES.has(inferSourceType(doc))) return false;
  if (requireApproved && doc.reviewStatus !== 'approved') return false;
  const nextReviewAt = toDate(doc.nextReviewAt);
  if (nextReviewAt && nextReviewAt.getTime() <= Date.now()) return false;
  return true;
}

function getDocumentFilterForRisk(riskLevel) {
  if (riskLevel !== 'high' && riskLevel !== 'emergency') return null;
  const requireApproved = isHighRiskApprovalRequired();
  return (doc) => isHighRiskDocumentEligible(doc, { requireApproved });
}

module.exports = {
  SOURCE_TYPES,
  SOURCE_TYPE_LABELS,
  HIGH_RISK_SOURCE_TYPES,
  LINK_REQUIRED_SOURCE_TYPES,
  inferSourceType,
  normalizeSourceType,
  validateDraftFields,
  validateQualityMetadata,
  isHighRiskApprovalRequired,
  isHighRiskDocumentEligible,
  getDocumentFilterForRisk,
  toDate,
  isHttpUrl
};
