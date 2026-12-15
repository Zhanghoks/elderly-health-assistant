import React, { useState } from 'react';
import { Card } from 'antd';
import { BarChartOutlined, CalendarOutlined, HeartOutlined } from '@ant-design/icons';
import ExercisePlan from './ExercisePlan';
import ExerciseTracker from './ExerciseTracker';
import './Exercise.css';

export default function ExerciseModule() {
  const [section, setSection] = useState('plans');

  return (
    <div className="exercise-module">
      <header className="module-header">
        <div className="module-header__main">
          <span className="module-header__kicker"><HeartOutlined /> 运动指导</span>
          <h2>循序渐进，动得安全更长久</h2>
          <p>选择散步、太极拳或柔和活动记录运动量，强度以“微微出汗、能说话不能唱歌”为宜。</p>
        </div>
        <div className="module-header__actions">
          <div className="segmented-tabs" role="tablist" aria-label="运动指导视图切换">
            <button
              type="button"
              role="tab"
              aria-selected={section === 'plans'}
              className={section === 'plans' ? 'is-active' : ''}
              onClick={() => setSection('plans')}
            >
              <CalendarOutlined /> 运动计划打卡
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={section === 'tracker'}
              className={section === 'tracker' ? 'is-active' : ''}
              onClick={() => setSection('tracker')}
            >
              <BarChartOutlined /> 运动数据分析
            </button>
          </div>
        </div>
      </header>

      <Card className="surface-card">
        {section === 'plans' ? <ExercisePlan embedded /> : <ExerciseTracker />}
      </Card>
    </div>
  );
}
