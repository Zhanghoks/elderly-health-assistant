// AI智能助手控制器（RAG 增强版）
const axios = require('axios');
const http = require('http');
const https = require('https');
const Conversation = require('../models/Conversation');
const deepseekConfig = require('../config/deepseek');
const ragService = require('../services/ragService');
const { getSafetyNotice } = require('../services/riskService');
const { assessRiskWithSemantics } = require('../services/semanticRiskService');
const { finalizeAnswer } = require('../services/answerSafetyService');
const { getCasualAnswer } = require('../services/casualConversationService');
const { getCrisisResponse } = require('../services/crisisConversationService');

// 复用到 DeepSeek 的 TCP/TLS 连接，减少连续提问时的握手等待。
const deepseekClient = axios.create({
  httpAgent: new http.Agent({ keepAlive: true, maxSockets: 10 }),
  httpsAgent: new https.Agent({ keepAlive: true, maxSockets: 10 })
});

// 支持的回答模式：
//   llm           - 纯 LLM（不检索知识库）
//   vector        - 纯 BGE 向量检索
//   rag           - BM25 关键词初检
//   rag_rerank    - BM25 + 精排（当前默认，保持稳定）
//   hybrid        - BM25 + 向量 RRF 混合召回
//   hybrid_rerank - 混合召回 + 精排
const VALID_MODES = ['llm', 'vector', 'rag', 'rag_rerank', 'hybrid', 'hybrid_rerank'];
const DEFAULT_MODE = 'rag_rerank';

// 本地备用回复函数（当 DeepSeek API 不可用时）
function generateLocalResponse(question) {
  const q = question.toLowerCase();

  // 关键词匹配
  if (q.includes('高血压') || q.includes('血压')) {
    return '关于高血压的建议：\n\n1. 饮食方面：减少食盐摄入，多吃新鲜蔬菜水果\n2. 运动方面：每天适度散步30分钟\n3. 用药方面：请严格遵医嘱服药，定期监测血压\n\n⚠️ 建议您咨询专业医生获取个性化方案。';
  }

  if (q.includes('糖尿病') || q.includes('血糖')) {
    return '关于糖尿病的建议：\n\n1. 饮食控制：选择低升糖指数食物，控制碳水化合物摄入\n2. 适度运动：每周运动5次，每次30分钟\n3. 监测血糖：定期检测空腹和餐后血糖\n\n⚠️ 请在医生指导下管理糖尿病。';
  }

  if (q.includes('运动') || q.includes('锻炼')) {
    return '适合老年人的运动建议：\n\n1. 散步：每天散步30-45分钟，有助于心血管健康\n2. 太极拳：提高平衡能力，缓解关节疼痛\n3. 游泳：低冲击性运动，适合关节不好的老人\n\n⚠️ 运动前请咨询医生，根据自身情况调整。';
  }

  if (q.includes('饮食') || q.includes('吃') || q.includes('营养')) {
    return '老年人饮食建议：\n\n1. 均衡饮食：每天摄入多种蔬菜水果\n2. 优质蛋白：鱼、肉、蛋、豆类轮流吃\n3. 补充钙质：多吃乳制品，预防骨质疏松\n4. 多喝水：每天饮水1500-2000ml\n\n⚠️ 具体饮食计划请咨询营养师。';
  }

  if (q.includes('用药') || q.includes('药物')) {
    return '用药安全建议：\n\n1. 遵医嘱：严格按照医生开具的剂量和时间服药\n2. 不自行停药：即使症状好转也不可擅自停药\n3. 注意相互作用：告知医生所有在服药物\n4. 定期复诊：及时反馈用药效果和不良反应\n\n⚠️ 如有不适请立即就医。';
  }

  // 默认回复
  return `您好！我是您的健康助手。

关于您的问题“${question}”，我建议：

1. 咨询专业医生获取个性化建议
2. 保持良好的生活习惯（规律作息、均衡饮食、适度运动）
3. 定期体检，关注身体变化

⚠️ 此建议仅供参考，具体问题请咨询专业医疗人员。

（注：AI 服务暂时不可用，以上为本地备用回复）`;
}

// 系统提示词 - 针对老年人健康助手定制
const SYSTEM_PROMPT = `你是一位专业的老年人健康助手，具备以下特点：

1. **专业知识**：精通用药管理、营养饮食、运动健康等领域
2. **沟通风格**：温和、耐心、易懂，使用简单明了的语言
3. **安全第一**：涉及疾病诊断和用药时，必须建议咨询专业医生
4. **实用建议**：提供具体可操作的健康建议

你的任务：
- 回答老年人关于健康、用药、饮食、运动的问题
- 提供安全、实用的健康建议
- 对于严重健康问题，建议就医
- 保持友好、鼓励的态度

回答要求：
- 先用一句话说结论，再给 2～4 个具体步骤，最后说明何时需要就医
- 使用老年人容易理解的短句，避免专业术语；正文以 200 字以内为佳，单句尽量不超过 60 字
- 涉及用药必须强调遵医嘱，不得指导用户自行停药、加量、减量或换药
- 不得仅凭用户描述作出确定诊断；资料不足时明确说“目前无法确定”
- 不得编造指南、研究或文献；不要自行生成参考文献区，系统会统一附加本次真实检索来源`;

// 导出供评估脚本复用，保证实验与线上提示词一致
exports.SYSTEM_PROMPT = SYSTEM_PROMPT;

// 检索知识库（数据库不可用时静默降级为空数组，不影响主流程）
async function safeRetrieve(question, mode, riskLevel) {
  if (mode === 'llm') return [];
  try {
    return await ragService.retrieveFromDB(question, mode, { riskLevel });
  } catch (error) {
    console.warn('知识库检索失败，本次按纯 LLM 模式回答:', error.message);
    return [];
  }
}

// AI 问答接口
exports.askQuestion = async (req, res) => {
  const requestStartedAt = performance.now();
  const timing = {};
  try {
    const { question, conversationId } = req.body;
    const userId = req.user.userId;
    const mode = VALID_MODES.includes(req.body.mode) ? req.body.mode : DEFAULT_MODE;

    if (!question || !question.trim()) {
      return res.status(400).json({ success: false, message: '问题不能为空', error_code: 'MISSING_QUESTION' });
    }

    let conversation;
    if (conversationId) {
      conversation = await Conversation.findOne({ _id: conversationId, userId });
      if (!conversation) {
        return res.status(404).json({ success: false, message: '对话不存在', error_code: 'CONVERSATION_NOT_FOUND' });
      }
    } else {
      conversation = new Conversation({
        userId,
        title: question.substring(0, 30) + (question.length > 30 ? '...' : ''),
        messages: []
      });
    }

    conversation.messages.push({ role: 'user', content: question, timestamp: new Date() });
    const recentMessages = conversation.messages.slice(-10).map((msg) => ({ role: msg.role, content: msg.content }));

    let stageStartedAt = performance.now();
    const crisisResponse = getCrisisResponse(question);
    const casualAnswer = crisisResponse ? null : getCasualAnswer(question);
    const localOnly = Boolean(crisisResponse || casualAnswer);
    const riskAssessment = crisisResponse ? crisisResponse.riskAssessment : casualAnswer ? {
      riskLevel: 'normal', responseType: 'general', source: 'casual-rule', context: null,
      semanticScores: null, needsClarification: false, followUpQuestion: null
    } : await assessRiskWithSemantics(question, {
      // 只把当前问题之前的历史用于承接式追问；急症与自伤危机仍优先看当前输入。
      history: recentMessages.slice(0, -1)
    });
    timing.riskMs = performance.now() - stageStartedAt;
    const questionRisk = riskAssessment.riskLevel;

    stageStartedAt = performance.now();
    const knowledgeDocs = localOnly ? [] : await safeRetrieve(question, mode, questionRisk);
    const systemPrompt = localOnly ? null : ragService.buildAugmentedPrompt(SYSTEM_PROMPT, knowledgeDocs);
    timing.retrievalMs = performance.now() - stageStartedAt;

    stageStartedAt = performance.now();
    let aiAnswer = crisisResponse ? crisisResponse.answer : casualAnswer;
    const generation = crisisResponse
      ? { provider: 'local_crisis', model: null }
      : casualAnswer ? { provider: 'local_casual', model: null }
        : { provider: 'deepseek', model: deepseekConfig.model };
    if (!localOnly) {
      try {
        if (!deepseekConfig.apiKey) throw new Error('DEEPSEEK_API_KEY 未配置');
        const deepseekResponse = await deepseekClient.post(
          deepseekConfig.chatCompletionsUrl,
          {
            model: deepseekConfig.model,
            messages: [{ role: 'system', content: systemPrompt }, ...recentMessages],
            temperature: deepseekConfig.temperature,
            max_tokens: deepseekConfig.maxTokens,
            stream: false
          },
          {
            headers: { Authorization: `Bearer ${deepseekConfig.apiKey}`, 'Content-Type': 'application/json' },
            timeout: deepseekConfig.timeout
          }
        );
        aiAnswer = deepseekResponse.data.choices[0].message.content;
      } catch (apiError) {
        generation.provider = 'local_fallback';
        generation.model = null;
        console.warn('DeepSeek API 调用失败，使用本地备用回复:', apiError.message,
          apiError.response ? `(HTTP ${apiError.response.status})` : '');
        aiAnswer = generateLocalResponse(question);
      }
    }
    timing.generationMs = performance.now() - stageStartedAt;

    // 安全门固定在“持久化 + HTTP 返回 + 语音播报”之前，危险原文没有异步展示窗口。
    stageStartedAt = performance.now();
    const reviewedAnswer = localOnly ? {
      answer: aiAnswer,
      check: {
        status: 'passed', issues: [], reviewStage: 'pre-delivery', deliveryAction: 'released',
        originalAnswerWithheld: false, finalAnswerOnly: true, citationStatus: 'not-applicable',
        verifiedSourceCount: 0, medicalFactStatus: 'not-applicable', readability: { status: 'concise' }
      }
    } : finalizeAnswer({
      answer: aiAnswer, riskAssessment, knowledgeDocs, safetyNotice: getSafetyNotice(questionRisk)
    });
    timing.safetyMs = performance.now() - stageStartedAt;
    aiAnswer = reviewedAnswer.answer;
    const sources = ragService.toSources(knowledgeDocs);

    stageStartedAt = performance.now();
    conversation.messages.push({
      role: 'assistant', content: aiAnswer, sources, answerCheck: reviewedAnswer.check,
      riskLevel: questionRisk, timestamp: new Date()
    });
    await conversation.save();
    timing.persistenceMs = performance.now() - stageStartedAt;
    timing.serverTotalMs = performance.now() - requestStartedAt;
    const roundedTiming = Object.fromEntries(Object.entries(timing).map(([key, value]) => [key, Math.round(value * 10) / 10]));

    res.status(200).json({
      success: true,
      message: 'AI 回答成功',
      data: {
        conversationId: conversation._id,
        question,
        answer: aiAnswer,
        mode,
        generation,
        riskLevel: questionRisk,
        risk: {
          responseType: riskAssessment.responseType,
          source: riskAssessment.source,
          context: riskAssessment.context,
          semanticScores: riskAssessment.semanticScores,
          needsClarification: riskAssessment.needsClarification,
          followUpQuestion: riskAssessment.followUpQuestion,
          slots: riskAssessment.slots
        },
        answerCheck: reviewedAnswer.check,
        sources,
        timing: roundedTiming,
        timestamp: new Date()
      }
    });
  } catch (error) {
    console.error('AI 问答错误:', error.message);
    if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
      return res.status(504).json({ success: false, message: 'AI 服务响应超时，请稍后重试', error_code: 'AI_TIMEOUT' });
    }
    res.status(500).json({ success: false, message: 'AI 服务暂时不可用，请稍后重试', error_code: 'INTERNAL_SERVER_ERROR' });
  }
};

// 获取对话历史列表
exports.getConversations = async (req, res) => {
  try {
    const userId = req.user.userId;
    const { page = 1, limit = 20 } = req.query;

    const conversations = await Conversation.find({ userId })
      .sort({ updatedAt: -1 })
      .skip((page - 1) * limit)
      .limit(parseInt(limit))
      .select('title messages createdAt updatedAt')
      .lean();

    // 为每个对话添加消息数量和最后一条消息
    const conversationsWithInfo = conversations.map(conv => {
      const lastMsg = conv.messages[conv.messages.length - 1];
      return {
        _id: conv._id,
        title: conv.title,
        messageCount: conv.messages.length,
        lastMessage: lastMsg ? lastMsg.content.substring(0, 50) + '...' : '',
        createdAt: conv.createdAt,
        updatedAt: conv.updatedAt
      };
    });

    const total = await Conversation.countDocuments({ userId });

    res.status(200).json({
      success: true,
      message: '获取对话列表成功',
      data: {
        conversations: conversationsWithInfo,
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total
        }
      }
    });

  } catch (error) {
    console.error('获取对话列表错误:', error);
    res.status(500).json({
      success: false,
      message: '获取对话列表失败',
      error_code: 'INTERNAL_SERVER_ERROR'
    });
  }
};

// 获取单个对话详情
exports.getConversation = async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.userId;

    const conversation = await Conversation.findOne({ _id: id, userId });

    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: '对话不存在',
        error_code: 'CONVERSATION_NOT_FOUND'
      });
    }

    res.status(200).json({
      success: true,
      message: '获取对话详情成功',
      data: conversation
    });

  } catch (error) {
    console.error('获取对话详情错误:', error);
    res.status(500).json({
      success: false,
      message: '获取对话详情失败',
      error_code: 'INTERNAL_SERVER_ERROR'
    });
  }
};

// 删除对话
exports.deleteConversation = async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.userId;

    const conversation = await Conversation.findOne({ _id: id, userId });

    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: '对话不存在',
        error_code: 'CONVERSATION_NOT_FOUND'
      });
    }

    await Conversation.deleteOne({ _id: id, userId });

    res.status(200).json({
      success: true,
      message: '删除对话成功'
    });

  } catch (error) {
    console.error('删除对话错误:', error);
    res.status(500).json({
      success: false,
      message: '删除对话失败',
      error_code: 'INTERNAL_SERVER_ERROR'
    });
  }
};
