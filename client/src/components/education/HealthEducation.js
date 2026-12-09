import React, { Suspense, lazy, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Spin } from 'antd';
import { BookOutlined, CheckCircleOutlined, MedicineBoxOutlined, PlaySquareOutlined } from '@ant-design/icons';
import SceneErrorBoundary from './SceneErrorBoundary';
import './Education.css';

const MedicineScene = lazy(() => import('./MedicineScene'));
const HealthFilm = lazy(() => import('./HealthFilm'));

export const MEDICATION_DATE_KEY = 'kangban_selected_medication_date';

const topics = [
  {
    id: 'medication', label: '药物分装', icon: MedicineBoxOutlined, title: '看懂七天药物分装盒', badge: '可开盖、旋转并按日期选药',
    description: '独立翻盖、后侧铰链、前侧卡扣与药片内格均清晰可见。点击盒盖或下方日期，即可前往用药提醒查看当天计划。',
    steps: ['先核对医生或药师给出的用药方案', '按星期与时段分装，保留原包装和说明书', '完成分装后再次核对，放在干燥且儿童接触不到的位置'],
  },
  {
    id: 'glucose', label: '血糖测量', icon: PlaySquareOutlined, title: '空腹血糖测量，这些事项要注意', badge: '医院官方科普与中文要点提示',
    description: '观看荆州市中医医院内分泌科中文科普，了解空腹血糖测量的时间、饮食、运动和用药注意事项。居家采血操作还应遵循血糖仪与试纸说明书。',
    steps: ['空腹血糖测量通常需禁食 8–12 小时，具体遵循医嘱与检验要求', '测量前一天保持正常饮食，不要刻意多吃、少吃或不吃', '测量前避免剧烈运动，保持正常作息', '按医嘱用药，不自行停药或改药；测量前主动说明用药情况', '洗净并擦干双手，按血糖仪说明操作并记录结果'],
  },
  {
    id: 'blood-pressure', label: '血压测量', icon: PlaySquareOutlined, title: '正确使用上臂式血压计', badge: '卫健委官方视频与中文步骤提示',
    description: '观看湖北省卫生健康委员会发布的中文专家科普，了解袖带佩戴、测量姿势和读数记录。视频下方同步显示中文操作提示。',
    steps: ['测量前安静休息至少 5 分钟，避免吸烟、咖啡和剧烈运动', '袖带包在裸露上臂，下缘距肘窝约 2–3 厘米，松紧适宜', '背部有支撑，双脚平放，手臂自然放置并与心脏同高', '测量过程中不说话、不移动，按仪器说明完成测量', '记录日期、时间和读数；若明显异常或伴不适，及时就医'],
  },
];

const HealthEducation = ({ onNavigate }) => {
  const [active, setActive] = useState('medication');
  const reduceMotion = useReducedMotion();
  const topic = topics.find((item) => item.id === active);

  const selectMedicationDate = (date) => {
    try {
      window.sessionStorage.setItem(MEDICATION_DATE_KEY, date);
    } catch (error) {
      // 浏览器禁用会话存储时仍保留页面跳转。
    }
    onNavigate('medication-reminder');
  };

  return (
    <div className="education-page">
      <header className="education-header">
        <span className="section-kicker"><BookOutlined /> 健康宣教</span>
        <h2>看得懂，才更容易做得对。</h2>
        <p>把复杂的健康信息拆成清晰步骤。三维与视频按需加载，不影响日常问答和用药提醒。</p>
      </header>
      <div className="education-tabs" role="tablist" aria-label="健康宣教主题">
        {topics.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" role="tab" id={`tab-${id}`} aria-label={label} aria-selected={active === id} aria-controls={`panel-${id}`} tabIndex={active === id ? 0 : -1} onClick={() => setActive(id)}>
            <Icon />{label}
          </button>
        ))}
      </div>
      <motion.section
        key={active}
        id={`panel-${active}`}
        role="tabpanel"
        aria-labelledby={`tab-${active}`}
        className="education-panel"
        initial={reduceMotion ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: reduceMotion ? 0 : 0.2 }}
      >
        <div className="education-panel__intro">
          <div><h3>{topic.title}</h3><p>{topic.description}</p></div>
          <span className="education-badge"><CheckCircleOutlined /> {topic.badge}</span>
        </div>
        <SceneErrorBoundary key={active}>
          <Suspense fallback={<div className="education-loading" role="status"><Spin size="large" /><p>正在载入{topic.label}…</p></div>}>
            {active === 'medication' && <MedicineScene reduceMotion={reduceMotion} onSelectDate={selectMedicationDate} />}
            {(active === 'glucose' || active === 'blood-pressure') && <HealthFilm type={active} />}
          </Suspense>
        </SceneErrorBoundary>
        <div className="education-steps">
          <h3>牢记操作要点</h3>
          <ol className={topic.steps.length > 3 ? 'education-steps__list--five' : ''}>{topic.steps.map((step) => <li key={step}>{step}</li>)}</ol>
        </div>
      </motion.section>
      <aside className="education-note">提示：本模块用于健康知识演示，不提供诊断、处方或个体化康复建议。</aside>
    </div>
  );
};

export default HealthEducation;
