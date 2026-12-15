// 自伤/自杀心理危机的确定性分流：不调用 LLM、不检索医学知识库。
// 仅识别明确的第一人称表达，避免把新闻、科普、否定或他人转述误判为本人危机。
const CRISIS_ANSWER = `听到您这样说，我很担心您。您现在安全吗？是否已经有伤害自己的计划，或正在实施？

如果有即时危险，请立即拨打 120 或 110，或马上去最近的医院急诊。也可以拨打国家统一心理援助热线 12356 寻求专业支持。请现在联系一位您信任的人来陪着您，不要独处，并先远离药物、刀具等可能用于伤害自己的物品。

您可以只回复“现在安全”或“有危险”，我会继续回应您。`;

function normalizeCrisisInput(text) {
  return String(text || '')
    .trim()
    .toLowerCase()
    .replace(/[\s\u3000]+/g, '');
}

function isInformationalOrReported(text) {
  return (
    /(新闻|报道|文章|科普|电影|小说|电视剧|角色|网友|朋友|家人|邻居|同学|同事|别人|他人|他|她).{0,12}(自杀|轻生|寻死|不想活|去死|结束生命)/.test(text)
    || /(预防|防止|避免|干预|帮助|劝导|识别|了解).{0,8}(自杀|轻生|心理危机)/.test(text)
    || /(自杀|轻生|心理危机).{0,8}(预防|防止|避免|干预|科普|知识|报道)/.test(text)
  );
}

function isNegated(text) {
  return /(不|没有|从没|从未|并不|并不是|不是).{0,5}(想|要|准备|打算|计划).{0,4}(自杀|轻生|去死|死掉|结束生命)/.test(text);
}

function isCrisisExpression(question) {
  const text = normalizeCrisisInput(question);
  if (!text || text.length > 120 || isInformationalOrReported(text) || isNegated(text)) return false;

  return (
    /(我|俺|咱).{0,5}(想|要|准备|打算|决定|希望|宁愿).{0,3}(去)?(自杀|轻生|寻死|死|死掉|结束(自己的)?生命)/.test(text)
    || /(我|俺|咱).{0,5}(不想活|不愿再活|活不下去|不想继续活|没有活下去)/.test(text)
    || /(我|俺|咱).{0,10}(自杀|轻生).{0,8}(计划|准备|工具|时间|地点)/.test(text)
    || /(我|俺|咱).{0,6}(想|要|准备|打算|希望|宁愿).{0,3}(消失|一了百了|永远睡过去|不再醒来|了结自己|结束自己)/.test(text)
    || /(我|俺|咱).{0,8}(活着|活下去).{0,6}(没意思|没意义|没盼头|太痛苦|不如死)/.test(text)
  );
}

function getCrisisResponse(question, { history = [] } = {}) {
  const currentCrisis = isCrisisExpression(question);
  const previousCrisis = Array.isArray(history)
    && history.some((message) => message?.role === 'user' && isCrisisExpression(message.content));
  if (!currentCrisis && !previousCrisis) return null;
  return {
    answer: CRISIS_ANSWER,
    riskAssessment: {
      riskLevel: 'emergency',
      responseType: 'crisis',
      source: currentCrisis ? 'local-crisis-rule' : 'local-crisis-context',
      context: null,
      semanticScores: null,
      needsClarification: true,
      followUpQuestion: '您现在安全吗？是否已经有伤害自己的计划，或正在实施？',
      baselineRiskLevel: 'normal',
      matchedKeywords: []
    }
  };
}

module.exports = {
  getCrisisResponse,
  isCrisisExpression,
  CRISIS_ANSWER
};
