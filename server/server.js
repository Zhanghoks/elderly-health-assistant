const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const mongoose = require('mongoose');
const fs = require('fs');
const path = require('path');
require('dotenv').config();
const { mongoConfig } = require('./config/db');
const ragService = require('./services/ragService');
const llmWikiService = require('./services/llmWikiService');
const deepseekConfig = require('./config/deepseek');
const { assessRiskWithSemantics } = require('./services/semanticRiskService');
const { requestContext } = require('./middleware/observability');

const app = express();
const PORT = process.env.PORT || 5000;
const HOST = String(process.env.HOST || '127.0.0.1').trim();
app.use(requestContext);

// 连接 MongoDB（未安装或未启动时自动回退本地演示模式与三层检索）
mongoose.connect(mongoConfig.uri, mongoConfig.options)
  .then(() => {
    console.log('✅ MongoDB 数据库连接成功');
  })
  .catch((err) => {
    console.warn('⚠️ MongoDB 未连接，已自动切换至本地演示模式（内置演示账号 + 三层检索仍完整可用）:', err.message);
  })
  .finally(() => {
    // 后台预热三层 Index/Wiki 与 RAG 索引，不阻塞端口监听
    Promise.allSettled([
      llmWikiService.ensureWikiReady(),
      ragService.retrieveFromDB('老年人日常健康知识', 'rag'),
      assessRiskWithSemantics('老年人日常健康知识')
    ]).then((results) => {
      const failed = results.find((result) => result.status === 'rejected');
      if (failed) {
        console.warn('问答服务预热未完成，首次提问时将按需重试:', failed.reason?.message || '未知原因');
      } else {
        console.log('✅ 三层知识索引（Index → LLM Wiki → RAG）与语义安全规则已预热');
      }
    });
  });

// 安全响应头（关闭 CSP：当前前端使用内联启动脚本，后续可按实际资源再收紧）
app.use(helmet({ contentSecurityPolicy: false }));

// 跨域配置：
// - 配置 CORS_ORIGIN（逗号分隔）→ 使用白名单
// - 生产环境默认同源部署（Express 托管前端静态文件），不放开跨域
// - 开发环境默认放行本地前端 dev server
const corsOptions = process.env.CORS_ORIGIN
  ? { origin: process.env.CORS_ORIGIN.split(',').map((o) => o.trim()) }
  : process.env.NODE_ENV === 'production'
    ? { origin: false }
    : { origin: ['http://localhost:3000', 'http://127.0.0.1:3000'] };
app.use(cors(corsOptions));

app.use(express.json());

// API Routes
const authRoutes = require('./routes/authRoutes');
const medicationRoutes = require('./routes/medicationRoutes');
const dietRoutes = require('./routes/dietRoutes');
const exerciseRoutes = require('./routes/exerciseRoutes');
const aiRoutes = require('./routes/aiRoutes');
const knowledgeRoutes = require('./routes/knowledgeRoutes');
const speechRoutes = require('./routes/speechRoutes');
const wikiRoutes = require('./routes/wikiRoutes');
const errorReportRoutes = require('./routes/errorReportRoutes');

app.get('/api/health', async (req, res) => {
  const dbConnected = mongoose.connection.readyState === 1;
  const wikiIndex = llmWikiService.loadWikiIndex() || await llmWikiService.ensureWikiReady().catch(() => null);
  res.json({
    success: true,
    data: {
      status: 'ok',
      dbConnected,
      mode: dbConnected ? 'mongodb' : 'local-demo',
      wikiPagesCount: wikiIndex?.totalPages || 0,
      wikiSourcesCount: wikiIndex?.totalSourceDocs || 0,
      deepseekConfigured: Boolean(deepseekConfig.apiKey)
    }
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/medication', medicationRoutes);
app.use('/api/diet', dietRoutes);
app.use('/api/exercise', exerciseRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/knowledge', knowledgeRoutes);
app.use('/api/speech', speechRoutes);
app.use('/api/wiki', wikiRoutes);
app.use('/api/client-errors', errorReportRoutes);

// API 404 - 未匹配的 /api 请求返回 JSON 404，避免被 SPA 回退当作页面处理
app.use('/api', (req, res) => {
  res.status(404).json({
    success: false,
    message: '接口不存在',
    error_code: 'API_NOT_FOUND'
  });
});

// 生产环境构建图由 Vite 输出到 client/dist；未构建时只提供 API。
const clientDist = path.join(__dirname, '../client/dist');
if (fs.existsSync(path.join(clientDist, 'index.html'))) {
  app.use(express.static(clientDist));
  // SPA 路由回退 - 所有非 API 请求返回 index.html
  app.get('*', (req, res) => {
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

// Error handling middleware（必须最后注册）
app.use((err, req, res, next) => {
  if (err.type === 'entity.too.large') {
    return res.status(413).json({
      success: false,
      message: '请求内容过大',
      error_code: 'PAYLOAD_TOO_LARGE',
      request_id: req.requestId
    });
  }
  console.error(err.stack);
  res.status(500).json({ success: false, message: '服务器内部错误', request_id: req.requestId });
});

app.listen(PORT, HOST, () => {
  console.log(`✅ 服务器运行在 ${HOST}:${PORT}`);
  const displayHost = ['0.0.0.0', '::'].includes(HOST) ? 'localhost' : HOST;
  console.log(`📱 请访问 http://${displayHost}:${PORT}`);
});

module.exports = app;
