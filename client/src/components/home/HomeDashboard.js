import React, { useLayoutEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Riffle } from '@lucasmarkes/hairline/react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import {
  AppleOutlined, ArrowRightOutlined, BookOutlined, CheckOutlined,
  HeartOutlined, MedicineBoxOutlined, MessageOutlined, PlayCircleOutlined,
  SafetyCertificateOutlined
} from '@ant-design/icons';
import BreathingExercise from './BreathingExercise';
import SuccessAnimation from '../common/SuccessAnimation';
import { useAuth } from '../../context/AuthContext';

gsap.registerPlugin(ScrollTrigger);

const actions = [
  { id: 'ai-assistant', icon: MessageOutlined, title: '健康问答', text: '用日常语言描述不适，获取有来源的健康建议。', accent: 'teal' },
  { id: 'medication-reminder', icon: MedicineBoxOutlined, title: '用药管理', text: '记录用药时间，查看药物信息，减少漏服与重复。', accent: 'blue' },
  { id: 'diet', icon: AppleOutlined, title: '饮食管理', text: '制定饮食计划，记录每日营养与饮水情况。', accent: 'orange' },
  { id: 'exercise', icon: HeartOutlined, title: '运动指导', text: '选择力所能及的活动，循序渐进记录运动量。', accent: 'green' },
  { id: 'education', icon: BookOutlined, title: '健康宣教', text: '通过三维拆解、动画和字幕，看懂日常健康知识。', accent: 'sand' }
];

const HomeDashboard = ({ onNavigate, username }) => {
  const reduceMotion = useReducedMotion();
  const { isGuest } = useAuth();
  const journeyRef = useRef(null);
  const [checkedIn, setCheckedIn] = useState(() => {
    if (isGuest) return false;
    const today = new Date().toLocaleDateString('zh-CN');
    return window.localStorage.getItem('health-check-in-date') === today;
  });

  useLayoutEffect(() => {
    if (reduceMotion || !journeyRef.current) return undefined;
    const context = gsap.context(() => {
      gsap.fromTo('.health-journey__line-fill', { scaleX: 0 }, {
        scaleX: 1,
        ease: 'none',
        scrollTrigger: {
          trigger: journeyRef.current,
          start: 'top 82%',
          end: 'bottom 55%',
          scrub: 0.4
        }
      });
    }, journeyRef);
    return () => context.revert();
  }, [reduceMotion]);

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
        initial={reduceMotion ? false : { opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="home-hero__copy">
          <span className="hero-eyebrow"><SafetyCertificateOutlined /> 安心管理每一天</span>
          <h2>{username ? `${username}，您好。` : '您好。'}<br />健康，不必独自操心。</h2>
          <p>从一次咨询、一条用药提醒开始。我们把复杂的信息说清楚，把常用功能放在您容易找到的地方。</p>
          <div className="home-hero__actions">
            <button className="button button--primary button--large" type="button" onClick={() => onNavigate('ai-assistant')}>
              <MessageOutlined />问问健康助手<ArrowRightOutlined />
            </button>
            <button className="button button--secondary button--large" type="button" onClick={startBreathing}>
              <PlayCircleOutlined />做 30 秒呼吸练习
            </button>
          </div>
          <p className="home-hero__note">健康信息仅供参考，急症或持续不适请及时就医。</p>
        </div>
        <div className="home-hero__visual" aria-label="可互动的健康计划线条图">
          <Riffle play={!reduceMotion} intensity={0.25} label="健康计划卡片，方向键也可浏览" />
          <div className="daily-note">
            {checkedIn ? <SuccessAnimation size={56} /> : <span className="daily-note__icon"><CheckOutlined /></span>}
            <div>
              <strong>{checkedIn ? '今日已打卡' : '今天也照顾自己'}</strong>
              <span>{checkedIn ? '很好，明天也按自己的节奏来。' : '完成一次轻松的健康打卡。'}</span>
            </div>
            {!checkedIn && <button type="button" onClick={checkIn}>打卡</button>}
          </div>
        </div>
      </motion.section>

      <section className="home-actions" aria-labelledby="quick-actions-title">
        <div className="section-heading">
          <div>
            <span className="section-kicker">常用服务</span>
            <h2 id="quick-actions-title">您今天想做什么？</h2>
          </div>
          <span>轻点卡片即可进入</span>
        </div>
        <div className="action-grid">
          {actions.map(({ id, icon: Icon, title, text, accent }, index) => (
            <motion.button
              type="button"
              className={`action-card action-card--${accent}`}
              key={id}
              onClick={() => onNavigate(id)}
              initial={reduceMotion ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: reduceMotion ? 0 : 0.04 * index, duration: 0.24 }}
              whileHover={reduceMotion ? undefined : { y: -3 }}
              whileTap={reduceMotion ? undefined : { scale: 0.985 }}
            >
              <span className="action-card__icon"><Icon /></span>
              <span className="action-card__title">{title}<ArrowRightOutlined /></span>
              <span className="action-card__text">{text}</span>
            </motion.button>
          ))}
        </div>
      </section>

      <section className="health-journey" ref={journeyRef} aria-labelledby="journey-title">
        <div className="section-heading section-heading--compact">
          <div>
            <span className="section-kicker">简单三步</span>
            <h2 id="journey-title">把健康习惯留在日常里</h2>
          </div>
        </div>
        <div className="health-journey__line" aria-hidden="true"><span className="health-journey__line-fill" /></div>
        <div className="health-journey__steps">
          <div><span>1</span><h3>说清楚</h3><p>描述症状或需求，不必使用专业术语。</p></div>
          <div><span>2</span><h3>看明白</h3><p>获取清晰建议与可靠来源，不被信息淹没。</p></div>
          <div><span>3</span><h3>坚持做</h3><p>借助提醒和记录，慢慢形成适合自己的习惯。</p></div>
        </div>
      </section>

      <BreathingExercise />
    </div>
  );
};

export default HomeDashboard;
