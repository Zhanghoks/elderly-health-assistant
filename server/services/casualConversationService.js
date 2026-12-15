// 日常对话快捷分流：仅完整匹配有限的寒暄、致谢等表达。
// 不做包含匹配，确保“你好，我胸痛”等复合句仍进入医疗风险识别与知识检索流程。
const CASUAL_REPLIES = [
  {
    expressions: ['你好', '您好', '你好呀', '你好啊', '您好呀', '哈喽', '嗨', 'hi', 'hello', 'hey', '早上好', '上午好', '中午好', '下午好', '晚上好'],
    answer: '您好！我是康伴健康助手。您可以向我咨询用药、饮食、运动、血压和血糖等健康问题。请问有什么可以帮您？'
  },
  {
    expressions: ['在吗', '在么', '有人吗'],
    answer: '我在。您可以直接输入想了解的用药、饮食、运动或其他健康问题。'
  },
  {
    expressions: ['谢谢', '谢谢你', '谢谢您', '感谢', '非常感谢', '辛苦了', '辛苦啦'],
    answer: '不客气！如果还有用药、饮食或运动方面的疑问，随时可以问我。'
  },
  {
    expressions: ['再见', '拜拜', '晚安'],
    answer: '好的，祝您身体健康，生活愉快！'
  },
  {
    expressions: ['你是谁', '你是什么', '你能做什么', '你可以做什么', '你会什么', '怎么使用', '怎么用'],
    answer: '我是康伴健康助手，主要提供老年人用药安全、营养饮食、适度运动和慢性病科普信息。我的回答不能替代医生诊断；如果有具体症状或用药调整需求，请咨询医生或药师。'
  }
];

function normalizeCasualInput(text) {
  return String(text || '')
    .trim()
    .toLowerCase()
    .replace(/[\s\u3000]+/g, '')
    .replace(/[。！？!?，,、~～….．]+$/g, '');
}

function getCasualAnswer(question) {
  const normalized = normalizeCasualInput(question);
  if (!normalized || normalized.length > 12) return null;
  const matched = CASUAL_REPLIES.find(({ expressions }) => expressions.includes(normalized));
  return matched ? matched.answer : null;
}

module.exports = {
  getCasualAnswer,
  normalizeCasualInput
};
