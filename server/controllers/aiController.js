// AI智能助手控制器（三层检索增强：Index → LLM Wiki → RAG）
const axios = require('axios');
const http = require('http');
const https = require('https');
const Conversation = require('../models/Conversation');
const deepseekConfig = require('../config/deepseek');
const ragService = require('../services/ragService');
const layeredRetrievalService = require('../services/layeredRetrievalService');
const demoStore = require('../services/localDemoStore');
const { getSafetyNotice } = require('../services/riskService');
const { assessRiskWithSemantics } = require('../services/semanticRiskService');
const { finalizeAnswer } = require('../services/answerSafetyService');
const { getCasualAnswer } = require('../services/casualConversationService');
const { getCrisisResponse } = require('../services/crisisConversationService');
const { recordAnonymousQa } = require('../services/anonymousQaLogService');

// 复用到 DeepSeek 的 TCP/TLS 连接，减少连续提问时的握手等待。
const deepseekClient = axios.create({
  httpAgent: new http.Agent({ keepAlive: true, maxSockets: 10 }),
  httpsAgent: new https.Agent({ keepAlive: true, maxSockets: 10 })
});

// 支持的回答模式：
//   layered       - 三层智能级联：Index 路由 → LLM Wiki 研读 → 按需下钻 RAG 核验（默认）
//   layered_full  - 三层全融合：Index + LLM Wiki + RAG 每次全走
//   wiki_only     - 仅 Index + LLM Wiki（不下钻第三层 RAG）
//   llm           - 纯 LLM（不检索知识库）
//   vector        - 纯 BGE 向量检索
//   rag           - BM25 关键词初检
//   rag_rerank    - BM25 + 精排
//   hybrid        - BM25 + 向量 RRF 混合召回
//   hybrid_rerank - 混合召回 + 精排
const LAYERED_MODES = new Set(['layered', 'layered_full', 'wiki_only']);
const VALID_MODES = ['layered', 'layered_full', 'wiki_only', 'llm', 'vector', 'rag', 'rag_rerank', 'hybrid', 'hybrid_rerank'];
const DEFAULT_MODE = 'layered';

// 基于三层检索结果（Wiki 综述 + RAG 原文）生成有据可查的本地结构化答复（无线上 LLM Key 或超时时启用）
function generateLocalResponse(question, retrievalContext = {}) {
  const { wikiPages = [], knowledgeDocs = [] } = retrievalContext;

  if (wikiPages.length > 0) {
    const primary = wikiPages[0];
    const steps = (primary.actions || []).slice(0, 3);
    const warnings = (primary.warnings || []).slice(0, 1);
    const lines = [
      `结论：${primary.summary}`,
      ''
    ];
    if (steps.length) {
      lines.push('日常做法：');
      steps.forEach((step, idx) => lines.push(`${idx + 1}. ${step}`));
    }
    if (warnings.length) {
      lines.push('');
      lines.push(`注意：${warnings[0]}`);
    }
    if (primary.seekDoctor) {
      lines.push('');
      lines.push(`何时就医：${primary.seekDoctor}`);
    }
    return lines.join('\n');
  }

  if (knowledgeDocs.length > 0) {
    const topDoc = knowledgeDocs[0];
    const sentences = String(topDoc.content || '')
      .split(/(?<=[。；])/)
      .map((s) => s.trim())
      .filter(Boolean);
    const conclusion = sentences[0] || topDoc.content;
    const steps = sentences.slice(1, 4);
    const lines = [`结论：${conclusion}`];
    if (steps.length) {
      lines.push('');
      steps.forEach((step, idx) => lines.push(`${idx + 1}. ${step}`));
    }
    lines.push('');
    lines.push('如症状持续或出现明显不适，请及时前往医院就诊。');
    return lines.join('\n');
  }

  const q = question.toLowerCase();
  if (q.includes('高血压') || q.includes('血压')) {
    return '关于高血压的建议：\n\n1. 饮食方面：减少食盐摄入（每日 ≤5 克），多吃新鲜蔬菜水果\n2. 运动方面：每天适度散步 30 分钟，血压过高时暂缓\n3. 用药方面：请严格遵医嘱规律服药，不可自行停药或减量\n\n何时就医：血压反复超过 140/90mmHg 或伴明显头晕胸痛请及时就医。';
  }
  if (q.includes('糖尿病') || q.includes('血糖')) {
    return '关于糖尿病的建议：\n\n1. 饮食控制：选择低升糖指数食物，控制精细碳水化合物\n2. 适度运动：每周中等强度运动约 150 分钟，避免空腹运动\n3. 监测血糖：定期监测空腹和餐后血糖，警惕心慌手抖等低血糖表现\n\n何时就医：血糖波动明显或出现低血糖昏迷征兆请及时就医。';
  }

  return `您好！关于您咨询的“${question}”，建议：\n\n1. 保持规律作息、清淡均衡饮食与力所能及的日常活动\n2. 如涉及具体用药或慢性病调整，请咨询主治医生或药师\n3. 定期监测血压、血糖并做好记录\n\n如出现明显不适或症状加重，请及时前往医院就诊。`;
}

// 高风险问题没有任何合格来源时，不把“检索不到”变成模型自由发挥。
function buildUnverifiedHighRiskAnswer(riskLevel) {
  if (riskLevel === 'emergency') {
    return '您描述的情况可能需要立即处理。请立即拨打 120 或前往最近的医院急诊，不要等待线上回复。若您正在现场，请让身边的人陪同并保持通讯畅通。';
  }
  return '这个问题涉及用药、慢病或持续不适的个体化判断。目前没有检索到可核对的合格来源。请不要自行停药、换药、加量或减量；请咨询医生或药师，如症状加重或出现新的不适，请及时就医。';
}

exports.buildUnverifiedHighRiskAnswer = buildUnverifiedHighRiskAnswer;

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

// 检索知识库（支持三层检索增强与传统 RAG 模式的无缝兼容）
async function safeRetrieve(question, mode, riskLevel) {
  if (mode === 'llm') {
    return {
      knowledgeDocs: [],
      wikiPages: [],
      ragDocs: [],
      retrievalTrace: {
        architecture: 'llm-direct',
        mode: 'llm',
        totalRetrievalMs: 0,
        layer1Index: { status: 'skipped', reason: '纯大模型模式，跳过本地索引与知识库检索', hits: [] },
        layer2Wiki: { status: 'skipped', escalatedToRag: false, cascadeReason: '纯大模型模式', pages: [] },
        layer3Rag: { status: 'skipped', reason: '纯大模型模式', hits: [] }
      }
    };
  }
  try {
    if (LAYERED_MODES.has(mode)) {
      return await layeredRetrievalService.retrieveLayered(question, { mode, riskLevel, topN: 3 });
    }
    const startedAt = performance.now();
    const docs = await ragService.retrieveFromDB(question, mode, { riskLevel });
    const ms = Math.round((performance.now() - startedAt) * 10) / 10;
    return {
      knowledgeDocs: docs,
      wikiPages: [],
      ragDocs: docs,
      retrievalTrace: {
        architecture: 'classic-rag',
        mode,
        totalRetrievalMs: ms,
        layer1Index: { status: 'skipped', reason: `经典模式（${mode}）直接进入单层检索`, hits: [] },
        layer2Wiki: { status: 'skipped', escalatedToRag: true, cascadeReason: `经典模式（${mode}）`, pages: [] },
        layer3Rag: {
          status: docs.length ? 'executed' : 'empty',
          durationMs: ms,
          engine: mode,
          reason: `使用经典 ${mode} 检索引擎`,
          hits: docs.map((d) => ({
            id: String(d._id || ''),
            title: d.title,
            category: d.category,
            source: d.source,
            riskLevel: d.riskLevel,
            score: Math.round((d.rerankScore ?? d.score ?? 0) * 100) / 100
          }))
        }
      }
    };
  } catch (error) {
    console.warn('知识库检索失败，本次按纯 LLM 模式回答:', error.message);
    return { knowledgeDocs: [], wikiPages: [], ragDocs: [], retrievalTrace: null };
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
    const useDemo = demoStore.isDemoFallbackActive();

    if (!question || !question.trim()) {
      return res.status(400).json({ success: false, message: '问题不能为空', error_code: 'MISSING_QUESTION' });
    }

    let conversation;
    if (useDemo) {
      if (conversationId) {
        conversation = demoStore.conversations.find((c) => String(c._id) === String(conversationId) && String(c.userId) === String(userId));
        if (!conversation) {
          return res.status(404).json({ success: false, message: '对话不存在', error_code: 'CONVERSATION_NOT_FOUND' });
        }
      } else {
        conversation = {
          _id: demoStore.nextId('conv'),
          userId,
          title: question.substring(0, 30) + (question.length > 30 ? '...' : ''),
          messages: [],
          createdAt: new Date(),
          updatedAt: new Date()
        };
        demoStore.conversations.unshift(conversation);
      }
    } else if (conversationId) {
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
    const crisisHistory = conversation.messages.slice(0, -1).slice(-30);
    const recentMessages = conversation.messages.slice(-10).map((msg) => ({ role: msg.role, content: msg.content }));

    let stageStartedAt = performance.now();
    const crisisResponse = getCrisisResponse(question, { history: crisisHistory });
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
    const retrievalResult = localOnly
      ? { knowledgeDocs: [], wikiPages: [], ragDocs: [], retrievalTrace: null }
      : await safeRetrieve(question, mode, questionRisk);
    const knowledgeDocs = retrievalResult.knowledgeDocs || [];
    const retrievalTrace = retrievalResult.retrievalTrace || null;
    const systemPrompt = localOnly
      ? null
      : LAYERED_MODES.has(mode)
        ? layeredRetrievalService.buildLayeredPrompt(SYSTEM_PROMPT, retrievalResult)
        : ragService.buildAugmentedPrompt(SYSTEM_PROMPT, knowledgeDocs);
    timing.retrievalMs = performance.now() - stageStartedAt;

    stageStartedAt = performance.now();
    let aiAnswer = crisisResponse ? crisisResponse.answer : casualAnswer;
    const generation = crisisResponse
      ? { provider: 'local_crisis', model: null }
      : casualAnswer ? { provider: 'local_casual', model: null }
        : { provider: 'deepseek', model: deepseekConfig.model };
    const conservativeHighRisk = !localOnly
      && ['high', 'emergency'].includes(questionRisk)
      && knowledgeDocs.length === 0;
    if (conservativeHighRisk) {
      generation.provider = 'local_safety_fallback';
      generation.model = null;
      generation.reason = 'no-qualified-high-risk-source';
      aiAnswer = buildUnverifiedHighRiskAnswer(questionRisk);
    } else if (!localOnly) {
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
        if (deepseekConfig.apiKey) {
          console.warn('DeepSeek API 调用失败，使用三层检索本地有据回复:', apiError.message,
            apiError.response ? `(HTTP ${apiError.response.status})` : '');
        }
        aiAnswer = generateLocalResponse(question, retrievalResult);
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
        verifiedSourceCount: 0, medicalFactStatus: 'not-clinically-verified', readability: { status: 'concise' }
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
      riskLevel: questionRisk, retrievalTrace, timestamp: new Date()
    });
    if (useDemo) {
      conversation.updatedAt = new Date();
    } else {
      await conversation.save();
    }
    timing.persistenceMs = performance.now() - stageStartedAt;
    timing.serverTotalMs = performance.now() - requestStartedAt;
    const roundedTiming = Object.fromEntries(Object.entries(timing).map(([key, value]) => [key, Math.round(value * 10) / 10]));

    // 匿名日志只取分类和耗时字段，不传问题、回答、用户或会话。
    await recordAnonymousQa({
      outcome: 'answered',
      riskLevel: questionRisk,
      responseType: riskAssessment.responseType,
      mode,
      generationProvider: generation.provider,
      sourceCount: sources.length,
      timing: roundedTiming
    });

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
        retrievalTrace,
        timing: roundedTiming,
        timestamp: new Date()
      }
    });
  } catch (error) {
    console.error('AI 问答错误:', error.message);
    await recordAnonymousQa({
      outcome: 'error',
      mode: req.body?.mode,
      timing: { serverTotalMs: performance.now() - requestStartedAt }
    });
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

    if (demoStore.isDemoFallbackActive()) {
      const list = demoStore.conversations
        .filter((c) => String(c.userId) === String(userId))
        .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
      const p = Math.max(1, parseInt(page, 10) || 1);
      const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
      const slice = list.slice((p - 1) * l, p * l).map((conv) => {
        const lastMsg = conv.messages[conv.messages.length - 1];
        return {
          _id: conv._id,
          title: conv.title,
          messageCount: conv.messages.length,
          lastMessage: lastMsg ? `${lastMsg.content.substring(0, 50)}...` : '',
          createdAt: conv.createdAt,
          updatedAt: conv.updatedAt
        };
      });
      return res.status(200).json({
        success: true,
        message: '获取对话列表成功',
        data: { conversations: slice, pagination: { page: p, limit: l, total: list.length } }
      });
    }

    const conversations = await Conversation.find({ userId })
      .sort({ updatedAt: -1 })
      .skip((page - 1) * limit)
      .limit(parseInt(limit))
      .select('title messages createdAt updatedAt')
      .lean();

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

    if (demoStore.isDemoFallbackActive()) {
      const conversation = demoStore.conversations.find((c) => String(c._id) === String(id) && String(c.userId) === String(userId));
      if (!conversation) {
        return res.status(404).json({ success: false, message: '对话不存在', error_code: 'CONVERSATION_NOT_FOUND' });
      }
      return res.status(200).json({ success: true, message: '获取对话详情成功', data: conversation });
    }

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

    if (demoStore.isDemoFallbackActive()) {
      const idx = demoStore.conversations.findIndex((c) => String(c._id) === String(id) && String(c.userId) === String(userId));
      if (idx < 0) {
        return res.status(404).json({ success: false, message: '对话不存在', error_code: 'CONVERSATION_NOT_FOUND' });
      }
      demoStore.conversations.splice(idx, 1);
      return res.status(200).json({ success: true, message: '删除对话成功' });
    }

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
