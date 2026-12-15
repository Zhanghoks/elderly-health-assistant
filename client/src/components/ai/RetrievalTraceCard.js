import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Progress, Tag } from 'antd';
import {
  ApartmentOutlined,
  CheckCircleOutlined,
  DownOutlined,
  FileSearchOutlined,
  ReadOutlined,
  RightOutlined,
  ThunderboltOutlined
} from '@ant-design/icons';

const RISK_LABEL = {
  emergency: ['急救', 'red'],
  high: ['高危', 'orange'],
  normal: ['科普', 'green']
};

export default function RetrievalTraceCard({ trace, defaultExpanded = false }) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const navigate = useNavigate();

  if (!trace) return null;

  const l1 = trace.layer1Index || {};
  const l2 = trace.layer2Wiki || {};
  const l3 = trace.layer3Rag || {};

  const isEscalated = Boolean(l2.escalatedToRag);
  const isWikiDirect = l2.status === 'hit' && !isEscalated;

  return (
    <div className="retrieval-trace" aria-label="三层检索链路追溯">
      <div className="retrieval-trace__bar">
        <div className="retrieval-trace__steps">
          <span className={`trace-pill trace-pill--index ${l1.status === 'matched' ? 'is-active' : 'is-muted'}`}>
            <ApartmentOutlined /> ① Index {l1.status === 'matched' ? `${Math.round((l1.topConfidence || 0) * 100)}%` : '未命中'}
          </span>
          <span className="trace-arrow" aria-hidden="true">→</span>
          <span className={`trace-pill trace-pill--wiki ${l2.status === 'hit' ? 'is-active' : 'is-muted'}`}>
            <ReadOutlined /> ② LLM Wiki {l2.pages?.length ? `${l2.pages.length}篇` : '跳过'}
          </span>
          <span className="trace-arrow" aria-hidden="true">→</span>
          <span className={`trace-pill trace-pill--rag ${l3.status === 'executed' ? 'is-active' : 'is-muted'}`}>
            <FileSearchOutlined /> ③ RAG {l3.status === 'executed' ? `${l3.hits?.length || 0}条` : '跳过'}
          </span>
        </div>

        <div className="retrieval-trace__summary">
          {isWikiDirect && (
            <Tag color="green" icon={<ThunderboltOutlined />}>Wiki 直达</Tag>
          )}
          {isEscalated && (
            <Tag color="orange" icon={<CheckCircleOutlined />}>已下钻 RAG 核验</Tag>
          )}
          {typeof trace.totalRetrievalMs === 'number' && (
            <span className="trace-latency">{trace.totalRetrievalMs} ms</span>
          )}
          <button
            type="button"
            className="trace-toggle-btn"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
          >
            {expanded ? <DownOutlined /> : <RightOutlined />}
            <span>{expanded ? '收起三层链路' : '查看三层链路'}</span>
          </button>
        </div>
      </div>

      {expanded && (
        <div className="retrieval-trace__detail">
          <div className="trace-layer-box trace-layer-box--index">
            <div className="trace-layer-box__head">
              <strong>第一层：Index 索引路由</strong>
              {typeof l1.durationMs === 'number' && <span>{l1.durationMs} ms</span>}
            </div>
            <p className="trace-layer-box__reason">{l1.reason}</p>
            {l1.hits?.length > 0 && (
              <div className="trace-layer-box__list">
                {l1.hits.map((hit) => (
                  <div key={hit.slug} className="trace-hit-item">
                    <span>《{hit.title}》</span>
                    <small>置信度 {Math.round((hit.confidence || 0) * 100)}%{hit.matchedTerms?.length ? ` · 命中：${hit.matchedTerms.join('、')}` : ''}</small>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="trace-layer-box trace-layer-box--wiki">
            <div className="trace-layer-box__head">
              <strong>第二层：LLM Wiki 专题百科</strong>
              {typeof l2.durationMs === 'number' && <span>{l2.durationMs} ms</span>}
            </div>
            {typeof l2.coverageScore === 'number' && l2.status === 'hit' && (
              <div className="trace-coverage-row">
                <span>Wiki 覆盖度</span>
                <Progress
                  percent={Math.round(l2.coverageScore * 100)}
                  size="small"
                  strokeColor="#116b5b"
                  style={{ flex: 1, margin: 0 }}
                />
              </div>
            )}
            <p className="trace-layer-box__reason">{l2.cascadeReason}</p>
            {l2.pages?.length > 0 && (
              <div className="trace-wiki-links">
                {l2.pages.map((p) => (
                  <button
                    key={p.slug}
                    type="button"
                    className="trace-wiki-link"
                    onClick={() => navigate(`/wiki/${p.slug}`)}
                  >
                    <ReadOutlined /> 阅读百科：{p.title}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="trace-layer-box trace-layer-box--rag">
            <div className="trace-layer-box__head">
              <strong>第三层：RAG 权威原文检索</strong>
              {l3.status === 'executed' && typeof l3.durationMs === 'number' && <span>{l3.durationMs} ms · {l3.engine}</span>}
            </div>
            <p className="trace-layer-box__reason">{l3.reason}</p>
            {l3.hits?.length > 0 && (
              <div className="trace-layer-box__list">
                {l3.hits.map((doc, idx) => {
                  const [label, color] = RISK_LABEL[doc.riskLevel] || ['科普', 'default'];
                  return (
                    <div key={`${doc.id || doc.title}-${idx}`} className="trace-hit-item">
                      <span>
                        {idx + 1}. {doc.title} <Tag color={color} style={{ marginLeft: 6 }}>{label}</Tag>
                      </span>
                      <small>{doc.source || doc.category} · 得分 {doc.score}</small>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
