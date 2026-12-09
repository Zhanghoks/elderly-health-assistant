import React, { useState, useEffect, useRef } from 'react';
import {
  Card,
  Input,
  Button,
  List,
  Avatar,
  message,
  Spin,
  Empty,
  Space,
  Divider,
  Modal,
  Tooltip,
  Switch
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
  PauseOutlined
} from '@ant-design/icons';
import request from '../../api/request';
import dayjs from 'dayjs';
import { useAuth } from '../../context/AuthContext';
import useSpeechAssistant from './useSpeechAssistant';
import './AIAssistant.css';

const { TextArea } = Input;

const AIAssistant = () => {
  const { user } = useAuth();

  const [messages, setMessages] = useState([]);
  const [inputValue, setInputValue] = useState('');
  const [loading, setLoading] = useState(false);
  const [conversationId, setConversationId] = useState(null);
  const [conversations, setConversations] = useState([]);
  const [showHistory, setShowHistory] = useState(false);
  const messagesEndRef = useRef(null);
  const {
    isListening,
    interimText,
    recognitionSupported,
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

  // 自动滚动到最新消息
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

  // 获取对话历史列表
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

  // 加载历史对话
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

  // 删除对话
  const deleteConversation = async (id) => {
    try {
      const response = await request.delete(`/api/ai/conversations/${id}`);
      if (response.data.success) {
        message.success('删除成功');
        fetchConversations();
        if (conversationId === id) {
          // 如果删除的是当前对话，清空消息并停止旧回答播报。
          stopSpeaking();
          setMessages([]);
          setConversationId(null);
        }
      }
    } catch (error) {
      message.error('删除失败');
    }
  };

  // 开始新对话
  const startNewConversation = () => {
    stopListening();
    stopSpeaking();
    setMessages([]);
    setConversationId(null);
    setInputValue('');
    message.success('已开始新对话');
  };

  // 发送消息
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
      content: '正在理解您的问题并生成回答，请稍候…',
      pending: true,
      timestamp: new Date()
    };

    // 请求发出前立即显示用户问题和处理中状态，避免长时间只有按钮转圈。
    setMessages(prev => [...prev, userMessage, pendingMessage]);
    setInputValue('');
    setLoading(true);

    try {
      const response = await request.post('/api/ai/ask', {
        question,
        conversationId: conversationId
      }, { timeout: 60000 });

      if (response.data.success) {
        const { answer, conversationId: newConvId, sources, answerCheck, riskLevel } = response.data.data;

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
          timestamp: new Date()
        };
        setMessages(prev => prev.map(msg => msg.id === pendingMessage.id ? aiMessage : msg));
        if (autoSpeak) speak(answer, aiMessage.id);
      }
    } catch (error) {
      message.error(error.response?.data?.message || 'AI 回答失败，请稍后重试');
      setMessages(prev => prev.filter(msg => msg.id !== userMessage.id && msg.id !== pendingMessage.id));
      setInputValue(question);
    } finally {
      setLoading(false);
    }
  };

  // 快捷问题
  const quickQuestions = [
    '高血压患者饮食要注意什么？',
    '老年人适合做哪些运动？',
    '如何预防骨质疏松？',
    '糖尿病患者可以吃什么水果？'
  ];

  const handleQuickQuestion = (question) => {
    setInputValue(question);
  };

  // 守卫条件必须在所有 Hook 之后（React Hooks 规则）
  if (!user) {
    return <div>加载中...</div>;
  }

  return (
    <div className="ai-assistant-container">
      <Card
        title={
          <Space>
            <RobotOutlined style={{ fontSize: '24px', color: '#1890ff' }} />
            <span>AI 健康助手</span>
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
        className="ai-assistant-card"
      >
        {/* 消息列表 */}
        <div className="messages-container">
          {messages.length === 0 ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={
                <div>
                  <p>您好！我是您的健康助手 🤖</p>
                  <p>您可以向我咨询用药、饮食、运动等健康问题</p>
                  <p className="voice-welcome">也可以点击“语音输入”，说完后确认文字再发送。</p>
                  <Divider>快捷问题</Divider>
                  <Space direction="vertical" style={{ width: '100%' }}>
                    {quickQuestions.map((q, index) => (
                      <Button
                        key={index}
                        type="dashed"
                        block
                        onClick={() => handleQuickQuestion(q)}
                      >
                        {q}
                      </Button>
                    ))}
                  </Space>
                </div>
              }
            />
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
                      style={{
                        backgroundColor: msg.role === 'user' ? '#1890ff' : '#52c41a'
                      }}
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

        {/* 输入区域：语音识别只填入文字，由用户确认后发送。 */}
        <div className="voice-input-region">
          {isListening && (
            <div className="voice-status" role="status" aria-live="polite">
              <span className="listening-dot" aria-hidden="true" />
              <span>{interimText ? `正在识别：${interimText}` : '正在聆听，请说出您的健康问题…'}</span>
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
            <Tooltip title={recognitionSupported ? '点击开始，再次点击结束；识别后可修改文字' : '当前浏览器不支持语音输入，请使用最新版 Edge 或 Chrome'}>
              <Button
                icon={isListening ? <PauseOutlined /> : <AudioOutlined />}
                onClick={isListening ? stopListening : startListening}
                disabled={loading || !recognitionSupported}
                size="large"
                className={`voice-record-button${isListening ? ' is-listening' : ''}`}
                aria-label={isListening ? '停止语音输入' : '开始语音输入'}
              >
                {isListening ? '停止' : '语音输入'}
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
            {recognitionSupported ? '语音输入需要麦克风权限；识别结果不会自动发送。' : '当前浏览器不支持语音输入，请使用键盘输入。'}
            {speechSupported ? ' 每条回答均可单独播放。' : ' 当前浏览器不支持语音播报。'}
          </div>
        </div>
      </Card>

      {/* 历史对话弹窗 */}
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
                <Button
                  type="link"
                  onClick={() => loadConversation(conv._id)}
                >
                  加载
                </Button>,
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
