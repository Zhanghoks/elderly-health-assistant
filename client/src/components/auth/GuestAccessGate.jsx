import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { HomeOutlined, LockOutlined, LoginOutlined } from '@ant-design/icons';

const GuestAccessGate = ({ pageName, onHome }) => {
  const navigate = useNavigate();
  return (
    <section className="guest-gate" aria-labelledby="guest-gate-title">
      <span className="guest-gate__icon"><LockOutlined /></span>
      <span className="section-kicker">个人健康空间</span>
      <h2 id="guest-gate-title">“{pageName}”需要登录后使用</h2>
      <p>这部分会读取或保存个人健康记录。为了保护您的隐私，游客模式不提供这项功能。</p>
      <div className="guest-gate__available">
        <strong>游客现在仍可体验</strong>
        <span>健康宣教 · 公共药物查询 · 呼吸练习 · 大字模式</span>
      </div>
      <div className="guest-gate__actions">
        <button className="button button--primary button--large" type="button" onClick={() => navigate('/login')}><LoginOutlined />登录账号</button>
        <button className="button button--secondary button--large" type="button" onClick={onHome}><HomeOutlined />返回游客首页</button>
      </div>
      <p className="guest-gate__register">还没有账号？<Link to="/register">免费注册</Link></p>
    </section>
  );
};

export default GuestAccessGate;
