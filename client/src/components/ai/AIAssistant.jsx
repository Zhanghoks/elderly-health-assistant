import React, { useState, useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import {
  Card,
  Input,
  Button,
  List,
  Avatar,
  message,
  Spin,
  Space,
  Modal,
  Tooltip,
  Switch,
  Select
} from 'antd';
import {
  SendOutlined,
  UserOutlined,
  RobotOutlined,
  DeleteOutlined,
  HistoryOutlined,
  PlusOutlined,
  AudioOutlined,
  SoundOutlined,
  PauseOutlined,
  MessageOutlined,
  ApartmentOutlined
} from '@ant-design/icons';
import request from '../../api/request';
import dayjs from 'dayjs';
import { useAuth } from '../../context/AuthContext';
import useSpeechAssistant from './useSpeechAssistant';
import RetrievalTraceCard from './RetrievalTraceCard';
import './AIAssistant.css';

const { TextArea } = Input;

const RETRIEVAL_MODES = [
  { value: 'layered', label: '三层智能级联（Index → Wiki → RAG）' },
  { value: 'layered_full', label: '三层全融合（每次全查）' },
  { value: 'wiki_only', label: '仅百科（Index → LLM Wiki）' },
  { value: 'rag_rerank', label: '经典 RAG（BM25 + 重排）' },
  { value: 'llm', label: '纯大模型回答' }
];

const QUICK_GROUPS = [
  {
    title: '日常健康与顶刊循证（优先由 Index + LLM Wiki 直达）',
    questions: [
      '《柳叶刀》预防痴呆的14项风险因素有哪些？',
      '60岁以上老人每天走多少步最好？',
      '糖尿病老人能不能吃水果？',
      '如何预防老年肌少症和衰弱？'
    ]
  },
  {
    title: '用药安全与急症（自动下钻第三层 RAG 核验原文）',
    questions: [
      '血压降到正常了可以停降压药吗？',
      '降压药漏服了一次怎么办？',
      '中风怎么快速识别？',
      '老人胸口剧痛出大汗怎么办？'
    ]
  }
];

const AIAssistant = () => {
  const { user } = useAuth();
  const location = useLocation();

  const [messages, setMessages] = useState([]);
  const [inputValue, setInputValue] = useState('');
  const [mode, setMode] = useState('layered');
  const [loading, setLoading] = useState(false);
  const [conversationId, setConversationId] = useState(null);
  const [conversations, setConversations] = useState([]);
  const [showHistory, setShowHistory] = useState(false);
  const messagesEndRef = useRef(null);
  const {
    isListening,
    isRecognizing,
    interimText,
    recognitionSupported,
    officialRecognitionSupported,
    startListening,
    stopListening,
    speechSupported,
    speechProvider,
    speakingId,
    autoSpeak,
    changeAutoSpeak,
    speak,
    stopSpeaking
  } = useSpeechAssistant({ inputValue, setInputValue });

  // 支持从药物详情或健康百科带 ?q=... 跳转填入问题
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const q = params.get('q');
    if (q) setInputValue(q);
  }, [location.search]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  useEffect(() => {
    if (showHistory) {
      fetchConversations();
    }
  }, [showHistory]);

  const fetchConversations = async () => {
    try {
      const response = await request.get('/api/ai/conversations');
      if (response.data.success) {
        setConversations(response.data.data.conversations);
      }
    } catch (error) {
      message.error('获取对话历史失败');
    }
  };

  const loadConversation = async (id) => {
    try {
      stopListening();
      stopSpeaking();
      const response = await request.get(`/api/ai/conversations/${id}`);
      if (response.data.success) {
        const conv = response.data.data;
        setMessages(conv.messages);
        setConversationId(conv._id);
        setShowHistory(false);
        message.success('对话加载成功');
      }
    } catch (error) {
      message.error('加载对话失败');
    }
  };

  const deleteConversation = async (id) => {
    try {
      const response = await request.delete(`/api/ai/conversations/${id}`);
      if (response.data.success) {
        message.success('删除成功');
        fetchConversations();
        if (conversationId === id) {
          stopSpeaking();
          setMessages([]);
          setConversationId(null);
        }
      }
    } catch (error) {
      message.error('删除失败');
    }
  };

  const startNewConversation = () => {
    stopListening();
    stopSpeaking();
    setMessages([]);
    setConversationId(null);
    setInputValue('');
    message.success('已开始新对话');
  };

  const handleSend = async () => {
    const question = inputValue.trim();
    if (!question) {
      message.warning('请输入问题');
      return;
    }
    if (loading) return;

    stopListening();
    stopSpeaking();
    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const userMessage = {
      id: `${requestId}-user`,
      role: 'user',
      content: question,
      timestamp: new Date()
    };
    const pendingMessage = {
      id: `${requestId}-pending`,
      role: 'assistant',
      content: '正在依次经过 Index 索引、LLM Wiki 百科与权威检索生成回答…',
      pending: true,
      timestamp: new Date()
    };

    setMessages((prev) => [...prev, userMessage, pendingMessage]);
    setInputValue('');
    setLoading(true);

    try {
      const response = await request.post('/api/ai/ask', {
        question,
        conversationId,
        mode
      }, { timeout: 60000 });

      if (response.data.success) {
        const {
          answer,
          conversationId: newConvId,
          sources,
          answerCheck,
          riskLevel,
          retrievalTrace
        } = response.data.data;

        if (!conversationId) {
          setConversationId(newConvId);
        }

        const aiMessage = {
          id: `${requestId}-assistant`,
          role: 'assistant',
          content: answer,
          sources: sources || [],
          answerCheck,
          riskLevel,
          retrievalTrace,
          timestamp: new Date()
        };
        setMessages((prev) => prev.map((msg) => (msg.id === pendingMessage.id ? aiMessage : msg)));
        if (autoSpeak) speak(answer, aiMessage.id);
      }
    } catch (error) {
      message.error(error.response?.data?.message || 'AI 回答失败，请稍后重试');
      setMessages((prev) => prev.filter((msg) => msg.id !== userMessage.id && msg.id !== pendingMessage.id));
      setInputValue(question);
    } finally {
      setLoading(false);
    }
  };

  if (!user) {
    return <div className="module-loading">加载中...</div>;
  }

  return (
    <div className="ai-assistant-container">
      <header className="module-header">
        <div className="module-header__main">
          <span className="module-header__kicker"><MessageOutlined /> AI 健康问答</span>
          <h2>三层护航，问得明白、答得有据</h2>
          <p>采用「① Index 索引路由 → ② LLM Wiki 专题百科 → ③ RAG 权威原文」智能级联，高危与急症自动核验原始指南。</p>
        </div>
        <div className="module-header__actions">
          <Select
            aria-label="选择检索增强模式"
            value={mode}
            onChange={setMode}
            options={RETRIEVAL_MODES}
            style={{ minWidth: 260 }}
            size="large"
            suffixIcon={<ApartmentOutlined />}
          />
        </div>
      </header>

      <Card
        title={
          <Space>
            <RobotOutlined className="assistant-title-icon" />
            <span>康伴健康对话</span>
          </Space>
        }
        extra={
          <div className="assistant-header-actions">
            <Tooltip title={speechSupported ? '优先使用晓晓中文自然语音；网络失败时自动切换系统语音' : '当前浏览器不支持语音播报'}>
              <span className="auto-speak-control">
                <SoundOutlined />
                <span>自动播报</span>
                <Switch
                  size="small"
                  checked={autoSpeak}
                  onChange={changeAutoSpeak}
                  disabled={!speechSupported}
                  aria-label="新回答自动播报"
                />
              </span>
            </Tooltip>
            {speakingId !== null && (
              <>
                <span className="speech-provider-label">
                  {speechProvider === 'neural' ? '晓晓自然语音' : '系统语音'}
                </span>
                <Button icon={<PauseOutlined />} onClick={stopSpeaking}>
                  停止播报
                </Button>
              </>
            )}
            <Button icon={<PlusOutlined />} onClick={startNewConversation}>
              新对话
            </Button>
            <Button icon={<HistoryOutlined />} onClick={() => setShowHistory(true)}>
              历史
            </Button>
          </div>
        }
        className="ai-assistant-card surface-card"
      >
        <div className="messages-container">
          {messages.length === 0 ? (
            <div className="assistant-welcome">
              <div className="assistant-welcome__hero">
                <span className="assistant-welcome__badge"><RobotOutlined /></span>
                <h3>您好，请问今天想了解哪方面健康问题？</h3>
                <p>支持打字或下方“语音输入”。每条回答都会展示三层检索链路与真实权威来源。</p>
              </div>
              <div className="quick-question-groups">
                {QUICK_GROUPS.map((group) => (
                  <div key={group.title} className="quick-question-group">
                    <h4>{group.title}</h4>
                    <div className="quick-question-grid">
                      {group.questions.map((q) => (
                        <button
                          key={q}
                          type="button"
                          className="quick-question-btn"
                          onClick={() => setInputValue(q)}
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <List
              dataSource={messages}
              renderItem={(msg, index) => (
                <div
                  key={msg.id || msg._id || index}
                  className={`message-item ${msg.role === 'user' ? 'user-message' : 'ai-message'}`}
                >
                  <div className="message-avatar">
                    <Avatar
                      icon={msg.role === 'user' ? <UserOutlined /> : <RobotOutlined />}
                      className={msg.role === 'user' ? 'avatar-user' : 'avatar-ai'}
                    />
                  </div>
                  <div className="message-content">
                    <div className="message-bubble">
                      <div className={`message-text${msg.pending ? ' message-text--pending' : ''}`}>
                        {msg.pending && <Spin size="small" />}
                        <span>{msg.content}</span>
                      </div>
                      {msg.role === 'assistant' && !msg.pending && (
                        <div className="answer-meta">
                          {msg.riskLevel === 'emergency' && <span className="answer-tag emergency">紧急情况</span>}
                          {msg.riskLevel === 'high' && <span className="answer-tag consult">需专业咨询</span>}
                          {msg.answerCheck?.status === 'repaired' && (
                            <span className="answer-tag repaired">已修正不安全表述</span>
                          )}
                          {msg.answerCheck?.citationStatus === 'retrieved-sources-attached' && (
                            <Tooltip title="仅表示引用来自本次真实检索结果，不代表医学内容已经人工审核。">
                              <span className="answer-tag verified">引用范围已核对</span>
                            </Tooltip>
                          )}
                          {msg.answerCheck?.readability?.status === 'needs-simplification' && (
                            <span className="answer-tag readability">内容较长，请分段阅读</span>
                          )}
                        </div>
                      )}
                      {msg.role === 'assistant' && !msg.pending && msg.retrievalTrace && (
                        <RetrievalTraceCard trace={msg.retrievalTrace} />
                      )}
                      {msg.sources && msg.sources.length > 0 && !msg.content.includes('【本次检索来源】') && (
                        <div className="legacy-sources">
                          参考：{msg.sources.map((s) => s.title).join('、')}
                        </div>
                      )}
                      <div className="message-footer">
                        {msg.role === 'assistant' && !msg.pending && speechSupported && (
                          <Button
                            type="text"
                            size="small"
                            className="speak-answer-button"
                            icon={speakingId === (msg.id || msg._id || `history-${index}`) ? <PauseOutlined /> : <SoundOutlined />}
                            onClick={() => {
                              const messageId = msg.id || msg._id || `history-${index}`;
                              if (speakingId === messageId) stopSpeaking();
                              else speak(msg.content, messageId);
                            }}
                            aria-label={speakingId === (msg.id || msg._id || `history-${index}`) ? '停止播报这条回答' : '播放这条回答'}
                          >
                            {speakingId === (msg.id || msg._id || `history-${index}`) ? '停止播报' : '播放回答'}
                          </Button>
                        )}
                        <span className="message-time">
                          {dayjs(msg.timestamp).format('HH:mm')}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            />
          )}
          <div ref={messagesEndRef} />
        </div>

        <div className="voice-input-region">
          {(isListening || isRecognizing) && (
            <div className="voice-status" role="status" aria-live="polite">
              <span className="listening-dot" aria-hidden="true" />
              <span>
                {isRecognizing
                  ? '正在识别语音，请稍等…'
                  : interimText ? `正在识别：${interimText}` : '正在聆听，请说出您的健康问题…'}
              </span>
            </div>
          )}
          <div className="input-container">
            <TextArea
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder="请输入健康问题，或点击“语音输入”..."
              autoSize={{ minRows: 2, maxRows: 4 }}
              onPressEnter={(e) => {
                if (!e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              disabled={loading}
              aria-label="健康问题输入框"
            />
            <Tooltip title={recognitionSupported ? '点击开始，再次点击结束；识别后可修改文字' : '当前浏览器不支持语音输入，请使用键盘输入'}>
              <Button
                icon={isListening ? <PauseOutlined /> : <AudioOutlined />}
                onClick={isListening ? stopListening : startListening}
                disabled={loading || !recognitionSupported || isRecognizing}
                size="large"
                className={`voice-record-button${isListening ? ' is-listening' : ''}`}
                aria-label={isRecognizing ? '正在识别语音' : isListening ? '停止语音输入' : '开始语音输入'}
              >
                {isRecognizing ? '识别中' : isListening ? '停止' : '语音输入'}
              </Button>
            </Tooltip>
            <Button
              type="primary"
              icon={<SendOutlined />}
              onClick={handleSend}
              loading={loading}
              disabled={!inputValue.trim()}
              size="large"
              className="voice-send-button"
            >
              发送
            </Button>
          </div>
          <div className="voice-help">
            {recognitionSupported
              ? `${officialRecognitionSupported ? '语音输入优先使用官方识别，失败时自动切换浏览器识别' : '语音输入使用浏览器识别'}；需要麦克风权限，识别结果不会自动发送。`
              : '当前浏览器不支持语音输入，请使用键盘输入。'}
            {speechSupported ? ' 每条回答均可单独播放。' : ' 当前浏览器不支持语音播报。'}
          </div>
        </div>
      </Card>

      <Modal
        title="历史对话"
        open={showHistory}
        onCancel={() => setShowHistory(false)}
        footer={null}
        width={600}
      >
        <List
          dataSource={conversations}
          renderItem={(conv) => (
            <List.Item
              actions={[
                <Button type="link" onClick={() => loadConversation(conv._id)}>加载</Button>,
                <Button
                  type="link"
                  danger
                  icon={<DeleteOutlined />}
                  onClick={() => {
                    Modal.confirm({
                      title: '确认删除',
                      content: '确定要删除这个对话吗？',
                      onOk: () => deleteConversation(conv._id)
                    });
                  }}
                >
                  删除
                </Button>
              ]}
            >
              <List.Item.Meta
                avatar={<Avatar icon={<RobotOutlined />} />}
                title={conv.title}
                description={
                  <Space direction="vertical" size="small">
                    <div>{conv.lastMessage}</div>
                    <div style={{ fontSize: '12px', color: '#999' }}>
                      {conv.messageCount} 条消息 · {dayjs(conv.updatedAt).format('YYYY-MM-DD HH:mm')}
                    </div>
                  </Space>
                }
              />
            </List.Item>
          )}
        />
      </Modal>
    </div>
  );
};

export default AIAssistant;
