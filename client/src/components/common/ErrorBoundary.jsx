import React from 'react';
import { ExclamationCircleOutlined, HomeOutlined, ReloadOutlined } from '@ant-design/icons';
import { isChunkLoadError, recoverFromChunkLoadError, reportClientError } from '../../utils/errorReporting';

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    console.error('页面渲染异常:', error, info);
    reportClientError({ source: 'react-error-boundary', error, route: window.location.pathname });
    if (isChunkLoadError(error)) recoverFromChunkLoadError();
  }

  render() {
    if (this.state.hasError) {
      return (
        <section className="error-boundary-card" role="alert">
          <ExclamationCircleOutlined style={{ fontSize: 44, color: 'var(--color-brand)', marginBottom: 14 }} />
          <h2>页面加载出了点小状况</h2>
          <p>请放心，您的健康记录不会丢失。您可以返回首页或重新加载当前页面。</p>
          <div className="error-boundary-card__actions">
            <button
              type="button"
              className="button button--primary"
              onClick={() => {
                this.setState({ hasError: false });
                if (this.props.onHome) this.props.onHome();
                else window.location.assign('/');
              }}
            >
              <HomeOutlined /> 返回首页
            </button>
            <button
              type="button"
              className="button button--secondary"
              onClick={() => window.location.reload()}
            >
              <ReloadOutlined /> 刷新页面
            </button>
          </div>
        </section>
      );
    }
    return this.props.children;
  }
}

export default ErrorBoundary;
