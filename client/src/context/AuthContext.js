import React, { createContext, useState, useEffect, useCallback } from 'react';
import * as authAPI from '../api/auth';
import { getUser, getToken, clearAuth } from '../utils/storage';

const GUEST_KEY = 'kangban_guest_mode';
export const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isGuest, setIsGuest] = useState(false);

  useEffect(() => {
    const initializeAuth = async () => {
      try {
        const token = getToken();
        const storedUser = getUser();
        if (token && storedUser) {
          setUser(storedUser);
          setIsAuthenticated(true);
          window.sessionStorage.removeItem(GUEST_KEY);
          try {
            const fresh = await authAPI.getCurrentUser();
            if (fresh?.success && fresh.data) {
              setUser(fresh.data);
            }
          } catch (syncErr) {
            if (syncErr?.response?.status === 401) {
              clearAuth();
              setUser(null);
              setIsAuthenticated(false);
            }
          }
        } else if (window.sessionStorage.getItem(GUEST_KEY) === 'true') {
          setIsGuest(true);
        }
      } catch (err) {
        console.error('认证初始化错误:', err);
        clearAuth();
        window.sessionStorage.removeItem(GUEST_KEY);
      } finally {
        setIsLoading(false);
      }
    };
    initializeAuth();
  }, []);

  const enterGuest = useCallback(() => {
    clearAuth();
    setUser(null);
    setIsAuthenticated(false);
    setIsGuest(true);
    setError(null);
    setIsLoading(false);
    window.sessionStorage.setItem(GUEST_KEY, 'true');
  }, []);

  const register = useCallback(async (userData) => {
    try {
      setIsLoading(true);
      setError(null);
      const response = await authAPI.register(userData);
      if (response.success) {
        setUser(response.data.user);
        setIsAuthenticated(true);
        setIsGuest(false);
        window.sessionStorage.removeItem(GUEST_KEY);
        return { success: true, message: '注册成功' };
      }
      setError(response.message);
      return response;
    } catch (err) {
      const message = err.response?.data?.message || '注册失败';
      setError(message);
      return { success: false, message };
    } finally {
      setIsLoading(false);
    }
  }, []);

  const login = useCallback(async (username, password) => {
    try {
      setIsLoading(true);
      setError(null);
      const response = await authAPI.login({ username, password });
      if (response.success) {
        setUser(response.data.user);
        setIsAuthenticated(true);
        setIsGuest(false);
        window.sessionStorage.removeItem(GUEST_KEY);
        return { success: true, message: '登录成功' };
      }
      setError(response.message);
      return response;
    } catch (err) {
      const message = err.response?.data?.message || '登录失败';
      setError(message);
      return { success: false, message };
    } finally {
      setIsLoading(false);
    }
  }, []);

  const logout = useCallback(async () => {
    if (isGuest) {
      clearAuth();
      setUser(null);
      setIsAuthenticated(false);
      setIsGuest(false);
      setError(null);
      window.sessionStorage.removeItem(GUEST_KEY);
      return { success: true, message: '已退出游客模式' };
    }
    try {
      setIsLoading(true);
      await authAPI.logout();
      setUser(null);
      setIsAuthenticated(false);
      setIsGuest(false);
      setError(null);
      window.sessionStorage.removeItem(GUEST_KEY);
      return { success: true, message: '登出成功' };
    } catch (err) {
      const message = err.response?.data?.message || '登出失败';
      setError(message);
      return { success: false, message };
    } finally {
      setIsLoading(false);
    }
  }, [isGuest]);

  const updateProfile = useCallback(async (profileData) => {
    try {
      setIsLoading(true);
      setError(null);
      const response = await authAPI.updateProfile(profileData);
      if (response.success) {
        setUser(response.data);
        return { success: true, message: '资料更新成功' };
      }
      setError(response.message);
      return response;
    } catch (err) {
      const message = err.response?.data?.message || '资料更新失败';
      setError(message);
      return { success: false, message };
    } finally {
      setIsLoading(false);
    }
  }, []);

  const changePassword = useCallback(async (passwordData) => {
    try {
      setIsLoading(true);
      setError(null);
      const response = await authAPI.changePassword(passwordData);
      if (response.success) return { success: true, message: '密码修改成功' };
      setError(response.message);
      return response;
    } catch (err) {
      const message = err.response?.data?.message || '密码修改失败';
      setError(message);
      return { success: false, message };
    } finally {
      setIsLoading(false);
    }
  }, []);

  const fetchCurrentUser = useCallback(async () => {
    try {
      setIsLoading(true);
      const response = await authAPI.getCurrentUser();
      if (response.success) {
        setUser(response.data);
        return response.data;
      }
      return null;
    } catch (err) {
      console.error('获取当前用户信息失败:', err);
      return null;
    } finally {
      setIsLoading(false);
    }
  }, []);

  const value = {
    user, isAuthenticated, isGuest, isLoading, error,
    enterGuest, register, login, logout, updateProfile, changePassword, fetchCurrentUser
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const context = React.useContext(AuthContext);
  if (!context) throw new Error('useAuth 必须在 AuthProvider 内使用');
  return context;
};
