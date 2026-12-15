import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { BrowserRouter as Router, Routes, Route, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ConfigProvider, Spin } from 'antd';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { SmileOutlined } from '@ant-design/icons';
import zhCN from 'antd/locale/zh_CN';
import dayjs from 'dayjs';
import 'dayjs/locale/zh-cn';
import './App.css';
import { AuthProvider, useAuth } from './context/AuthContext';
import ProtectedRoute from './components/auth/ProtectedRoute';
import GuestAccessGate from './components/auth/GuestAccessGate';
import ErrorBoundary from './components/common/ErrorBoundary';
import Header from './components/common/Header';
import Sidebar from './components/common/Sidebar';
import Footer from './components/common/Footer';
import Login from './components/auth/Login';
import Register from './components/auth/Register';
import HomeDashboard from './components/home/HomeDashboard';

const UserProfile = lazy(() => import('./components/auth/UserProfile'));
const ExerciseModule = lazy(() => import('./components/exercise/ExerciseModule'));
const MedicationReminder = lazy(() => import('./components/medication/MedicationReminder'));
const DrugInfo = lazy(() => import('./components/medication/DrugInfo'));
const DietModule = lazy(() => import('./components/diet/DietModule'));
const AIAssistant = lazy(() => import('./components/ai/AIAssistant'));
const HealthEducation = lazy(() => import('./components/education/HealthEducation'));
const KnowledgeGovernance = lazy(() => import('./components/knowledge/KnowledgeGovernance'));
const KnowledgeWiki = lazy(() => import('./components/wiki/KnowledgeWiki'));
dayjs.locale('zh-cn');

const pageTitles = {
  home: '首页',
  'ai-assistant': 'AI 健康问答',
  wiki: '健康百科',
  'medication-reminder': '用药提醒',
  'drug-info': '药物信息',
  diet: '饮食管理',
  exercise: '运动指导',
  education: '健康宣教',
  'knowledge-governance': '知识审核治理',
  profile: '个人资料'
};

const pagePaths = {
  home: '/',
  'ai-assistant': '/ai',
  wiki: '/wiki',
  'medication-reminder': '/medication',
  'drug-info': '/drugs',
  diet: '/diet',
  exercise: '/exercise',
  education: '/education',
  'knowledge-governance': '/governance',
  profile: '/profile'
};

const guestRestrictedPages = new Set(['ai-assistant', 'medication-reminder', 'diet', 'exercise', 'knowledge-governance', 'profile']);

function resolvePageFromPath(pathname) {
  if (pathname.startsWith('/ai')) return 'ai-assistant';
  if (pathname.startsWith('/wiki')) return 'wiki';
  if (pathname.startsWith('/medication')) return 'medication-reminder';
  if (pathname.startsWith('/drugs')) return 'drug-info';
  if (pathname.startsWith('/diet')) return 'diet';
  if (pathname.startsWith('/exercise')) return 'exercise';
  if (pathname.startsWith('/education')) return 'education';
  if (pathname.startsWith('/governance')) return 'knowledge-governance';
  if (pathname.startsWith('/profile')) return 'profile';
  return 'home';
}

const WikiRouteView = () => {
  const { slug } = useParams();
  return <KnowledgeWiki initialSlug={slug || ''} />;
};

const MainShell = ({ largeText, onToggleLargeText }) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const { user, isGuest } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const reduceMotion = useReducedMotion();
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const currentPage = resolvePageFromPath(location.pathname);

  useEffect(() => {
    document.title = `${pageTitles[currentPage] || '健康服务'} · 康伴`;
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [currentPage, location.pathname]);

  const navigatePage = useCallback((pageOrPath) => {
    setMenuOpen(false);
    if (String(pageOrPath).startsWith('/')) {
      navigate(pageOrPath);
      return;
    }
    navigate(pagePaths[pageOrPath] || '/');
  }, [navigate]);

  const renderContent = () => {
    if (isGuest && guestRestrictedPages.has(currentPage)) {
      return <GuestAccessGate pageName={pageTitles[currentPage]} onHome={() => navigatePage('home')} />;
    }
    switch (currentPage) {
      case 'ai-assistant':
        return <AIAssistant />;
      case 'wiki':
        return <WikiRouteView />;
      case 'medication-reminder':
        return <MedicationReminder />;
      case 'drug-info':
        return <DrugInfo />;
      case 'diet':
        return <DietModule />;
      case 'exercise':
        return <ExerciseModule />;
      case 'profile':
        return <UserProfile />;
      case 'knowledge-governance':
        return ['editor', 'reviewer', 'admin'].includes(user?.role)
          ? <KnowledgeGovernance />
          : <HomeDashboard onNavigate={navigatePage} username={user?.firstName || user?.username} />;
      case 'education':
        return <HealthEducation onNavigate={navigatePage} />;
      case 'home':
      default:
        return <HomeDashboard onNavigate={navigatePage} username={user?.firstName || user?.username} />;
    }
  };

  return (
    <div className={`App ${largeText ? 'App--large' : ''}`}>
      <Header
        onHome={() => navigatePage('home')}
        onMenuToggle={() => setMenuOpen((value) => !value)}
        menuOpen={menuOpen}
        largeText={largeText}
        onToggleLargeText={onToggleLargeText}
      />
      <div className="main-container">
        <Sidebar currentPage={currentPage} onPageChange={navigatePage} open={menuOpen} onClose={closeMenu} />
        <main className="content" id="main-content">
          {isGuest && (
            <div className="guest-banner" role="status">
              <span><SmileOutlined /><span><strong>游客体验中</strong><small>可使用健康百科、健康宣教、药物查询和呼吸练习，不保存个人健康记录。</small></span></span>
              <button type="button" onClick={() => navigate('/login')}>登录保存记录</button>
            </div>
          )}
          <ErrorBoundary onHome={() => navigatePage('home')}>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={currentPage}
                className="page-transition"
                initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduceMotion ? { opacity: 1 } : { opacity: 0, y: -4 }}
                transition={{ duration: reduceMotion ? 0 : 0.18, ease: 'easeOut' }}
              >
                <Suspense fallback={<div className="module-loading" role="status"><Spin size="large" /><p>正在准备页面内容…</p></div>}>
                  {renderContent()}
                </Suspense>
              </motion.div>
            </AnimatePresence>
          </ErrorBoundary>
        </main>
      </div>
      <Footer />
    </div>
  );
};

function App() {
  const [largeText, setLargeText] = useState(() => window.localStorage.getItem('kangban_large_text') === 'true');
  useEffect(() => {
    window.localStorage.setItem('kangban_large_text', String(largeText));
  }, [largeText]);

  return (
    <ConfigProvider
      locale={zhCN}
      theme={{
        token: {
          colorPrimary: '#1b5e4f',
          colorInfo: '#135d7c',
          colorText: '#1c2622',
          colorBgLayout: '#f6f3ec',
          colorBgContainer: '#ffffff',
          colorBorderSecondary: '#eae3d7',
          borderRadius: 14,
          fontSize: largeText ? 18 : 16,
          fontFamily: '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif'
        },
        components: {
          Button: { controlHeightLG: largeText ? 54 : 48, borderRadius: 12 },
          Input: { controlHeightLG: largeText ? 54 : 48, borderRadius: 12 },
          Card: { borderRadiusLG: 20 }
        }
      }}
    >
      <AuthProvider>
        <Router>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route path="/wiki/:slug" element={<ProtectedRoute allowGuest><MainShell largeText={largeText} onToggleLargeText={() => setLargeText((v) => !v)} /></ProtectedRoute>} />
            <Route path="*" element={<ProtectedRoute allowGuest><MainShell largeText={largeText} onToggleLargeText={() => setLargeText((v) => !v)} /></ProtectedRoute>} />
          </Routes>
        </Router>
      </AuthProvider>
    </ConfigProvider>
  );
}

export default App;
