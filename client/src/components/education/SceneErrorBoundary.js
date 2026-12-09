import React from 'react';

class SceneErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    console.warn('三维宣教场景已切换为静态模式：', error.message);
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="scene-fallback" role="status">
          <div className="fallback-organizer" aria-hidden="true">
            {['一', '二', '三', '四', '五', '六', '日'].map((day) => <span key={day}>周{day}</span>)}
          </div>
          <h3>当前设备使用静态展示</h3>
          <p>三维画面未能启动，文字步骤和宣教视频仍可使用。</p>
        </div>
      );
    }
    return this.props.children;
  }
}

export default SceneErrorBoundary;
