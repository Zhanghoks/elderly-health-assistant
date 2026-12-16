import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert, Button, Card, DatePicker, Empty, Input, Modal, Pagination, Select, Spin, Tag, Tooltip, message
} from 'antd';
import {
  AuditOutlined, CheckOutlined, ClockCircleOutlined, CloudUploadOutlined, EditOutlined,
  FileAddOutlined, HistoryOutlined, ReloadOutlined, SafetyCertificateOutlined, StopOutlined, SyncOutlined
} from '@ant-design/icons';
import dayjs from 'dayjs';
import request from '../../api/request';
import { useAuth } from '../../context/AuthContext';
import './KnowledgeGovernance.css';

const STATUS = {
  draft: ['草稿', 'gold'], published: ['已发布', 'green'], deprecated: ['已停用', 'default'],
  unreviewed: ['待初审', 'orange'], pending_second_review: ['待复审', 'blue'],
  approved: ['双人审核通过', 'green'], rejected: ['已退回', 'red'], disputed: ['意见不一致', 'purple'],
  pending: ['待生成', 'orange'], ready: ['向量有效', 'green'], failed: ['生成失败', 'red'],
  verified: ['已登记核验', 'green'], unverified: ['未核验', 'orange']
};

const SOURCE_TYPE_OPTIONS = [
  { value: 'official', label: '官方机构' },
  { value: 'guideline', label: '权威指南/专家共识' },
  { value: 'peer_reviewed', label: '同行评议研究' },
  { value: 'drug', label: '药品说明书/药物库' },
  { value: 'dataset', label: '开放数据集/知识图谱' },
  { value: 'community_qa', label: '社区问答' },
  { value: 'custom', label: '自定义资料' }
];

const SOURCE_TYPE_LABELS = Object.fromEntries(SOURCE_TYPE_OPTIONS.map((item) => [item.value, item.label]));
const LINK_REQUIRED_TYPES = new Set(['official', 'guideline', 'peer_reviewed']);

const EMPTY_FORM = {
  title: '', content: '', category: '预防保健', source: '', sourceType: 'custom',
  sourceUrl: '', sourcePublisher: '', sourcePublishedAt: null, applicableScope: '',
  nextReviewAt: null, authority: 1, reason: ''
};

function Label({ value }) {
  const [text, color] = STATUS[value] || [value || '未设置', 'default'];
  return <Tag color={color}>{text}</Tag>;
}

function person(value) {
  return value?.firstName || value?.username || '—';
}

function formatDate(value) {
  return value ? dayjs(value).format('YYYY-MM-DD') : '—';
}

function toIsoOrNull(value) {
  if (!value) return null;
  const parsed = dayjs.isDayjs(value) ? value : dayjs(value);
  return parsed.isValid() ? parsed.toISOString() : null;
}

function missingQualityFields(entry) {
  const missing = [];
  if (!entry.source?.trim()) missing.push('来源');
  if (!entry.sourcePublisher?.trim()) missing.push('发布机构');
  if (!entry.sourcePublishedAt) missing.push('来源发布日期');
  if (!entry.applicableScope?.trim()) missing.push('适用范围');
  if (!entry.nextReviewAt) missing.push('下次复审日期');
  if (LINK_REQUIRED_TYPES.has(entry.sourceType) && !/^https?:\/\//i.test(entry.sourceUrl || '')) missing.push('可核验的来源链接');
  return missing;
}

export default function KnowledgeGovernance() {
  const { user, fetchCurrentUser } = useAuth();
  const isAdmin = user?.role === 'admin';
  const canEdit = ['editor', 'admin'].includes(user?.role);
  const canReview = ['reviewer', 'admin'].includes(user?.role);
  const [activeTab, setActiveTab] = useState('tasks');
  const [stats, setStats] = useState({});
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({ status: 'draft', reviewStatus: undefined, sourceType: undefined, q: '' });
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState(null);
  const [comment, setComment] = useState('');
  const [actionLoading, setActionLoading] = useState('');
  const [editor, setEditor] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [users, setUsers] = useState([]);
  const [assignment, setAssignment] = useState({ reviewerIds: [], reviewDueAt: null });
  const [verifyForm, setVerifyForm] = useState({ userId: undefined, role: 'reviewer', organization: '', professionalTitle: '', credentialReference: '', note: '' });
  const [logs, setLogs] = useState([]);

  const loadStats = useCallback(async () => {
    const response = await request.get('/api/knowledge/stats');
    if (response.data.success) setStats(response.data.data);
  }, []);

  const loadItems = useCallback(async () => {
    setLoading(true);
    try {
      const response = await request.get('/api/knowledge', {
        params: {
          ...filters,
          q: filters.q?.trim() || undefined,
          page,
          limit: 30
        }
      });
      if (response.data.success) {
        setItems(response.data.data.items);
        setTotal(response.data.data.pagination.total);
      }
    } catch (error) {
      message.error(error.response?.data?.message || '知识列表加载失败');
    } finally {
      setLoading(false);
    }
  }, [filters, page]);

  const loadUsers = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const response = await request.get('/api/knowledge/reviewers');
      if (response.data.success) setUsers(response.data.data.items);
    } catch (error) {
      message.error(error.response?.data?.message || '审核员列表加载失败');
    }
  }, [isAdmin]);

  const loadLogs = useCallback(async () => {
    try {
      const response = await request.get('/api/knowledge/logs', { params: { limit: 100 } });
      if (response.data.success) setLogs(response.data.data.items);
    } catch (error) {
      message.error(error.response?.data?.message || '审计日志加载失败');
    }
  }, []);

  useEffect(() => { loadItems().catch(() => {}); }, [loadItems]);
  useEffect(() => { loadStats().catch(() => {}); }, [loadStats]);
  useEffect(() => { if (activeTab === 'reviewers') loadUsers(); }, [activeTab, loadUsers]);
  useEffect(() => { if (activeTab === 'logs') loadLogs(); }, [activeTab, loadLogs]);

  const verifiedReviewers = useMemo(() => users.filter((entry) =>
    ['reviewer', 'admin'].includes(entry.role) && entry.medicalReview?.status === 'verified'
  ), [users]);

  const refresh = async () => {
    await Promise.all([loadItems(), loadStats()]);
    if (isAdmin) await loadUsers();
  };

  const openDetail = async (entry) => {
    setComment('');
    setActionLoading('detail');
    try {
      const response = await request.get(`/api/knowledge/${entry._id}/history`);
      if (response.data.success) {
        setDetail(response.data.data);
        setAssignment({
          reviewerIds: response.data.data.entry.assignedReviewers?.map((reviewer) => reviewer._id || reviewer) || [],
          reviewDueAt: response.data.data.entry.reviewDueAt ? dayjs(response.data.data.entry.reviewDueAt) : null
        });
        if (isAdmin) await loadUsers();
      }
    } catch (error) {
      message.error(error.response?.data?.message || '版本详情加载失败');
    } finally {
      setActionLoading('');
    }
  };

  const runAction = async (key, method, url, body = {}, keepOpen = true) => {
    setActionLoading(key);
    try {
      const response = await request[method](url, body);
      if (response.data.success) {
        message.success(response.data.message);
        await refresh();
        if (keepOpen && detail) await openDetail(detail.entry);
        else setDetail(null);
        return true;
      }
    } catch (error) {
      message.error(error.response?.data?.message || '操作失败，请刷新后重试');
    } finally {
      setActionLoading('');
    }
    return false;
  };

  const openEditor = (entry = null) => {
    setEditor(entry || {});
    setForm(entry ? {
      title: entry.title, content: entry.content, category: entry.category,
      source: entry.source || '', sourceType: entry.sourceType || 'custom',
      sourceUrl: entry.sourceUrl || '', sourcePublisher: entry.sourcePublisher || '',
      sourcePublishedAt: entry.sourcePublishedAt ? dayjs(entry.sourcePublishedAt) : null,
      applicableScope: entry.applicableScope || '',
      nextReviewAt: entry.nextReviewAt ? dayjs(entry.nextReviewAt) : null,
      authority: entry.authority || 1, reason: ''
    } : EMPTY_FORM);
  };

  const saveDraft = async () => {
    if (!form.title.trim() || !form.content.trim() || !form.category) {
      message.warning('请填写标题、正文和分类');
      return;
    }
    const isRevision = Boolean(editor?._id);
    const payload = {
      ...form,
      sourcePublishedAt: toIsoOrNull(form.sourcePublishedAt),
      nextReviewAt: toIsoOrNull(form.nextReviewAt)
    };
    const saved = await runAction('save', isRevision ? 'put' : 'post',
      isRevision ? `/api/knowledge/${editor._id}` : '/api/knowledge', payload, false);
    if (saved) setEditor(null);
  };

  const submitVerification = async () => {
    if (!verifyForm.userId) return message.warning('请选择需要核验的人员');
    const verified = await runAction('verify', 'put', `/api/knowledge/reviewers/${verifyForm.userId}/verification`, { ...verifyForm, decision: 'verified' });
    if (verified) {
      setVerifyForm((current) => ({ ...current, credentialReference: '' }));
      await fetchCurrentUser();
    }
  };

  const entry = detail?.entry;
  const taskContent = (
    <>
      <div className="governance-toolbar">
        <div className="governance-filters">
          <Select aria-label="按版本状态筛选" value={filters.status} onChange={(status) => { setPage(1); setFilters((old) => ({ ...old, status })); }}
            options={[{ value: 'draft', label: '草稿' }, { value: 'published', label: '已发布' }, { value: 'deprecated', label: '已停用' }, { value: 'all', label: '全部版本' }]} />
          <Select aria-label="按审核状态筛选" allowClear placeholder="全部审核状态" value={filters.reviewStatus}
            onChange={(reviewStatus) => { setPage(1); setFilters((old) => ({ ...old, reviewStatus })); }}
            options={['unreviewed', 'pending_second_review', 'disputed', 'approved', 'rejected'].map((value) => ({ value, label: STATUS[value][0] }))} />
          <Select aria-label="按来源类型筛选" allowClear placeholder="全部来源" value={filters.sourceType}
            onChange={(sourceType) => { setPage(1); setFilters((old) => ({ ...old, sourceType })); }}
            options={SOURCE_TYPE_OPTIONS} />
          <Input allowClear placeholder="搜索标题、来源或标签…" style={{ width: 220 }} value={filters.q}
            onChange={(e) => { setPage(1); setFilters((old) => ({ ...old, q: e.target.value })); }}
            aria-label="按关键词筛选知识" />
          <Button icon={<ReloadOutlined />} onClick={refresh}>刷新</Button>
        </div>
        {canEdit && <Button type="primary" icon={<FileAddOutlined />} onClick={() => openEditor()}>新增知识草稿</Button>}
      </div>
      {canReview && user?.medicalReview?.status !== 'verified' && (
        <Alert type="warning" showIcon message="当前账号尚未完成医学资质人工核验登记，暂时不能提交审核。" />
      )}
      {loading ? <div className="governance-loading"><Spin size="large" /></div> : items.length ? (
        <div className="knowledge-list">
          {items.map((item) => (
            <button className="knowledge-row" key={item._id} onClick={() => openDetail(item)}>
              <div className="knowledge-row__main">
                <div className="knowledge-row__title"><strong>{item.title}</strong><span>v{item.version}</span></div>
                <p>{item.content}</p>
                <div className="knowledge-row__meta">
                  {item.category} · {SOURCE_TYPE_LABELS[item.sourceType] || item.sourceType || '未分层'} · {item.source || '未填写来源'} · 提交人 {person(item.createdBy)}
                </div>
              </div>
              <div className="knowledge-row__tags"><Label value={item.status} /><Label value={item.reviewStatus} />{item.embeddingSyncStatus && <Label value={item.embeddingSyncStatus} />}</div>
            </button>
          ))}
        </div>
      ) : <Empty description="当前筛选条件下没有知识版本" />}
      <Pagination current={page} pageSize={30} total={total} showSizeChanger={false} onChange={setPage} hideOnSinglePage />
    </>
  );

  const reviewerContent = (
    <div className="reviewer-layout">
      <Alert type="info" showIcon message="这里记录的是项目内部人工核验，不是外部医学认证。证件引用只保存 SHA-256 哈希，不保存完整证件号。" />
      <Card title="审核员资质人工核验登记" className="verification-card">
        <div className="verification-form">
          <Select placeholder="选择人员" value={verifyForm.userId} onChange={(userId) => {
            const selected = users.find((candidate) => candidate._id === userId);
            setVerifyForm({
              userId, role: selected?.role === 'admin' ? 'admin' : 'reviewer',
              organization: selected?.medicalReview?.organization || '',
              professionalTitle: selected?.medicalReview?.professionalTitle || '',
              credentialReference: '', note: selected?.medicalReview?.note || ''
            });
          }} options={users.map((candidate) => ({ value: candidate._id, label: `${person(candidate)}（${candidate.username}｜${candidate.role}）` }))} />
          <Select value={verifyForm.role} onChange={(role) => setVerifyForm((old) => ({ ...old, role }))}
            options={[{ value: 'reviewer', label: '审核员' }, { value: 'admin', label: '管理员兼审核员' }]} />
          <Input placeholder="执业／工作机构" value={verifyForm.organization} onChange={(event) => setVerifyForm((old) => ({ ...old, organization: event.target.value }))} />
          <Input placeholder="专业职称，如主治医师、执业药师" value={verifyForm.professionalTitle} onChange={(event) => setVerifyForm((old) => ({ ...old, professionalTitle: event.target.value }))} />
          <Input.Password placeholder="证件引用（仅哈希保存，每次重新填写）" value={verifyForm.credentialReference} onChange={(event) => setVerifyForm((old) => ({ ...old, credentialReference: event.target.value }))} />
          <Input.TextArea rows={3} placeholder="人工核验说明、材料来源和复核备注" value={verifyForm.note} onChange={(event) => setVerifyForm((old) => ({ ...old, note: event.target.value }))} />
          <Button type="primary" icon={<SafetyCertificateOutlined />} loading={actionLoading === 'verify'} onClick={submitVerification}>登记核验通过</Button>
        </div>
      </Card>
      <div className="reviewer-list">
        {verifiedReviewers.map((reviewer) => <div key={reviewer._id}><strong>{person(reviewer)}</strong><Label value="verified" /><span>{reviewer.medicalReview.organization} · {reviewer.medicalReview.professionalTitle}</span></div>)}
        {!verifiedReviewers.length && <Empty description="尚无完成核验登记的审核员" />}
      </div>
    </div>
  );

  const logContent = (
    <div className="audit-list">
      {logs.map((log) => (
        <div className="audit-row" key={log._id}>
          <AuditOutlined />
          <div><strong>{log.action}</strong><span>{log.knowledgeKey || log.metadata?.targetUser || '系统级记录'}</span><p>{log.reason || '—'}</p></div>
          <time>{dayjs(log.createdAt).format('YYYY-MM-DD HH:mm:ss')}</time>
        </div>
      ))}
      {!logs.length && <Empty description="暂无审计记录" />}
    </div>
  );

  return (
    <div className="governance-page">
      <header className="governance-header">
        <div><span className="section-kicker">KNOWLEDGE GOVERNANCE</span><h1>知识审核与版本治理</h1><p>所有变更保留版本和审计记录；只有双人审核通过并发布的内容进入 RAG。</p></div>
        <SafetyCertificateOutlined />
      </header>
      <div className="governance-stats">
        <Card><span>待初审</span><strong>{stats.review?.unreviewed || 0}</strong></Card>
        <Card><span>待复审</span><strong>{stats.review?.pending_second_review || 0}</strong></Card>
        <Card><span>待裁决</span><strong>{stats.review?.disputed || 0}</strong></Card>
        <Card><span>已发布版本</span><strong>{stats.status?.published || 0}</strong></Card>
        <Card><span>待重建向量</span><strong>{stats.embedding?.pending || 0}</strong></Card>
        <Card><span>逾期任务</span><strong>{stats.overdue || 0}</strong></Card>
      </div>
      <Card className="governance-workbench">
        <div className="governance-tabs" role="tablist">
          <button className={activeTab === 'tasks' ? 'is-active' : ''} onClick={() => setActiveTab('tasks')}><EditOutlined />审核任务</button>
          {isAdmin && <button className={activeTab === 'reviewers' ? 'is-active' : ''} onClick={() => setActiveTab('reviewers')}><SafetyCertificateOutlined />审核员资质</button>}
          <button className={activeTab === 'logs' ? 'is-active' : ''} onClick={() => setActiveTab('logs')}><HistoryOutlined />审计日志</button>
        </div>
        {activeTab === 'tasks' ? taskContent : activeTab === 'reviewers' ? reviewerContent : logContent}
      </Card>

      <Modal open={Boolean(detail)} title={entry ? `${entry.title} · v${entry.version}` : '知识详情'} onCancel={() => setDetail(null)} footer={null} width={920}>
        {entry && <div className="knowledge-detail">
          <div className="detail-tags"><Label value={entry.status} /><Label value={entry.reviewStatus} />{entry.embeddingSyncStatus && <Label value={entry.embeddingSyncStatus} />}</div>
          <dl className="detail-meta">
            <div><dt>分类</dt><dd>{entry.category}</dd></div>
            <div><dt>来源层级</dt><dd>{SOURCE_TYPE_LABELS[entry.sourceType] || entry.sourceType || '未设置'}</dd></div>
            <div><dt>来源</dt><dd>{entry.source || '—'}</dd></div>
            <div><dt>发布机构</dt><dd>{entry.sourcePublisher || '—'}</dd></div>
            <div><dt>来源发布日期</dt><dd>{formatDate(entry.sourcePublishedAt)}</dd></div>
            <div><dt>下次内容复审日期</dt><dd>{formatDate(entry.nextReviewAt)}</dd></div>
            <div><dt>适用范围</dt><dd>{entry.applicableScope || '—'}</dd></div>
            <div><dt>审核任务期限</dt><dd>{entry.reviewDueAt ? dayjs(entry.reviewDueAt).format('YYYY-MM-DD') : '未设置'}</dd></div>
            <div><dt>提交人</dt><dd>{person(entry.createdBy)}</dd></div>
            <div><dt>初审／复审</dt><dd>{person(entry.firstReviewedBy)}／{person(entry.reviewedBy)}</dd></div>
            <div><dt>初审意见</dt><dd>{entry.firstReviewComment || '—'}</dd></div>
            <div><dt>复审意见</dt><dd>{entry.reviewComment || '—'}</dd></div>
            {entry.adjudicatedBy && <div><dt>第三人裁决</dt><dd>{person(entry.adjudicatedBy)}：{entry.adjudicationDecision === 'approved' ? '通过' : '退回'}{entry.adjudicationComment ? `，${entry.adjudicationComment}` : ''}</dd></div>}
            <div><dt>正文哈希</dt><dd>{entry.contentHash || '—'}</dd></div>
          </dl>
          {entry.status === 'draft' && missingQualityFields(entry).length > 0 && (
            <Alert
              type="warning"
              showIcon
              message={`审核通过前需补全：${missingQualityFields(entry).join('、')}`}
            />
          )}
          {entry.sourceUrl && <a href={entry.sourceUrl} target="_blank" rel="noreferrer">打开原始来源</a>}
          <div className="detail-content">{entry.content}</div>
          {entry.embeddingError && <Alert type="error" message={entry.embeddingError} />}

          {isAdmin && entry.status === 'draft' && entry.reviewStatus === 'unreviewed' && <div className="assignment-panel">
            <h3>分配双人审核</h3>
            <Select mode="multiple" maxCount={2} placeholder="选择两名已核验审核员" value={assignment.reviewerIds}
              onChange={(reviewerIds) => setAssignment((old) => ({ ...old, reviewerIds }))}
              options={verifiedReviewers.map((reviewer) => ({ value: reviewer._id, label: `${person(reviewer)}｜${reviewer.medicalReview.professionalTitle}` }))} />
            <DatePicker value={assignment.reviewDueAt} onChange={(reviewDueAt) => setAssignment((old) => ({ ...old, reviewDueAt }))} placeholder="审核期限" />
            <Button icon={<ClockCircleOutlined />} loading={actionLoading === 'assign'} onClick={() => runAction('assign', 'put', `/api/knowledge/${entry._id}/assignment`, {
              reviewerIds: assignment.reviewerIds, reviewDueAt: assignment.reviewDueAt?.toISOString()
            })}>保存分配</Button>
          </div>}

          {canReview && <div className="review-panel">
            <Input.TextArea rows={3} value={comment} onChange={(event) => setComment(event.target.value)} placeholder="审核意见（建议填写事实依据、修改要求或退回原因）" />
            <div className="detail-actions">
              {entry.status === 'draft' && ['unreviewed', 'pending_second_review'].includes(entry.reviewStatus) && <>
                <Button type="primary" icon={<CheckOutlined />} loading={actionLoading === 'approved'} onClick={() => runAction('approved', 'post', `/api/knowledge/${entry._id}/review`, { decision: 'approved', comment })}>{entry.reviewStatus === 'unreviewed' ? '初审通过' : '复审通过'}</Button>
                <Button danger icon={<StopOutlined />} loading={actionLoading === 'rejected'} onClick={() => runAction('rejected', 'post', `/api/knowledge/${entry._id}/review`, { decision: 'rejected', comment })}>退回修订</Button>
              </>}
              {entry.status === 'draft' && entry.reviewStatus === 'disputed' && <>
                <Button type="primary" icon={<CheckOutlined />} loading={actionLoading === 'adjudicate-approved'} onClick={() => runAction('adjudicate-approved', 'post', `/api/knowledge/${entry._id}/adjudication`, { decision: 'approved', comment })}>裁决通过</Button>
                <Button danger icon={<StopOutlined />} loading={actionLoading === 'adjudicate-rejected'} onClick={() => runAction('adjudicate-rejected', 'post', `/api/knowledge/${entry._id}/adjudication`, { decision: 'rejected', comment })}>裁决退回</Button>
              </>}
              {entry.status === 'draft' && entry.reviewStatus === 'approved' && <Button type="primary" icon={<CloudUploadOutlined />} loading={actionLoading === 'publish'} onClick={() => runAction('publish', 'post', `/api/knowledge/${entry._id}/publish`, { reason: comment || '工作台审核发布' })}>发布此版本</Button>}
              {entry.status === 'deprecated' && entry.reviewStatus === 'approved' && <Button icon={<HistoryOutlined />} loading={actionLoading === 'rollback'} onClick={() => runAction('rollback', 'post', `/api/knowledge/${entry._id}/rollback`, { reason: comment || '工作台回滚' })}>回滚到此版本</Button>}
              {entry.status === 'published' && <>
                <Tooltip title="按当前正文重新生成向量，防止新旧内容混用"><Button icon={<SyncOutlined />} loading={actionLoading === 'reembed'} onClick={() => runAction('reembed', 'post', `/api/knowledge/${entry._id}/reembed`)}>重建向量</Button></Tooltip>
                <Button danger icon={<StopOutlined />} loading={actionLoading === 'deprecate'} onClick={() => runAction('deprecate', 'post', `/api/knowledge/${entry._id}/deprecate`, { reason: comment || '工作台停用' }, false)}>停用</Button>
              </>}
              {canEdit && <Button icon={<EditOutlined />} onClick={() => openEditor(entry)}>创建修订版本</Button>}
            </div>
          </div>}
          <div className="version-history"><h3>版本链</h3>{detail.versions.map((version) => <button key={version._id} onClick={() => openDetail(version)}><span>v{version.version} · {version.title}</span><Label value={version.status} /></button>)}</div>
        </div>}
      </Modal>

      <Modal open={Boolean(editor)} title={editor?._id ? '创建新修订版本' : '新增知识草稿'} onCancel={() => setEditor(null)} onOk={saveDraft} confirmLoading={actionLoading === 'save'} okText="保存为未审核草稿" width={760}>
        <div className="knowledge-editor">
          <Alert
            type="info"
            showIcon
            message="可先保存草稿；来源、发布机构、来源发布日期、适用范围和下次复审日期是审核通过和发布的必填门槛。社区问答不能作为高风险回答来源。"
          />
          <Input addonBefore="标题" value={form.title} onChange={(event) => setForm((old) => ({ ...old, title: event.target.value }))} />
          <div className="editor-grid"><Input addonBefore="分类" value={form.category} onChange={(event) => setForm((old) => ({ ...old, category: event.target.value }))} />
            <Select value={form.sourceType} onChange={(sourceType) => setForm((old) => ({ ...old, sourceType }))} options={SOURCE_TYPE_OPTIONS} />
            <Select value={form.authority} onChange={(authority) => setForm((old) => ({ ...old, authority }))} options={[1, 2, 3].map((value) => ({ value, label: `权威级别 ${value}` }))} /></div>
          <Input addonBefore="来源" value={form.source} onChange={(event) => setForm((old) => ({ ...old, source: event.target.value }))} />
          <Input addonBefore="网址" placeholder="https://..." value={form.sourceUrl} onChange={(event) => setForm((old) => ({ ...old, sourceUrl: event.target.value }))} />
          <div className="editor-grid editor-grid--quality">
            <Input addonBefore="发布机构" placeholder="发布机构或作者团队" value={form.sourcePublisher}
              onChange={(event) => setForm((old) => ({ ...old, sourcePublisher: event.target.value }))} />
            <DatePicker placeholder="来源发布日期" value={form.sourcePublishedAt}
              onChange={(value) => setForm((old) => ({ ...old, sourcePublishedAt: value }))} />
            <DatePicker placeholder="下次复审日期" value={form.nextReviewAt}
              onChange={(value) => setForm((old) => ({ ...old, nextReviewAt: value }))} />
          </div>
          <Input addonBefore="适用范围" placeholder="如：老年高血压患者的一般健康教育；心衰、肾病患者需个体化评估"
            value={form.applicableScope}
            onChange={(event) => setForm((old) => ({ ...old, applicableScope: event.target.value }))} />
          <Input.TextArea rows={9} placeholder="知识正文" value={form.content} onChange={(event) => setForm((old) => ({ ...old, content: event.target.value }))} />
          <Input.TextArea rows={2} placeholder="新增或修订原因" value={form.reason} onChange={(event) => setForm((old) => ({ ...old, reason: event.target.value }))} />
        </div>
      </Modal>
    </div>
  );
}
