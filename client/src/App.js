import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { BrowserRouter as Router, Routes, Route, useLocation, useNavigate } from 'react-router-dom';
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
import Header from './components/common/Header';
import Sidebar from './components/common/Sidebar';
import Footer from './components/common/Footer';
import Login from './components/auth/Login';
import Register from './components/auth/Register';
import HomeDashboard from './components/home/HomeDashboard';

const UserProfile = lazy(() => import('./components/auth/UserProfile'));
const ExercisePlan = lazy(() => import('./components/exercise/ExercisePlan'));
const ExerciseTracker = lazy(() => import('./components/exercise/ExerciseTracker'));
const MedicationReminder = lazy(() => import('./components/medication/MedicationReminder'));
const DrugInfo = lazy(() => import('./components/medication/DrugInfo'));
const DietPlan = lazy(() => import('./components/diet/DietPlan'));
const NutritionTracker = lazy(() => import('./components/diet/NutritionTracker'));
const AIAssistant = lazy(() => import('./components/ai/AIAssistant'));
const HealthEducation = lazy(() => import('./components/education/HealthEducation'));
const KnowledgeGovernance = lazy(() => import('./components/knowledge/KnowledgeGovernance'));
dayjs.locale('zh-cn');

const pageTitles = {
  home: '首页', 'ai-assistant': 'AI 健康问答', 'medication-reminder': '用药提醒',
  'drug-info': '药物信息', diet: '饮食管理', exercise: '运动指导', education: '健康宣教',
  'knowledge-governance': '知识审核治理'
};
const guestRestrictedPages = new Set(['ai-assistant', 'medication-reminder', 'diet', 'exercise', 'knowledge-governance']);

const MainPage = ({ currentPage, setCurrentPage, largeText, onToggleLargeText }) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const { user, isGuest } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const reduceMotion = useReducedMotion();
  const closeMenu = useCallback(() => setMenuOpen(false), []);

  useEffect(() => {
    if (location.state?.guestEntry) {
      setCurrentPage('home');
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.pathname, location.state, navigate, setCurrentPage]);

  useEffect(() => {
    document.title = `${pageTitles[currentPage] || '健康服务'} · 康伴`;
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [currentPage]);

  const navigatePage = (page) => {
    setCurrentPage(page);
    setMenuOpen(false);
  };

  const renderContent = () => {
    if (isGuest && guestRestrictedPages.has(currentPage)) {
      return <GuestAccessGate pageName={pageTitles[currentPage]} onHome={() => navigatePage('home')} />;
    }
    switch (currentPage) {
      case 'home': return <HomeDashboard onNavigate={navigatePage} username={user?.firstName || user?.username} />;
      case 'ai-assistant': return <AIAssistant />;
      case 'medication-reminder': return <MedicationReminder />;
      case 'drug-info': return <DrugInfo />;
      case 'diet': return <div className="stacked-panels"><DietPlan /><NutritionTracker /></div>;
      case 'exercise': return <div className="stacked-panels"><ExercisePlan /><ExerciseTracker /></div>;
      case 'knowledge-governance': return ['editor', 'reviewer', 'admin'].includes(user?.role)
        ? <KnowledgeGovernance />
        : <HomeDashboard onNavigate={navigatePage} username={user?.firstName || user?.username} />;
      case 'education': return (
        <Suspense fallback={<div className="module-loading" role="status"><Spin size="large" /><p>正在准备健康宣教内容…</p></div>}>
          <HealthEducation onNavigate={navigatePage} />
        </Suspense>
      );
      default: return <HomeDashboard onNavigate={navigatePage} username={user?.firstName || user?.username} />;
    }
  };

  return (
    <div className={`App ${largeText ? 'App--large' : ''}`}>
      <Header onHome={() => navigatePage('home')} onMenuToggle={() => setMenuOpen((value) => !value)} menuOpen={menuOpen} largeText={largeText} onToggleLargeText={onToggleLargeText} />
      <div className="main-container">
        <Sidebar currentPage={currentPage} onPageChange={navigatePage} open={menuOpen} onClose={closeMenu} />
        <main className="content" id="main-content">
          {isGuest && (
            <div className="guest-banner" role="status">
              <span><SmileOutlined /><span><strong>游客体验中</strong><small>可使用健康宣教、药物查询和呼吸练习，不保存个人健康记录。</small></span></span>
              <button type="button" onClick={() => navigate('/login')}>登录保存记录</button>
            </div>
          )}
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
        </main>
      </div>
      <Footer />
    </div>
  );
};

function App() {
  const [currentPage, setCurrentPage] = useState('home');
  const [largeText, setLargeText] = useState(() => window.localStorage.getItem('kangban_large_text') === 'true');
  useEffect(() => {
    window.localStorage.setItem('kangban_large_text', String(largeText));
  }, [largeText]);

  return (
    <ConfigProvider
      locale={zhCN}
      theme={{
        token: {
          colorPrimary: '#116b5b', colorInfo: '#116b5b', colorText: '#20312d',
          colorBgLayout: '#f4f7f4', borderRadius: 12, fontSize: largeText ? 18 : 16,
          fontFamily: '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif'
        },
        components: { Button: { controlHeightLG: largeText ? 54 : 48 }, Input: { controlHeightLG: largeText ? 54 : 48 } }
      }}
    >
      <AuthProvider>
        <Router>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route path="/" element={<ProtectedRoute allowGuest><MainPage currentPage={currentPage} setCurrentPage={setCurrentPage} largeText={largeText} onToggleLargeText={() => setLargeText((value) => !value)} /></ProtectedRoute>} />
            <Route path="/profile" element={<ProtectedRoute><UserProfile /></ProtectedRoute>} />
            <Route path="*" element={<ProtectedRoute allowGuest><MainPage currentPage={currentPage} setCurrentPage={setCurrentPage} largeText={largeText} onToggleLargeText={() => setLargeText((value) => !value)} /></ProtectedRoute>} />
          </Routes>
        </Router>
      </AuthProvider>
    </ConfigProvider>
  );
}

export default App;
