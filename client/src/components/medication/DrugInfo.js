import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Input, Card, Button, Typography, Divider, Empty, message, Tag } from 'antd';
import { MedicineBoxOutlined, MessageOutlined, SearchOutlined, WarningOutlined } from '@ant-design/icons';
import request from '../../api/request';
import './DrugInfo.css';

const { Title, Paragraph, Text } = Typography;

const FALLBACK_QUICK_DRUGS = ['阿司匹林', '氨氯地平', '二甲双胍', '阿托伐他汀', '硝酸甘油', '钙补充剂', '降压灵'];

const DrugInfo = () => {
  const navigate = useNavigate();
  const [drugName, setDrugName] = useState('');
  const [drugInfo, setDrugInfo] = useState(null);
  const [catalog, setCatalog] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    request.get('/api/medication/drugs')
      .then((res) => {
        if (res.data?.success && Array.isArray(res.data.data)) {
          setCatalog(res.data.data);
        }
      })
      .catch(() => {});
  }, []);

  const handleSearch = async (targetName) => {
    const query = String(targetName !== undefined ? targetName : drugName).trim();
    if (!query) {
      message.warning('请输入药物名称');
      return;
    }
    if (targetName !== undefined) setDrugName(query);
    setLoading(true);
    try {
      const response = await request.get(`/api/medication/drug-info?drugName=${encodeURIComponent(query)}`);
      if (response.data.success) {
        setDrugInfo(response.data.data);
      }
    } catch (error) {
      setDrugInfo(null);
      message.error('未找到该药物信息，请尝试其他常用药名');
    } finally {
      setLoading(false);
    }
  };

  const quickDrugs = catalog.length ? catalog.map((d) => d.drugName) : FALLBACK_QUICK_DRUGS;

  return (
    <div className="drug-info-page">
      <header className="module-header">
        <div className="module-header__main">
          <span className="module-header__kicker"><MedicineBoxOutlined /> 药物信息</span>
          <h2>查清药品用法、禁忌与相互作用</h2>
          <p>支持输入药名或点击下方常用老年药物标签快速查看；涉及停药、加减量或换药请务必咨询医生。</p>
        </div>
      </header>

      <Card className="surface-card drug-search-card">
        <div className="drug-search-bar">
          <Input
            size="large"
            placeholder="请输入药物名称（如：阿司匹林、氨氯地平、二甲双胍）"
            prefix={<SearchOutlined />}
            value={drugName}
            onChange={(e) => setDrugName(e.target.value)}
            onPressEnter={() => handleSearch()}
            aria-label="药物名称输入框"
          />
          <Button size="large" type="primary" onClick={() => handleSearch()} loading={loading}>
            查询药品
          </Button>
        </div>
        <div className="drug-quick-chips" aria-label="常用老年药物快捷查询">
          <span className="drug-quick-chips__label">常用药物：</span>
          {quickDrugs.map((name) => (
            <button
              key={name}
              type="button"
              className={`drug-chip ${drugInfo?.drugName === name ? 'is-active' : ''}`}
              onClick={() => handleSearch(name)}
            >
              {name}
            </button>
          ))}
        </div>
      </Card>

      {drugInfo ? (
        <Card className="surface-card drug-detail-card">
          <div className="drug-detail-head">
            <div>
              <Title level={2} style={{ margin: 0 }}>{drugInfo.drugName}</Title>
              <Paragraph style={{ margin: '6px 0 0' }}><Text strong>活性成分：</Text>{drugInfo.activeIngredient}</Paragraph>
            </div>
            <div className="drug-detail-actions">
              <Tag color="teal">{drugInfo.category}</Tag>
              <Button
                icon={<MessageOutlined />}
                onClick={() => navigate(`/ai?q=${encodeURIComponent(`服用${drugInfo.drugName}需要注意什么？`)}`)}
              >
                向 AI 咨询用药安全
              </Button>
            </div>
          </div>

          <Divider />

          <div className="drug-detail-grid">
            <div className="drug-detail-block">
              <Title level={4}>药物说明</Title>
              <Paragraph>{drugInfo.description}</Paragraph>
            </div>
            <div className="drug-detail-block">
              <Title level={4}>主治功效</Title>
              <Paragraph>{drugInfo.indications}</Paragraph>
            </div>
            <div className="drug-detail-block">
              <Title level={4}>用法用量参考</Title>
              <Paragraph>{drugInfo.dosageInfo}</Paragraph>
            </div>
            <div className="drug-detail-block">
              <Title level={4}>药物相互作用</Title>
              <Paragraph>{drugInfo.interactions}</Paragraph>
            </div>
          </div>

          <div className="drug-alert-box drug-alert-box--warn">
            <Title level={4}><WarningOutlined /> 常见副作用</Title>
            <Paragraph>{drugInfo.sideEffects}</Paragraph>
          </div>

          <div className="drug-alert-box drug-alert-box--danger">
            <Title level={4}><WarningOutlined /> 禁忌症与慎用人群</Title>
            <Paragraph>{drugInfo.contraindications}</Paragraph>
          </div>

          <Divider />
          <div className="drug-detail-meta">
            <span><Text type="secondary">生产厂家：{drugInfo.manufacturer}</Text></span>
            <span><Text type="secondary">储存条件：{drugInfo.storageConditions}</Text></span>
          </div>
        </Card>
      ) : (
        <Card className="surface-card">
          <Empty description="输入药物名称或点击上方常用药物标签，即可查看说明、副作用与禁忌症" />
        </Card>
      )}
    </div>
  );
};

export default DrugInfo;
