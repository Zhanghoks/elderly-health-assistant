import React from 'react';
import { Navigate } from 'react-router-dom';
import { Spin } from 'antd';
import { useAuth } from '../../context/AuthContext';

// 受保护路由 - 要求用户已登录
const ProtectedRoute = ({ children, allowGuest = false }) => {
  const { isAuthenticated, isGuest, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
        <Spin size="large" aria-label="正在加载" />
      </div>
    );
  }

  if (!isAuthenticated && !(allowGuest && isGuest)) {
    return <Navigate to="/login" replace />;
  }

  return children;
};

export default ProtectedRoute;
