import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Form, Input, Button, Card, Alert, Spin } from 'antd';
import {
  ApartmentOutlined,
  FileSearchOutlined,
  LockOutlined,
  ReadOutlined,
  UserOutlined
} from '@ant-design/icons';
import BrandIcon from '../common/BrandIcon';
import { useAuth } from '../../context/AuthContext';
import GuestEntry from './GuestEntry';
import './Auth.css';

const Login = () => {
  const navigate = useNavigate();
  const { login, isLoading, error } = useAuth();
  const [form] = Form.useForm();
  const [localError, setLocalError] = useState('');
  const [localSuccess, setLocalSuccess] = useState('');

  const handleLogin = async (values) => {
    try {
      setLocalError('');
      setLocalSuccess('');
      const result = await login(values.username, values.password);
      if (result.success) {
        setLocalSuccess('登录成功！正在进入首页...');
        setTimeout(() => navigate('/'), 700);
      } else {
        setLocalError(result.message || '登录失败');
      }
    } catch (err) {
      setLocalError(err.response?.data?.message || '登录失败，请检查网络连接');
    }
  };

  const fillAccount = (username, password) => {
    form.setFieldsValue({ username, password });
    setLocalError('');
  };

  return (
    <div className="auth-page">
      <section className="auth-showcase" aria-label="康伴品牌介绍">
        <div className="auth-showcase__brand">
          <span className="auth-showcase__mark"><BrandIcon size={50} variant="glass" /></span>
          <div>
            <strong>康伴</strong>
            <span>老年健康智能助手</span>
          </div>
        </div>

        <div className="auth-showcase__hero">
          <h1>字大、温和、有依据，长辈健康有人陪</h1>
          <p>把复杂的医学资料拆成看得懂的日常步骤，连接用药提醒、饮食运动记录与三层知识百科。</p>
          <div className="auth-showcase__layers">
            <div className="auth-showcase__layer-item">
              <ApartmentOutlined style={{ fontSize: 20, color: '#a8d9ee' }} />
              <div>
                <strong>第一层 · Index 专题路由</strong>
                <span>快速识别口语症状与慢病主题</span>
              </div>
            </div>
            <div className="auth-showcase__layer-item">
              <ReadOutlined style={{ fontSize: 20, color: '#b4e4cf' }} />
              <div>
                <strong>第二层 · LLM Wiki 百科综述</strong>
                <span>15 篇结构化老年健康百科直达阅读</span>
              </div>
            </div>
            <div className="auth-showcase__layer-item">
              <FileSearchOutlined style={{ fontSize: 20, color: '#f4cda4' }} />
              <div>
                <strong>第三层 · RAG 权威原文核验</strong>
                <span>高危用药与急症自动下钻核验原始指南</span>
              </div>
            </div>
          </div>
        </div>

        <div className="auth-showcase__foot">
          健康信息仅供参考，急症请立即拨打 120。
        </div>
      </section>

      <section className="auth-form-pane">
        <Card className="auth-card">
          <div className="auth-card__title">
            <h2>欢迎回到康伴</h2>
            <p>登录后可保存您的用药计划、饮食营养与咨询历史</p>
          </div>

          <div className="quick-fill-bar" aria-label="快捷填入本地账号">
            <span>快捷填入：</span>
            <button type="button" className="quick-fill-chip" onClick={() => fillAccount('demo', '123456')}>
              长辈体验 (demo)
            </button>
            <button type="button" className="quick-fill-chip" onClick={() => fillAccount('admin', 'Admin@12345')}>
              管理员 (admin)
            </button>
          </div>

          <Spin spinning={isLoading}>
            {error && <Alert message={error} type="error" showIcon closable style={{ marginBottom: 16 }} />}
            {localError && <Alert message={localError} type="error" showIcon closable style={{ marginBottom: 16 }} />}
            {localSuccess && <Alert message={localSuccess} type="success" showIcon style={{ marginBottom: 16 }} />}
            <Form form={form} layout="vertical" onFinish={handleLogin} disabled={isLoading}>
              <Form.Item
                label="用户名或邮箱"
                name="username"
                rules={[{ required: true, message: '请输入用户名或邮箱' }, { min: 3, message: '用户名至少3个字符' }]}
              >
                <Input prefix={<UserOutlined />} placeholder="请输入用户名或邮箱" size="large" disabled={isLoading} />
              </Form.Item>
              <Form.Item
                label="密码"
                name="password"
                rules={[{ required: true, message: '请输入密码' }, { min: 6, message: '密码至少6个字符' }]}
              >
                <Input.Password prefix={<LockOutlined />} placeholder="请输入密码" size="large" disabled={isLoading} />
              </Form.Item>
              <Form.Item style={{ marginBottom: 8 }}>
                <Button type="primary" htmlType="submit" block size="large" loading={isLoading}>登录账号</Button>
              </Form.Item>
            </Form>

            <GuestEntry />
            <div className="auth-footer">还没有账户？<Link to="/register">立即注册</Link></div>
          </Spin>
        </Card>
      </section>
    </div>
  );
};

export default Login;
