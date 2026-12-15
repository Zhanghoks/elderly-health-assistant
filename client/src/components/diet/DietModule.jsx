import React, { useState } from 'react';
import { Card } from 'antd';
import { AppleOutlined, BarChartOutlined, CalendarOutlined } from '@ant-design/icons';
import DietPlan from './DietPlan';
import NutritionTracker from './NutritionTracker';
import './Diet.css';

export default function DietModule() {
  const [section, setSection] = useState('plans');

  return (
    <div className="diet-module">
      <header className="module-header">
        <div className="module-header__main">
          <span className="module-header__kicker"><AppleOutlined /> 饮食管理</span>
          <h2>每日三餐，吃得均衡又安心</h2>
          <p>记录每天早中晚三餐与加餐营养，随时查看热量趋势并获取营养建议。</p>
        </div>
        <div className="module-header__actions">
          <div className="segmented-tabs" role="tablist" aria-label="饮食管理视图切换">
            <button
              type="button"
              role="tab"
              aria-selected={section === 'plans'}
              className={section === 'plans' ? 'is-active' : ''}
              onClick={() => setSection('plans')}
            >
              <CalendarOutlined /> 每日饮食计划
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={section === 'tracker'}
              className={section === 'tracker' ? 'is-active' : ''}
              onClick={() => setSection('tracker')}
            >
              <BarChartOutlined /> 营养趋势与 AI 建议
            </button>
          </div>
        </div>
      </header>

      <Card className="surface-card">
        {section === 'plans' ? <DietPlan embedded /> : <NutritionTracker />}
      </Card>
    </div>
  );
}
