import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AppleOutlined, AuditOutlined, BookOutlined, HomeOutlined, LockOutlined, LoginOutlined, LogoutOutlined,
  MedicineBoxOutlined, MessageOutlined, HeartOutlined, UserOutlined, CloseOutlined,
  SearchOutlined, SmileOutlined, ReadOutlined
} from '@ant-design/icons';
import { useAuth } from '../../context/AuthContext';

const navigationGroups = [
  {
    title: '核心服务',
    items: [
      { id: 'home', label: '首页工作台', icon: HomeOutlined },
      { id: 'ai-assistant', label: 'AI 健康问答', icon: MessageOutlined, restricted: true },
      { id: 'wiki', label: '健康百科', icon: ReadOutlined }
    ]
  },
  {
    title: '日常管理',
    items: [
      { id: 'medication-reminder', label: '用药提醒', icon: MedicineBoxOutlined, restricted: true },
      { id: 'drug-info', label: '药物信息', icon: SearchOutlined },
      { id: 'diet', label: '饮食管理', icon: AppleOutlined, restricted: true },
      { id: 'exercise', label: '运动指导', icon: HeartOutlined, restricted: true }
    ]
  },
  {
    title: '科普与治理',
    items: [
      { id: 'education', label: '健康宣教', icon: BookOutlined },
      { id: 'knowledge-governance', label: '知识审核治理', icon: AuditOutlined, roles: ['editor', 'reviewer', 'admin'] }
    ]
  }
];

const Sidebar = ({ currentPage, onPageChange, open, onClose }) => {
  const navigate = useNavigate();
  const { user, isGuest, logout } = useAuth();

  useEffect(() => {
    if (!open) return undefined;
    const handleKey = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  const selectPage = (page) => {
    onPageChange(page);
    onClose();
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <>
      {open && <button className="nav-backdrop" type="button" onClick={onClose} aria-label="关闭导航遮罩" />}
      <aside id="main-navigation" className={`app-sidebar ${open ? 'is-open' : ''}`} aria-label="主要导航">
        <div className="sidebar-top-row">
          <span>{isGuest ? '游客导览' : '功能导航'}</span>
          <button className="sidebar-close" type="button" onClick={onClose} aria-label="关闭导航"><CloseOutlined /></button>
        </div>
        {isGuest && <div className="sidebar-guest-label"><SmileOutlined />健康百科与宣教直接看，个人记录登录后用</div>}
        <nav>
          {navigationGroups.map((group) => {
            const visibleItems = group.items.filter((item) => !item.roles || item.roles.includes(user?.role));
            if (!visibleItems.length) return null;
            return (
              <div className="sidebar-group" key={group.title}>
                <div className="sidebar-group__label">{group.title}</div>
                <ul>
                  {visibleItems.map(({ id, label, icon: Icon, restricted }) => (
                    <li key={id}>
                      <button
                        type="button"
                        className={currentPage === id ? 'is-active' : ''}
                        onClick={() => selectPage(id)}
                        aria-current={currentPage === id ? 'page' : undefined}
                        aria-label={isGuest && restricted ? `${label}，登录后使用` : label}
                      >
                        <Icon /><span>{label}</span>{isGuest && restricted && <LockOutlined className="nav-lock" aria-hidden="true" />}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </nav>
        <div className="sidebar-bottom">
          {isGuest ? (
            <>
              <button type="button" onClick={() => { onClose(); navigate('/login'); }}><LoginOutlined />登录账号</button>
              <button type="button" onClick={() => { onClose(); navigate('/register'); }}><UserOutlined />免费注册</button>
              <button type="button" className="logout-button" onClick={handleLogout}><LogoutOutlined />退出游客模式</button>
            </>
          ) : (
            <>
              <button
                type="button"
                className={currentPage === 'profile' ? 'is-active' : ''}
                onClick={() => selectPage('profile')}
              >
                <UserOutlined />个人资料
              </button>
              <button type="button" className="logout-button" onClick={handleLogout}><LogoutOutlined />安全退出</button>
            </>
          )}
        </div>
      </aside>
    </>
  );
};

export default Sidebar;
