// DeepSeek API配置

// 兼容两种 DEEPSEEK_API_URL 配置方式：
// 1. 基础地址（如 https://api.deepseek.com/v1）→ 自动拼接 /chat/completions
// 2. 完整端点（如 https://api.deepseek.com/chat/completions）→ 直接使用
// 所有控制器统一使用 chatCompletionsUrl，避免各自拼接导致路径重复
const buildChatCompletionsUrl = (apiUrl) => {
  const base = (apiUrl || 'https://api.deepseek.com/v1').replace(/\/+$/, '');
  return base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
};

const temperature = Number.parseFloat(process.env.DEEPSEEK_TEMPERATURE);
const maxTokens = Number.parseInt(process.env.DEEPSEEK_MAX_TOKENS, 10);
const timeout = Number.parseInt(process.env.DEEPSEEK_TIMEOUT_MS, 10);

const deepseekConfig = {
  apiKey: process.env.DEEPSEEK_API_KEY || '',
  apiUrl: process.env.DEEPSEEK_API_URL || 'https://api.deepseek.com/v1',
  model: process.env.DEEPSEEK_MODEL || 'deepseek-chat',
  // 健康问答优先稳定性，减少同一问题多次回答时的表述漂移。
  temperature: Number.isFinite(temperature) ? Math.min(Math.max(temperature, 0), 2) : 0.3,
  maxTokens: Number.isInteger(maxTokens) && maxTokens > 0 ? maxTokens : 700,
  timeout: Number.isInteger(timeout) && timeout >= 1000 ? timeout : 45000
};

deepseekConfig.chatCompletionsUrl = buildChatCompletionsUrl(deepseekConfig.apiUrl);

module.exports = deepseekConfig;
