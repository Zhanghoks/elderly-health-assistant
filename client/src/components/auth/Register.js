import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Form, Input, Button, Card, Alert, Spin, Select, Row, Col } from 'antd';
import { UserOutlined, LockOutlined, MailOutlined } from '@ant-design/icons';
import BrandIcon from '../common/BrandIcon';
import { useAuth } from '../../context/AuthContext';
import GuestEntry from './GuestEntry';
import './Auth.css';

const Register = () => {
  const navigate = useNavigate();
  const { register, isLoading, error } = useAuth();
  const [form] = Form.useForm();
  const [localError, setLocalError] = useState('');
  const [localSuccess, setLocalSuccess] = useState('');

  const handleRegister = async (values) => {
    try {
      setLocalError('');
      setLocalSuccess('');
      if (values.password !== values.passwordConfirm) {
        setLocalError('两次输入的密码不一致');
        return;
      }
      const result = await register(values);
      if (result.success) {
        setLocalSuccess('注册成功！正在进入首页...');
        setTimeout(() => navigate('/'), 1000);
      } else {
        setLocalError(result.message || '注册失败');
      }
    } catch (err) {
      setLocalError(err.response?.data?.message || '注册失败，请检查网络连接');
    }
  };

  return (
    <div className="auth-page">
      <section className="auth-showcase" aria-label="康伴注册说明">
        <div className="auth-showcase__brand">
          <span className="auth-showcase__mark"><BrandIcon size={50} variant="glass" /></span>
          <div>
            <strong>康伴</strong>
            <span>老年健康智能助手</span>
          </div>
        </div>
        <div className="auth-showcase__hero">
          <h1>为长辈与家人建立专属健康档案</h1>
          <p>注册后即可安全记录每日用药提醒、营养餐食、运动量与一对一问答历史，多账号数据严格隔离。</p>
        </div>
        <div className="auth-showcase__foot">
          数据仅保存在本地数据库，支持游客体验与随时退出。
        </div>
      </section>

      <section className="auth-form-pane">
        <Card className="auth-card">
          <div className="auth-card__title">
            <h2>创建新账户</h2>
            <p>填写基本信息，几步即可开始使用</p>
          </div>
          <Spin spinning={isLoading}>
            {error && <Alert message={error} type="error" showIcon closable style={{ marginBottom: 16 }} />}
            {localError && <Alert message={localError} type="error" showIcon closable style={{ marginBottom: 16 }} />}
            {localSuccess && <Alert message={localSuccess} type="success" showIcon style={{ marginBottom: 16 }} />}

            <Form form={form} layout="vertical" onFinish={handleRegister} disabled={isLoading}>
              <Row gutter={12}>
                <Col xs={24} sm={12}>
                  <Form.Item
                    label="用户名"
                    name="username"
                    rules={[
                      { required: true, message: '请输入用户名' },
                      { min: 3, message: '至少3个字符' },
                      { pattern: /^[a-zA-Z0-9_]+$/, message: '只能含字母、数字和下划线' }
                    ]}
                  >
                    <Input prefix={<UserOutlined />} placeholder="如 zhangsan" size="large" />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12}>
                  <Form.Item
                    label="称呼"
                    name="firstName"
                  >
                    <Input placeholder="如 张大爷（可选）" size="large" />
                  </Form.Item>
                </Col>
              </Row>

              <Form.Item
                label="邮箱"
                name="email"
                rules={[
                  { required: true, message: '请输入邮箱' },
                  { type: 'email', message: '请输入有效的邮箱地址' }
                ]}
              >
                <Input prefix={<MailOutlined />} placeholder="请输入邮箱地址" size="large" />
              </Form.Item>

              <Row gutter={12}>
                <Col xs={24} sm={12}>
                  <Form.Item
                    label="密码"
                    name="password"
                    rules={[{ required: true, message: '请输入密码' }, { min: 6, message: '至少6个字符' }]}
                  >
                    <Input.Password prefix={<LockOutlined />} placeholder="至少6位密码" size="large" />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12}>
                  <Form.Item
                    label="确认密码"
                    name="passwordConfirm"
                    rules={[{ required: true, message: '请再次输入密码' }, { min: 6, message: '至少6个字符' }]}
                  >
                    <Input.Password prefix={<LockOutlined />} placeholder="再输入一次" size="large" />
                  </Form.Item>
                </Col>
              </Row>

              <Row gutter={12}>
                <Col xs={12} sm={8}>
                  <Form.Item label="年龄" name="age">
                    <Input type="number" placeholder="可选" size="large" min={0} max={150} />
                  </Form.Item>
                </Col>
                <Col xs={12} sm={8}>
                  <Form.Item label="性别" name="gender" initialValue="其他">
                    <Select size="large">
                      <Select.Option value="男">男</Select.Option>
                      <Select.Option value="女">女</Select.Option>
                      <Select.Option value="其他">其他</Select.Option>
                    </Select>
                  </Form.Item>
                </Col>
                <Col xs={24} sm={8}>
                  <Form.Item label="联系电话" name="phone">
                    <Input placeholder="可选" size="large" />
                  </Form.Item>
                </Col>
              </Row>

              <Form.Item style={{ marginBottom: 8 }}>
                <Button type="primary" htmlType="submit" block size="large" loading={isLoading}>
                  完成注册
                </Button>
              </Form.Item>
            </Form>

            <GuestEntry />
            <div className="auth-footer">已有账户？<Link to="/login">立即登录</Link></div>
          </Spin>
        </Card>
      </section>
    </div>
  );
};

export default Register;
