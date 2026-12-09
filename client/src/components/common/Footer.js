import React from 'react';
import { SafetyCertificateOutlined } from '@ant-design/icons';

const Footer = () => (
  <footer className="app-footer">
    <span><SafetyCertificateOutlined /> 康伴提供健康信息与自我管理工具，不能替代医生诊断。</span>
    <span>如遇胸痛、呼吸困难、意识不清等急症，请立即拨打 120。</span>
  </footer>
);

export default Footer;
