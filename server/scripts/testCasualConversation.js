const assert = require('assert');
const { getCasualAnswer } = require('../services/casualConversationService');

const casualInputs = ['你好', '您好！', ' hello ', '早上好。', '在吗', '谢谢您', '你能做什么？'];
casualInputs.forEach((input) => {
  assert.strictEqual(typeof getCasualAnswer(input), 'string', `应识别日常对话：${input}`);
});

const healthInputs = [
  '你好，我胸痛怎么办？',
  '谢谢，但我现在呼吸困难',
  '你好，高血压患者饮食要注意什么？',
  '阿司匹林能停药吗',
  '如何预防骨质疏松？',
  '你会怎么看我的检查报告'
];
healthInputs.forEach((input) => {
  assert.strictEqual(getCasualAnswer(input), null, `不得绕过健康问答流程：${input}`);
});

console.log(`日常对话分流测试通过：${casualInputs.length} 条寒暄，${healthInputs.length} 条健康/复合问题。`);
