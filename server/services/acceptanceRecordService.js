// 上周计划的验收记录整理。
// 只汇总系统里已经留下的审核、版本、试用和请求日志，不代替医学人员签核，也不编造老年用户结果。

const IDENTIFYING_KEYS = new Set([
  'name', 'fullname', 'realname', 'phone', 'mobile', 'tel', 'idcard', 'idnumber',
  'address', 'email', 'wechat',
  '姓名', '电话', '手机', '手机号', '身份证', '住址', '地址', '邮箱', '微信'
]);

const LOG_KEEP = new Set(['timestamp', 'level', 'event', 'requestId', 'method', 'path', 'status', 'durationMs']);
const LOG_DROP_CONTENT = ['question', 'content', 'answer', 'transcript', 'message', 'body', 'prompt', 'text'];

function idOf(value) {
  if (!value) return '';
  if (typeof value === 'object' && value._id) return String(value._id);
  return String(value);
}

function iso(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}

function csvEscape(value) {
  const text = value == null ? '' : String(value);
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function toCsv(rows, columns) {
  const header = columns.map((column) => csvEscape(column.label)).join(',');
  const lines = rows.map((row) => columns.map((column) => csvEscape(row[column.key])).join(','));
  return [header, ...lines].join('\n') + '\n';
}

function signoffState(entry) {
  const status = entry.reviewStatus || 'unreviewed';
  if (status === 'unreviewed') return '待医学复核';
  if (status === 'pending_second_review') return '待第二人复核';
  if (status === 'disputed' && !entry.adjudicatedBy) return '分歧待第三人裁决';
  if (entry.adjudicatedBy) return '已记录第三人裁决';
  if (status === 'approved') return '已记录双人复核通过';
  if (status === 'rejected') return '已记录审核退回';
  return status;
}

function firstDecision(entry) {
  if (entry.firstReviewedBy) return 'approved';
  if (entry.reviewStatus === 'rejected' && entry.reviewedBy) return 'rejected';
  return '';
}

function buildSignoffRows(entries) {
  return (entries || []).map((entry) => {
    const firstBy = entry.firstReviewedBy || (firstDecision(entry) === 'rejected' ? entry.reviewedBy : '');
    const secondBy = entry.firstReviewedBy ? entry.reviewedBy : '';
    return {
      knowledgeKey: entry.knowledgeKey || '',
      version: entry.version ?? '',
      title: entry.title || '',
      source: entry.source || '',
      sourceType: entry.sourceType || '',
      status: entry.status || '',
      reviewStatus: entry.reviewStatus || 'unreviewed',
      firstReviewer: idOf(firstBy),
      firstDecision: firstDecision(entry),
      firstReviewedAt: iso(entry.firstReviewComment !== undefined && entry.firstReviewedBy ? entry.firstReviewedAt : (firstDecision(entry) === 'rejected' ? entry.reviewedAt : '')),
      firstComment: entry.firstReviewedBy ? (entry.firstReviewComment || '') : (firstDecision(entry) === 'rejected' ? (entry.reviewComment || '') : ''),
      secondReviewer: idOf(secondBy),
      secondDecision: entry.firstReviewedBy ? (entry.secondReviewDecision || '') : '',
      secondReviewedAt: entry.firstReviewedBy ? iso(entry.reviewedAt) : '',
      secondComment: entry.firstReviewedBy ? (entry.reviewComment || '') : '',
      disputed: entry.reviewStatus === 'disputed' || entry.secondReviewDecision === 'rejected' ? '是' : '否',
      adjudicator: idOf(entry.adjudicatedBy),
      adjudicationDecision: entry.adjudicationDecision || '',
      adjudicatedAt: iso(entry.adjudicatedAt),
      adjudicationComment: entry.adjudicationComment || '',
      signoffState: signoffState(entry),
      boundary: '系统内审核记录，不等于外部医学人员签核'
    };
  });
}

const SIGNOFF_COLUMNS = [
  { key: 'knowledgeKey', label: '版本键' },
  { key: 'version', label: '版本' },
  { key: 'title', label: '标题' },
  { key: 'source', label: '来源' },
  { key: 'sourceType', label: '来源分层' },
  { key: 'status', label: '发布状态' },
  { key: 'reviewStatus', label: '审核状态' },
  { key: 'firstReviewer', label: '第一审核人' },
  { key: 'firstDecision', label: '第一审核结论' },
  { key: 'firstReviewedAt', label: '第一审核时间' },
  { key: 'firstComment', label: '第一审核意见' },
  { key: 'secondReviewer', label: '第二审核人' },
  { key: 'secondDecision', label: '第二审核结论' },
  { key: 'secondReviewedAt', label: '第二审核时间' },
  { key: 'secondComment', label: '第二审核意见' },
  { key: 'disputed', label: '是否分歧' },
  { key: 'adjudicator', label: '裁决人' },
  { key: 'adjudicationDecision', label: '裁决结论' },
  { key: 'adjudicatedAt', label: '裁决时间' },
  { key: 'adjudicationComment', label: '裁决意见' },
  { key: 'signoffState', label: '签核记录状态' },
  { key: 'boundary', label: '结论边界' }
];

function summarizeSignoff(rows) {
  const counts = {};
  for (const row of rows) counts[row.signoffState] = (counts[row.signoffState] || 0) + 1;
  return { total: rows.length, counts };
}

function buildGovernanceTrails(entries, logs) {
  const groups = new Map();
  for (const entry of entries || []) {
    const key = entry.knowledgeKey || String(entry._id || '');
    if (!groups.has(key)) groups.set(key, { knowledgeKey: key, versions: [], events: [] });
    groups.get(key).versions.push({
      id: idOf(entry._id),
      version: entry.version ?? null,
      title: entry.title || '',
      source: entry.source || '',
      sourcePublisher: entry.sourcePublisher || '',
      sourcePublishedAt: iso(entry.sourcePublishedAt),
      applicableScope: entry.applicableScope || '',
      status: entry.status || '',
      reviewStatus: entry.reviewStatus || '',
      embeddingSyncStatus: entry.embeddingSyncStatus || '',
      firstReviewer: idOf(entry.firstReviewedBy),
      secondReviewer: idOf(entry.reviewedBy),
      adjudicator: idOf(entry.adjudicatedBy)
    });
  }
  for (const log of logs || []) {
    const key = log.knowledgeKey || '';
    if (!groups.has(key)) groups.set(key, { knowledgeKey: key, versions: [], events: [] });
    groups.get(key).events.push({
      action: log.action || '',
      actor: idOf(log.actor),
      fromVersion: log.fromVersion ?? null,
      toVersion: log.toVersion ?? null,
      reason: log.reason || '',
      embeddingStatus: log.metadata && log.metadata.status ? log.metadata.status : '',
      createdAt: iso(log.createdAt)
    });
  }
  return [...groups.values()].map((group) => {
    group.versions.sort((a, b) => (a.version || 0) - (b.version || 0));
    group.events.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    const actions = group.events.map((event) => event.action);
    return {
      ...group,
      publishedVersions: group.versions.filter((item) => item.status === 'published').map((item) => item.version),
      deprecatedVersions: group.versions.filter((item) => item.status === 'deprecated').map((item) => item.version),
      publishEvents: actions.filter((action) => action === 'publish').length,
      deprecateEvents: actions.filter((action) => action === 'deprecate').length,
      rollbackEvents: actions.filter((action) => action === 'rollback').length,
      embeddingEvents: group.events.filter((event) => event.action === 'embedding').map((event) => ({
        version: event.toVersion,
        status: event.embeddingStatus,
        at: event.createdAt
      }))
    };
  }).sort((a, b) => a.knowledgeKey.localeCompare(b.knowledgeKey));
}

function hasIdentifyingField(record) {
  const stack = [record];
  while (stack.length) {
    const current = stack.pop();
    if (!current || typeof current !== 'object') continue;
    if (Array.isArray(current)) {
      current.forEach((item) => stack.push(item));
      continue;
    }
    for (const [key, value] of Object.entries(current)) {
      if (IDENTIFYING_KEYS.has(String(key).trim().toLowerCase()) || IDENTIFYING_KEYS.has(String(key).trim())) {
        if (value != null && String(value).trim() !== '') return true;
      }
      if (value && typeof value === 'object') stack.push(value);
    }
  }
  return false;
}

function validateTrialRecord(record) {
  if (!record || typeof record !== 'object') return { ok: false, reason: '记录不是对象' };
  if (hasIdentifyingField(record)) return { ok: false, reason: '含有姓名、电话或其他可识别字段' };
  const anonymousId = String(record.anonymousId || '');
  if (!/^[A-Za-z0-9_-]{3,40}$/.test(anonymousId) || /^\d{7,}$/.test(anonymousId)) {
    return { ok: false, reason: '匿名编号无效' };
  }
  if (record.consentGiven !== true) return { ok: false, reason: '没有知情同意' };
  if (!Array.isArray(record.tasks) || record.tasks.length === 0) return { ok: false, reason: '没有任务记录' };
  return { ok: true };
}

function summarizeTrials(records) {
  const accepted = [];
  const rejected = [];
  for (const record of records || []) {
    const check = validateTrialRecord(record);
    if (check.ok) accepted.push(record);
    else rejected.push({ anonymousId: record && record.anonymousId ? String(record.anonymousId) : '', reason: check.reason });
  }

  let taskTotal = 0;
  let taskCompleted = 0;
  let assisted = 0;
  const comprehension = {};
  const riskPerception = {};
  const issues = [];
  const coverage = { age80: 0, rural: 0, lowEducation: 0, dialect: 0, noise: 0, typo: 0 };

  for (const record of accepted) {
    if (record.ageBand === '80+' || record.ageBand === '80岁及以上') coverage.age80 += 1;
    if (record.residence === 'rural' || record.residence === '农村') coverage.rural += 1;
    if (record.education === 'low' || record.education === '低学历') coverage.lowEducation += 1;
    if (record.dialect && !['mandarin', '普通话', 'unknown', '未知'].includes(record.dialect)) coverage.dialect += 1;
    if (record.noise === 'noisy' || record.noise === '有噪声') coverage.noise += 1;
    if (record.typoScenario === true) coverage.typo += 1;
    for (const task of record.tasks) {
      taskTotal += 1;
      if (task.completed === true) taskCompleted += 1;
      if (task.assisted === true) assisted += 1;
      const comp = task.comprehension == null ? '未记录' : String(task.comprehension);
      comprehension[comp] = (comprehension[comp] || 0) + 1;
      const risk = task.riskPerception == null ? '未记录' : String(task.riskPerception);
      riskPerception[risk] = (riskPerception[risk] || 0) + 1;
      if (task.issue) issues.push({ anonymousId: record.anonymousId, taskId: task.taskId || '', issue: String(task.issue) });
    }
    for (const issue of record.issues || []) {
      issues.push({ anonymousId: record.anonymousId, taskId: '', issue: String(issue) });
    }
  }

  return {
    submitted: (records || []).length,
    accepted: accepted.length,
    rejected,
    taskTotal,
    taskCompleted,
    completionRate: taskTotal ? Number((taskCompleted / taskTotal).toFixed(4)) : null,
    assisted,
    comprehension,
    riskPerception,
    coverage,
    issues,
    status: accepted.length ? '已有知情同意的匿名任务记录' : '待验证',
    boundary: '没有真实老年用户记录时，只能保留采集格式，不能写成试用已完成'
  };
}

function percentile(values, ratio) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * ratio) - 1)];
}

function summarizeAnonymousLogs(lines) {
  const kept = [];
  let droppedContentFields = 0;
  let ignored = 0;
  for (const line of lines || []) {
    const text = String(line || '').trim();
    if (!text) continue;
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      ignored += 1;
      continue;
    }
    // 匿名问答日志没有 event 字段，只有结果、风险等级和分段耗时。
    // 用服务端总耗时 serverTotalMs 计入，路径记为问答接口，不读取任何正文。
    const isQaLog = parsed && parsed.event === undefined && parsed.timing
      && (parsed.outcome === 'answered' || parsed.outcome === 'error');
    if (isQaLog) {
      for (const key of Object.keys(parsed)) {
        if (LOG_DROP_CONTENT.includes(key)) droppedContentFields += 1;
      }
      const total = Number(parsed.timing.serverTotalMs);
      kept.push({
        requestId: '',
        method: 'POST',
        path: '/api/ai/ask',
        status: parsed.outcome === 'answered' ? 200 : 500,
        durationMs: Number.isFinite(total) ? total : null
      });
      continue;
    }
    if (!parsed || parsed.event !== 'http_request') {
      ignored += 1;
      continue;
    }
    for (const key of Object.keys(parsed)) {
      if (!LOG_KEEP.has(key) && LOG_DROP_CONTENT.includes(key)) droppedContentFields += 1;
    }
    const durationMs = Number(parsed.durationMs);
    kept.push({
      requestId: parsed.requestId || '',
      method: parsed.method || '',
      path: parsed.path || '',
      status: parsed.status ?? '',
      durationMs: Number.isFinite(durationMs) ? durationMs : null
    });
  }

  const byPath = new Map();
  for (const row of kept) {
    const key = `${row.method} ${row.path}`;
    if (!byPath.has(key)) byPath.set(key, []);
    if (row.durationMs != null) byPath.get(key).push(row.durationMs);
  }
  const paths = [...byPath.entries()].map(([path, durations]) => ({
    path,
    count: durations.length,
    p50Ms: percentile(durations, 0.5),
    p95Ms: percentile(durations, 0.95)
  })).sort((a, b) => a.path.localeCompare(b.path));

  const all = kept.map((row) => row.durationMs).filter((value) => value != null);
  return {
    requests: kept.length,
    ignored,
    droppedContentFields,
    p50Ms: percentile(all, 0.5),
    p95Ms: percentile(all, 0.95),
    paths,
    rows: kept,
    boundary: '只保留请求编号、方法、路径、状态和耗时，不保留问题或回答正文'
  };
}

module.exports = {
  buildSignoffRows,
  summarizeSignoff,
  buildGovernanceTrails,
  summarizeTrials,
  validateTrialRecord,
  summarizeAnonymousLogs,
  toCsv,
  SIGNOFF_COLUMNS
};
