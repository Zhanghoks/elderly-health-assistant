// 三层知识百科（Layer 1 Index + Layer 2 LLM Wiki + Layer 3 联调测试）公开浏览与管理路由
const express = require('express');
const router = express.Router();
const { auth } = require('../middleware/auth');
const llmWikiService = require('../services/llmWikiService');
const layeredRetrievalService = require('../services/layeredRetrievalService');
const ragService = require('../services/ragService');
const { assessRiskWithSemantics } = require('../services/semanticRiskService');

// 获取 Layer 1 Index 目录与 Wiki 健康检查摘要（游客与登录用户均可访问）
router.get('/index', async (req, res) => {
  try {
    const index = await llmWikiService.ensureWikiReady();
    const lint = llmWikiService.lintWiki();
    res.json({
      success: true,
      data: {
        ...index,
        lint
      }
    });
  } catch (error) {
    console.error('获取百科索引失败:', error.message);
    res.status(500).json({ success: false, message: '获取健康百科索引失败' });
  }
});

// 获取指定专题的 Layer 2 LLM Wiki 详情
router.get('/pages/:slug', async (req, res) => {
  try {
    await llmWikiService.ensureWikiReady();
    const page = llmWikiService.getWikiPage(req.params.slug);
    if (!page) {
      return res.status(404).json({ success: false, message: '未找到该百科词条' });
    }
    res.json({ success: true, data: page });
  } catch (error) {
    console.error('读取百科词条失败:', error.message);
    res.status(500).json({ success: false, message: '读取健康百科词条失败' });
  }
});

// 获取 Wiki 编译与维护日志
router.get('/log', async (req, res) => {
  try {
    await llmWikiService.ensureWikiReady();
    const log = llmWikiService.getWikiLog();
    res.json({ success: true, data: { log } });
  } catch (error) {
    console.error('读取 Wiki 日志失败:', error.message);
    res.status(500).json({ success: false, message: '读取维护日志失败' });
  }
});

// 在线试跑三层检索（Index → LLM Wiki → RAG）与单层 RAG 对比
router.get('/search', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    const VALID_SEARCH_MODES = ['layered', 'layered_full', 'wiki_only', 'rag', 'rag_rerank'];
    const mode = VALID_SEARCH_MODES.includes(req.query.mode)
      ? req.query.mode
      : 'layered';
    if (!q) {
      return res.status(400).json({ success: false, message: '请提供检索问题 q' });
    }

    const riskAssessment = await assessRiskWithSemantics(q);
    if (mode === 'rag' || mode === 'rag_rerank') {
      const t0 = performance.now();
      const docs = await ragService.retrieveFromDB(q, mode, {
        topK: 20,
        topN: 3,
        riskLevel: riskAssessment.riskLevel
      });
      const totalRetrievalMs = Math.round((performance.now() - t0) * 100) / 100;
      return res.json({
        success: true,
        data: {
          query: q,
          mode,
          riskLevel: riskAssessment.riskLevel,
          retrievalTrace: {
            architecture: 'single-layer-rag',
            mode,
            totalRetrievalMs
          },
          wikiPages: [],
          sources: docs.map((d) => ({
            id: String(d._id || ''),
            title: d.title,
            category: d.category,
            source: d.source,
            riskLevel: d.riskLevel,
            retrievalLayer: 'rag'
          }))
        }
      });
    }

    const result = await layeredRetrievalService.retrieveLayered(q, {
      mode,
      riskLevel: riskAssessment.riskLevel,
      topN: 3
    });

    res.json({
      success: true,
      data: {
        query: q,
        mode,
        riskLevel: riskAssessment.riskLevel,
        retrievalTrace: result.retrievalTrace,
        wikiPages: result.wikiPages.map((p) => ({
          slug: p.slug,
          title: p.title,
          category: p.category,
          summary: p.summary,
          actions: p.actions,
          seekDoctor: p.seekDoctor
        })),
        sources: result.knowledgeDocs.map((d) => ({
          id: String(d._id || ''),
          title: d.title,
          category: d.category,
          source: d.source,
          riskLevel: d.riskLevel,
          retrievalLayer: d.retrievalLayer
        }))
      }
    });
  } catch (error) {
    console.error('三层检索试跑失败:', error.message);
    res.status(500).json({ success: false, message: '三层检索执行失败' });
  }
});

// 触发重新编译 Wiki 与 Index（需登录）
router.post('/rebuild', auth, async (req, res) => {
  try {
    const useLLM = Boolean(req.body?.useLLM);
    const { index, lint } = await llmWikiService.compileWiki({
      useLLM,
      reason: req.body?.reason || '前端触发重建三层百科索引'
    });
    res.json({
      success: true,
      message: '三层百科与索引编译完成',
      data: { index, lint }
    });
  } catch (error) {
    console.error('重建 Wiki 失败:', error.message);
    res.status(500).json({ success: false, message: '重建知识百科失败' });
  }
});

module.exports = router;
