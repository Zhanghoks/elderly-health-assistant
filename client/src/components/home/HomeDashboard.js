import React, { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  ApartmentOutlined,
  AppleOutlined,
  ArrowRightOutlined,
  BookOutlined,
  CalendarOutlined,
  CheckOutlined,
  FileSearchOutlined,
  HeartOutlined,
  MedicineBoxOutlined,
  MessageOutlined,
  PlayCircleOutlined,
  ReadOutlined,
  SafetyCertificateOutlined
} from '@ant-design/icons';
import dayjs from 'dayjs';
import BreathingExercise from './BreathingExercise';
import SuccessAnimation from '../common/SuccessAnimation';
import { useAuth } from '../../context/AuthContext';

const actions = [
  { id: 'ai-assistant', icon: MessageOutlined, title: '健康问答', text: '用日常口语描述不适，经三层检索核验后给出清晰可信建议。', accent: 'teal' },
  { id: 'wiki', icon: ReadOutlined, title: '健康百科', text: '15 篇结构化老年健康百科，含指标阈值、禁忌与就医指引。', accent: 'wiki' },
  { id: 'medication-reminder', icon: MedicineBoxOutlined, title: '用药管理', text: '记录服药时间、剂量与注意事项，减少漏服和重复用药。', accent: 'blue' },
  { id: 'diet', icon: AppleOutlined, title: '饮食管理', text: '记录每天三餐与营养比例，查看热量趋势与膳食建议。', accent: 'orange' },
  { id: 'exercise', icon: HeartOutlined, title: '运动指导', text: '记录散步、太极拳等温和运动，循序渐进保持活力。', accent: 'green' },
  { id: 'education', icon: BookOutlined, title: '健康宣教', text: '通过三维分装盒与血压血糖科普视频，直观掌握居家护理。', accent: 'sand' }
];

function getTimeGreeting() {
  const hour = new Date().getHours();
  if (hour < 11) return '早上好';
  if (hour < 14) return '中午好';
  if (hour < 18) return '下午好';
  return '晚上好';
}

const HomeDashboard = ({ onNavigate, username }) => {
  const reduceMotion = useReducedMotion();
  const { isGuest } = useAuth();
  const [checkedIn, setCheckedIn] = useState(() => {
    if (isGuest) return false;
    const today = new Date().toLocaleDateString('zh-CN');
    return window.localStorage.getItem('health-check-in-date') === today;
  });

  const startBreathing = () => {
    document.getElementById('breathing')?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
  };

  const checkIn = () => {
    if (!isGuest) {
      window.localStorage.setItem('health-check-in-date', new Date().toLocaleDateString('zh-CN'));
    }
    setCheckedIn(true);
  };

  return (
    <div className="home-dashboard">
      <motion.section
        className="home-hero"
        initial={reduceMotion ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="home-hero__copy">
          <span className="hero-eyebrow"><SafetyCertificateOutlined /> 康伴 · 每日健康陪伴</span>
          <h2>
            {username ? `${username}，${getTimeGreeting()}。` : `${getTimeGreeting()}。`}
            <br />把健康照顾得简简单单。
          </h2>
          <p>字大清晰、步骤明确。无论是查药品、问症状还是记三餐，常用服务都在手边。</p>
          <div className="home-hero__actions">
            <button className="button button--primary button--large" type="button" onClick={() => onNavigate('ai-assistant')}>
              <MessageOutlined /> 问问健康助手 <ArrowRightOutlined />
            </button>
            <button className="button button--secondary button--large" type="button" onClick={startBreathing}>
              <PlayCircleOutlined /> 做 30 秒呼吸放松
            </button>
          </div>
          <p className="home-hero__note">健康信息仅供参考，急症或持续不适请及时拨打 120 就医。</p>
        </div>

        <div className="home-pulse-card" aria-label="今日健康看板">
          <div className="home-pulse-card__date">
            <span><CalendarOutlined /> {dayjs().format('YYYY年M月D日 dddd')}</span>
            <span>{isGuest ? '游客浏览' : '每日记录'}</span>
          </div>

          <div className="home-checkin-box">
            {checkedIn ? <SuccessAnimation size={52} /> : <span className="home-checkin-box__icon"><CheckOutlined /></span>}
            <div className="home-checkin-box__text">
              <strong>{checkedIn ? '今日已完成健康打卡' : '今天也照顾好自己'}</strong>
              <span>{checkedIn ? '保持好心情，明天继续按节奏来。' : '点一下打卡，记录平稳安心的一天。'}</span>
            </div>
            {!checkedIn && (
              <button className="button button--primary" style={{ minHeight: 42, padding: '6px 16px' }} type="button" onClick={checkIn}>
                打卡
              </button>
            )}
          </div>

          <div className="home-pulse-shortcuts" aria-label="日常健康快捷入口">
            <button type="button" onClick={() => onNavigate('medication-reminder')}>
              <MedicineBoxOutlined style={{ fontSize: 18, color: '#2b548a' }} />
              <span>用药计划</span>
            </button>
            <button type="button" onClick={() => onNavigate('diet')}>
              <AppleOutlined style={{ fontSize: 18, color: '#b55c18' }} />
              <span>记录饮食</span>
            </button>
            <button type="button" onClick={() => onNavigate('exercise')}>
              <HeartOutlined style={{ fontSize: 18, color: '#1b5e4f' }} />
              <span>运动打卡</span>
            </button>
          </div>
        </div>
      </motion.section>

      <section className="three-layer-banner" aria-label="三层知识检索架构说明">
        <div className="three-layer-banner__flow">
          <strong style={{ color: 'var(--color-text)', marginRight: 4 }}>三层安全问答：</strong>
          <span className="layer-badge layer-badge--index"><ApartmentOutlined /> ① Index 索引路由</span>
          <span aria-hidden="true" style={{ color: 'var(--color-muted)' }}>→</span>
          <span className="layer-badge layer-badge--wiki"><ReadOutlined /> ② LLM Wiki 百科综述</span>
          <span aria-hidden="true" style={{ color: 'var(--color-muted)' }}>→</span>
          <span className="layer-badge layer-badge--rag"><FileSearchOutlined /> ③ RAG 权威原文核验</span>
        </div>
        <button className="button button--secondary" type="button" onClick={() => onNavigate('wiki')}>
          进入健康百科 <ArrowRightOutlined />
        </button>
      </section>

      <section className="home-actions" aria-labelledby="quick-actions-title">
        <div className="section-heading">
          <div>
            <span className="section-kicker">常用服务</span>
            <h2 id="quick-actions-title">您今天想做什么？</h2>
          </div>
          <span>轻点卡片即可进入对应服务</span>
        </div>
        <div className="action-grid">
          {actions.map(({ id, icon: Icon, title, text, accent }, index) => (
            <motion.button
              type="button"
              className={`action-card action-card--${accent}`}
              key={id}
              onClick={() => onNavigate(id)}
              initial={reduceMotion ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: reduceMotion ? 0 : 0.03 * index, duration: 0.22 }}
              whileHover={reduceMotion ? undefined : { y: -3 }}
              whileTap={reduceMotion ? undefined : { scale: 0.99 }}
            >
              <span className="action-card__icon"><Icon /></span>
              <span className="action-card__title">{title}<ArrowRightOutlined /></span>
              <span className="action-card__text">{text}</span>
            </motion.button>
          ))}
        </div>
      </section>

      <BreathingExercise />
    </div>
  );
};

export default HomeDashboard;
