import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Button, Card, Empty, Input, Modal, Select, Spin, Tag, message } from 'antd';
import {
  ApartmentOutlined,
  CheckCircleOutlined,
  ExperimentOutlined,
  FileTextOutlined,
  HistoryOutlined,
  LinkOutlined,
  MessageOutlined,
  ReadOutlined,
  ReloadOutlined,
  SearchOutlined,
  WarningOutlined
} from '@ant-design/icons';
import request from '../../api/request';
import { useAuth } from '../../context/AuthContext';
import RetrievalTraceCard from '../ai/RetrievalTraceCard';
import './KnowledgeWiki.css';

const RISK_META = {
  emergency: ['急症急救', 'red'],
  high: ['高危谨慎', 'orange'],
  normal: ['健康科普', 'green']
};

const LAB_SAMPLES = [
  '高血压患者饮食要注意什么？',
  '房颤老人吃抗凝药和心力衰竭怎么管理？',
  '老年慢阻肺平时怎么呼吸康复？',
  '降压药漏服了一次怎么办？',
  '老人胸口剧痛出大汗怎么办？'
];

function getSourceBadgeLabel(url) {
  if (/zenodo\.org/i.test(url)) return 'Zenodo ↗';
  if (/github\.com/i.test(url)) return 'GitHub ↗';
  return 'DOI 溯源 ↗';
}

export default function KnowledgeWiki({ initialSlug = '' }) {
  const navigate = useNavigate();
  const { user, isGuest } = useAuth();

  const [indexData, setIndexData] = useState(null);
  const [selectedSlug, setSelectedSlug] = useState(initialSlug);
  const [pageDetail, setPageDetail] = useState(null);
  const [loadingIndex, setLoadingIndex] = useState(true);
  const [loadingPage, setLoadingPage] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [activeCategory, setActiveCategory] = useState('全部');

  // 三层检索实验室
  const [showLab, setShowLab] = useState(false);
  const [labQuery, setLabQuery] = useState('高血压患者饮食要注意什么？');
  const [labMode, setLabMode] = useState('layered');
  const [labLoading, setLabLoading] = useState(false);
  const [labResult, setLabResult] = useState(null);

  // 维护日志与健康度弹窗
  const [showLogModal, setShowLogModal] = useState(false);
  const [wikiLog, setWikiLog] = useState('');
  const [rebuilding, setRebuilding] = useState(false);

  const loadIndex = useCallback(async () => {
    setLoadingIndex(true);
    try {
      const res = await request.get('/api/wiki/index');
      if (res.data?.success) {
        const data = res.data.data;
        setIndexData(data);
        setSelectedSlug((prev) => prev || initialSlug || data.pages?.[0]?.slug || '');
      }
    } catch (err) {
      message.error('加载健康百科索引失败');
    } finally {
      setLoadingIndex(false);
    }
  }, [initialSlug]);

  const loadPage = useCallback(async (slug) => {
    if (!slug) return;
    setLoadingPage(true);
    try {
      const res = await request.get(`/api/wiki/pages/${slug}`);
      if (res.data?.success) {
        setPageDetail(res.data.data);
      }
    } catch (err) {
      message.error('读取百科词条失败');
    } finally {
      setLoadingPage(false);
    }
  }, []);

  useEffect(() => {
    loadIndex();
  }, [loadIndex]);

  useEffect(() => {
    if (initialSlug) setSelectedSlug(initialSlug);
  }, [initialSlug]);

  useEffect(() => {
    if (selectedSlug) loadPage(selectedSlug);
  }, [selectedSlug, loadPage]);

  const selectTopic = (slug) => {
    setSelectedSlug(slug);
    navigate(`/wiki/${slug}`);
  };

  const openLogModal = async () => {
    setShowLogModal(true);
    try {
      const res = await request.get('/api/wiki/log');
      if (res.data?.success) setWikiLog(res.data.data.log || '');
    } catch (err) {
      setWikiLog('暂时无法读取维护日志。');
    }
  };

  const handleRebuild = async () => {
    setRebuilding(true);
    try {
      const res = await request.post('/api/wiki/rebuild', {});
      if (res.data?.success) {
        message.success('三层知识百科与索引已重新编译');
        await loadIndex();
        if (selectedSlug) await loadPage(selectedSlug);
      }
    } catch (err) {
      message.error(err.response?.data?.message || '重建失败，请稍后重试');
    } finally {
      setRebuilding(false);
    }
  };

  const runLabSearch = async (overrideQuery) => {
    const q = String(overrideQuery !== undefined ? overrideQuery : labQuery).trim();
    if (!q) {
      message.warning('请输入要测试的健康问题');
      return;
    }
    if (overrideQuery !== undefined) setLabQuery(q);
    setLabLoading(true);
    try {
      const res = await request.get('/api/wiki/search', { params: { q, mode: labMode } });
      if (res.data?.success) {
        setLabResult(res.data.data);
      }
    } catch (err) {
      message.error('三层检索试跑失败');
    } finally {
      setLabLoading(false);
    }
  };

  const categories = useMemo(() => ['全部', ...(indexData?.categories || [])], [indexData]);

  const filteredPages = useMemo(() => {
    const pages = indexData?.pages || [];
    const kw = keyword.trim().toLowerCase();
    return pages.filter((p) => {
      if (activeCategory !== '全部' && p.category !== activeCategory) return false;
      if (!kw) return true;
      const haystack = [p.title, p.category, p.summary, ...(p.aliases || []), ...(p.keywords || [])]
        .join(' ')
        .toLowerCase();
      return haystack.includes(kw);
    });
  }, [indexData, keyword, activeCategory]);

  const lintStats = indexData?.lint?.stats;
  const platformStats = indexData?.corpusBreakdown?.byPlatform;

  return (
    <div className="wiki-page">
      <header className="module-header">
        <div className="module-header__main">
          <span className="module-header__kicker"><ReadOutlined /> 三层健康百科</span>
          <h2>先看索引定位，再读专题综述，关键问题核验原文</h2>
          <p>
            已收录 <strong>{indexData?.totalPages || 0}</strong> 篇 LLM Wiki 专题词条，
            汇总 <strong>{indexData?.totalSourceDocs || 0}</strong> 条权威知识依据，覆盖 {indexData?.categories?.length || 0} 大健康分类。
          </p>
          {platformStats && (
            <div className="wiki-corpus-pills" aria-label="多源循证语料分布">
              <span>顶刊文献 <strong>{platformStats.journals || 0}</strong> 篇</span>
              <span>Zenodo 研究 <strong>{platformStats.zenodo || 0}</strong> 条</span>
              <span>GitHub 图谱与问答 <strong>{(platformStats.githubKg || 0) + (platformStats.githubQa || 0)}</strong> 条</span>
              <span>老年常用药库 <strong>{platformStats.drugs || 0}</strong> 种</span>
            </div>
          )}
        </div>
        <div className="module-header__actions">
          <Button
            type={showLab ? 'primary' : 'default'}
            size="large"
            icon={<ExperimentOutlined />}
            onClick={() => setShowLab((v) => !v)}
          >
            {showLab ? '收起检索试跑' : '三层检索试跑'}
          </Button>
          <Button size="large" icon={<HistoryOutlined />} onClick={openLogModal}>
            维护日志
          </Button>
          {user && !isGuest && (
            <Button size="large" icon={<ReloadOutlined />} loading={rebuilding} onClick={handleRebuild}>
              重建索引
            </Button>
          )}
        </div>
      </header>

      {showLab && (
        <Card className="surface-card wiki-lab-card" title={<><ApartmentOutlined /> 三层检索链路实验室（Index → LLM Wiki → RAG）</>}>
          <div className="wiki-lab-controls">
            <Input
              size="large"
              value={labQuery}
              onChange={(e) => setLabQuery(e.target.value)}
              onPressEnter={() => runLabSearch()}
              placeholder="输入任意老年健康问题，观察第一层索引、第二层 Wiki 与第三层 RAG 的级联过程"
              aria-label="检索试跑问题输入框"
            />
            <Select
              size="large"
              value={labMode}
              onChange={setLabMode}
              style={{ minWidth: 210 }}
              options={[
                { value: 'layered', label: '智能级联（默认）' },
                { value: 'layered_full', label: '三层全融合' },
                { value: 'wiki_only', label: '仅 Index + Wiki' }
              ]}
            />
            <Button type="primary" size="large" icon={<SearchOutlined />} loading={labLoading} onClick={() => runLabSearch()}>
              运行检索
            </Button>
          </div>
          <div className="wiki-lab-samples">
            <span>典型测试题：</span>
            {LAB_SAMPLES.map((q) => (
              <button key={q} type="button" onClick={() => runLabSearch(q)}>{q}</button>
            ))}
          </div>
          {labResult && (
            <div className="wiki-lab-result">
              <RetrievalTraceCard trace={labResult.retrievalTrace} defaultExpanded />
            </div>
          )}
        </Card>
      )}

      {loadingIndex ? (
        <div className="module-loading"><Spin size="large" /></div>
      ) : (
        <div className="wiki-layout">
          <aside className="wiki-index-col" aria-label="第一层索引目录">
            <Card className="surface-card wiki-index-card">
              <div className="wiki-index-head">
                <span className="wiki-layer-tag wiki-layer-tag--index">Layer 1 · Index 索引目录</span>
                <Input
                  allowClear
                  size="large"
                  prefix={<SearchOutlined />}
                  placeholder="搜索专题或症状关键词…"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  aria-label="筛选百科目录"
                />
                <div className="wiki-category-chips" role="tablist" aria-label="按健康分类筛选">
                  {categories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      className={activeCategory === cat ? 'is-active' : ''}
                      onClick={() => setActiveCategory(cat)}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              <div className="wiki-topic-list">
                {filteredPages.length === 0 ? (
                  <Empty description="没有匹配的百科专题" />
                ) : (
                  filteredPages.map((item) => {
                    const [riskText, riskColor] = RISK_META[item.riskLevel] || ['科普', 'green'];
                    return (
                      <button
                        key={item.slug}
                        type="button"
                        className={`wiki-topic-item ${selectedSlug === item.slug ? 'is-active' : ''}`}
                        onClick={() => selectTopic(item.slug)}
                      >
                        <div className="wiki-topic-item__top">
                          <strong>{item.title}</strong>
                          <Tag color={riskColor}>{riskText}</Tag>
                        </div>
                        <p>{item.summary}</p>
                        <div className="wiki-topic-item__meta">
                          <span>{item.category}</span>
                          <span>依据 {item.sourceCount} 条</span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </Card>
          </aside>

          <section className="wiki-reader-col" aria-label="第二层 Wiki 专题正文">
            <Card className="surface-card wiki-reader-card">
              {loadingPage ? (
                <div className="module-loading"><Spin size="large" /></div>
              ) : !pageDetail ? (
                <Empty description="请从左侧目录选择一篇健康百科专题" />
              ) : (
                <article className="wiki-article">
                  <div className="wiki-article__head">
                    <div className="wiki-article__badges">
                      <span className="wiki-layer-tag wiki-layer-tag--wiki">Layer 2 · LLM Wiki 专题</span>
                      <Tag>{pageDetail.category}</Tag>
                      <Tag color={(RISK_META[pageDetail.riskLevel] || [])[1] || 'green'}>
                        {(RISK_META[pageDetail.riskLevel] || ['健康科普'])[0]}
                      </Tag>
                    </div>
                    <Button
                      type="primary"
                      size="large"
                      icon={<MessageOutlined />}
                      onClick={() => navigate(`/ai?q=${encodeURIComponent(`请详细介绍一下${pageDetail.title}`)}`)}
                    >
                      就本专题向 AI 提问
                    </Button>
                  </div>

                  <h1>{pageDetail.title}</h1>

                  <div className="wiki-summary-box">
                    <strong><CheckCircleOutlined /> 核心结论</strong>
                    <p>{pageDetail.summary}</p>
                  </div>

                  {pageDetail.actions?.length > 0 && (
                    <div className="wiki-section">
                      <h3>日常操作要点</h3>
                      <ul>
                        {pageDetail.actions.map((item, idx) => <li key={idx}>{item}</li>)}
                      </ul>
                    </div>
                  )}

                  {pageDetail.metrics?.length > 0 && (
                    <div className="wiki-section">
                      <h3>关键指标与阈值</h3>
                      <div className="wiki-metrics-grid">
                        {pageDetail.metrics.map((m, idx) => (
                          <div key={idx} className="wiki-metric-pill">{m}</div>
                        ))}
                      </div>
                    </div>
                  )}

                  {pageDetail.warnings?.length > 0 && (
                    <div className="wiki-section wiki-warning-box">
                      <h3><WarningOutlined /> 安全禁忌与注意事项</h3>
                      <ul>
                        {pageDetail.warnings.map((w, idx) => <li key={idx}>{w}</li>)}
                      </ul>
                    </div>
                  )}

                  {pageDetail.seekDoctor && (
                    <div className="wiki-doctor-box">
                      <strong><WarningOutlined /> 何时必须就医</strong>
                      <p>{pageDetail.seekDoctor}</p>
                    </div>
                  )}

                  {pageDetail.relatedPages?.length > 0 && (
                    <div className="wiki-section">
                      <h3><LinkOutlined /> 关联健康百科</h3>
                      <div className="wiki-related-grid">
                        {pageDetail.relatedPages.map((rel) => (
                          <button
                            key={rel.slug}
                            type="button"
                            className="wiki-related-card"
                            onClick={() => selectTopic(rel.slug)}
                          >
                            <strong>{rel.title}</strong>
                            <span>{rel.category}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {(pageDetail.rawSourceItems?.length > 0 || pageDetail.rawSources?.length > 0) && (
                    <div className="wiki-section wiki-sources-box">
                      <span className="wiki-layer-tag wiki-layer-tag--rag">Layer 3 · 底层权威来源依据</span>
                      <ol>
                        {(pageDetail.rawSourceItems?.length
                          ? pageDetail.rawSourceItems
                          : pageDetail.rawSources.map((text) => ({ text, url: '' }))
                        ).map((src, idx) => (
                          <li key={idx}>
                            <span>{src.text}</span>
                            {src.url && (
                              <a
                                href={src.url}
                                target="_blank"
                                rel="noreferrer"
                                className="wiki-doi-link"
                              >
                                {getSourceBadgeLabel(src.url)}
                              </a>
                            )}
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                </article>
              )}
            </Card>
          </section>
        </div>
      )}

      <Modal
        title={<><FileTextOutlined /> Wiki 维护日志与健康检查</>}
        open={showLogModal}
        onCancel={() => setShowLogModal(false)}
        footer={null}
        width={680}
      >
        {lintStats && (
          <Alert
            type={indexData?.lint?.healthy ? 'success' : 'warning'}
            showIcon
            style={{ marginBottom: 16 }}
            message={indexData?.lint?.healthy ? '百科索引健康检查通过（0 断链 · 0 孤岛 · 0 缺来源）' : '发现需要关注的索引问题'}
            description={`专题数：${lintStats.pages} ｜ 分类数：${lintStats.categories} ｜ 关联原始知识：${lintStats.totalSourceDocs} 条`}
          />
        )}
        <pre className="wiki-log-pre">{wikiLog || '暂无记录'}</pre>
      </Modal>
    </div>
  );
}
