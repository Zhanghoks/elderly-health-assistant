import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Avatar, Dropdown } from 'antd';
import {
  FontSizeOutlined,
  LoginOutlined,
  LogoutOutlined,
  MenuOutlined,
  ReadOutlined,
  SmileOutlined,
  UserOutlined
} from '@ant-design/icons';
import BrandIcon from './BrandIcon';
import { useAuth } from '../../context/AuthContext';

const ROLE_TEXT = {
  admin: '管理员',
  reviewer: '审核员',
  editor: '编辑员'
};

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

  const roleBadge = !isGuest && ROLE_TEXT[user?.role];

  return (
    <header className="app-header">
      <button className="brand" type="button" onClick={onHome} aria-label="返回健康助手首页">
        <span className="brand__mark"><BrandIcon size={44} /></span>
        <span><strong>康伴</strong><small>老年健康智能助手</small></span>
      </button>
      <div className="header-actions">
        <button className="header-quick-link" type="button" onClick={onHome}>首页</button>
        <button className="header-quick-link" type="button" onClick={() => navigate('/wiki')}>
          <ReadOutlined /> 健康百科
        </button>

        <div className="font-segmented" role="group" aria-label="字号模式切换">
          <button
            type="button"
            className={!largeText ? 'is-selected' : ''}
            onClick={() => { if (largeText) onToggleLargeText(); }}
            aria-pressed={!largeText}
          >
            <FontSizeOutlined /> <span className="font-label-text">标准字</span>
          </button>
          <button
            type="button"
            className={largeText ? 'is-selected' : ''}
            onClick={() => { if (!largeText) onToggleLargeText(); }}
            aria-pressed={largeText}
          >
            <span className="font-label-text">大字</span><span aria-hidden="true">A+</span>
          </button>
        </div>

        {(user || isGuest) ? (
          <Dropdown menu={{ items: userMenu }} trigger={['click']} placement="bottomRight">
            <button className={`user-trigger ${isGuest ? 'is-guest' : ''}`} type="button" aria-label={isGuest ? '打开游客菜单' : '打开个人菜单'}>
              <Avatar
                size="small"
                style={{ backgroundColor: isGuest ? '#d97b34' : '#1b5e4f' }}
                icon={isGuest ? <SmileOutlined /> : <UserOutlined />}
              />
              <span>{user?.firstName || user?.username || '游客'}</span>
              {roleBadge && <span className="user-role-pill user-role-pill--admin">{roleBadge}</span>}
            </button>
          </Dropdown>
        ) : (
          <><Link to="/login">登录</Link><Link to="/register">注册</Link></>
        )}

        <button
          className="mobile-menu-button"
          type="button"
          onClick={onMenuToggle}
          aria-expanded={menuOpen}
          aria-controls="main-navigation"
          aria-label={menuOpen ? '关闭导航' : '打开导航'}
        >
          <MenuOutlined />
        </button>
      </div>
    </header>
  );
};

export default Header;
