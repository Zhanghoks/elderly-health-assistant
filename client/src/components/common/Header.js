import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Avatar, Dropdown } from 'antd';
import { FontSizeOutlined, HeartFilled, LoginOutlined, LogoutOutlined, MenuOutlined, SmileOutlined, UserOutlined } from '@ant-design/icons';
import { useAuth } from '../../context/AuthContext';

const Header = ({ onHome, onMenuToggle, menuOpen, largeText, onToggleLargeText }) => {
  const navigate = useNavigate();
  const { user, isGuest, logout } = useAuth();

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const userMenu = isGuest ? [
    { key: 'login', icon: <LoginOutlined />, label: '登录账号', onClick: () => navigate('/login') },
    { key: 'register', icon: <UserOutlined />, label: '免费注册', onClick: () => navigate('/register') },
    { key: 'logout', icon: <LogoutOutlined />, label: '退出游客模式', onClick: handleLogout }
  ] : [
    { key: 'profile', icon: <UserOutlined />, label: '个人资料', onClick: () => navigate('/profile') },
    { key: 'logout', icon: <LogoutOutlined />, label: '安全退出', onClick: handleLogout }
  ];

  return (
    <header className="app-header">
      <button className="brand" type="button" onClick={onHome} aria-label="返回健康助手首页">
        <span className="brand__mark"><HeartFilled /></span>
        <span><strong>康伴</strong><small>老年健康智能助手</small></span>
      </button>
      <div className="header-actions">
        <button className="font-mode-button" type="button" onClick={onToggleLargeText} aria-pressed={largeText} title={largeText ? '切换为标准字体' : '切换为长辈大字模式'}>
          <FontSizeOutlined /><span className="font-mode-label">{largeText ? '标准字体' : '大字模式'}</span>
        </button>
        <button className="header-home" type="button" onClick={onHome}>首页</button>
        {(user || isGuest) ? (
          <Dropdown menu={{ items: userMenu }} trigger={['click']} placement="bottomRight">
            <button className={`user-trigger ${isGuest ? 'is-guest' : ''}`} type="button" aria-label={isGuest ? '打开游客菜单' : '打开个人菜单'}>
              <Avatar size="small" icon={isGuest ? <SmileOutlined /> : <UserOutlined />} />
              <span>{user?.username || '游客'}</span>
            </button>
          </Dropdown>
        ) : (
          <><Link to="/login">登录</Link><Link to="/register">注册</Link></>
        )}
        <button className="mobile-menu-button" type="button" onClick={onMenuToggle} aria-expanded={menuOpen} aria-controls="main-navigation" aria-label={menuOpen ? '关闭导航' : '打开导航'}>
          <MenuOutlined />
        </button>
      </div>
    </header>
  );
};

export default Header;
