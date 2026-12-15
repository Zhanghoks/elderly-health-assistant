const express = require('express');
const router = express.Router();
const aiController = require('../controllers/aiController');
const { auth } = require('../middleware/auth');

// 所有 AI 接口都需要认证
router.use(auth);

router.post('/ask', aiController.askQuestion);                          // 提问
router.get('/conversations', aiController.getConversations);            // 获取对话列表
router.get('/conversations/:id', aiController.getConversation);         // 获取单个对话
router.delete('/conversations/:id', aiController.deleteConversation);   // 删除对话

module.exports = router;
