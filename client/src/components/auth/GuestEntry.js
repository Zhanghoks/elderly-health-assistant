import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRightOutlined, SmileOutlined } from '@ant-design/icons';
import { useAuth } from '../../context/AuthContext';

const GuestEntry = () => {
  const navigate = useNavigate();
  const { enterGuest } = useAuth();
  const handleGuest = () => {
    enterGuest();
    navigate('/', { state: { guestEntry: true } });
  };

  return (
    <div className="guest-entry-wrap">
      <div className="auth-divider"><span>或者</span></div>
      <button className="guest-entry" type="button" onClick={handleGuest}>
        <span className="guest-entry__icon"><SmileOutlined /></span>
        <span><strong>不注册，先以游客身份体验</strong><small>健康宣教、药物查询、呼吸练习</small></span>
        <ArrowRightOutlined />
      </button>
      <p className="guest-entry-note">无需账号，不保存个人健康记录</p>
    </div>
  );
};

export default GuestEntry;
