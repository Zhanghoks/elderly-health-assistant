// 语音识别官方平台配置。密钥只从服务端环境变量读取，不进入前端。
const ALLOWED_ENGINES = new Set([
  '16k_zh',
  '16k_zh_medical',
  '16k_zh_dialect',
  '16k_yue',
  '16k_zh-PY'
]);

// 腾讯云一句话识别支持 16k_zh_dialect（多方言）和 16k_zh_medical（中文医疗）；
// 默认选择多方言引擎，可通过 TENCENT_ASR_ENGINE 切换。
const DEFAULT_ENGINE = '16k_zh_dialect';
const MAX_AUDIO_SECONDS = 60;
const MAX_AUDIO_BYTES = 2_200_000;

// 不超过 128 个热词，每个不超过 30 字。没有真实热词时不影响普通识别。
const DEFAULT_HOTWORD_TERMS = [
  '高血压', '降压药', '糖尿病', '降糖药', '低血糖', '阿司匹林', '二甲双胍',
  '硝苯地平', '氨氯地平', '厄贝沙坦', '缬沙坦', '美托洛尔', '阿托伐他汀',
  '瑞舒伐他汀', '华法林', '利伐沙班', '胰岛素', '硝酸甘油', '速效救心丸',
  '心梗', '心肌梗死', '脑卒中', '中风', '房颤', '心力衰竭', '慢阻肺',
  '肾功能不全', '痛风', '高尿酸', '骨质疏松', '糖化血红蛋白', '心绞痛',
  '缓释片', '肠溶片', '漏服', '补服', '相互作用', '不良反应', '血常规',
  '肝功能', '肾功能', '尿常规', '心电图', '血压计', '血糖仪'
];

function getTencentConfig() {
  const configuredEngine = String(process.env.TENCENT_ASR_ENGINE || '').trim();
  return {
    provider: 'tencent-cloud',
    secretId: String(process.env.TENCENTCLOUD_SECRET_ID || '').trim(),
    secretKey: String(process.env.TENCENTCLOUD_SECRET_KEY || '').trim(),
    endpoint: String(process.env.TENCENT_ASR_ENDPOINT || 'https://asr.tencentcloudapi.com').trim(),
    engine: ALLOWED_ENGINES.has(configuredEngine) ? configuredEngine : DEFAULT_ENGINE
  };
}

function getTencentConfigured() {
  const config = getTencentConfig();
  return Boolean(config.secretId && config.secretKey);
}

function getHotwordList() {
  const configured = String(process.env.TENCENT_ASR_HOTWORDS || '').trim();
  if (configured) {
    const items = configured.split(',').map((item) => item.trim()).filter(Boolean);
    const valid = items.filter((item) => /^[^,|]{1,30}\|(?:[1-9]|1[01]|100)$/.test(item)).slice(0, 128);
    if (valid.length) return valid.join(',');
  }
  return DEFAULT_HOTWORD_TERMS.map((term) => `${term}|5`).join(',');
}

function getSpeechCapabilities() {
  const config = getTencentConfig();
  return {
    available: getTencentConfigured(),
    provider: config.provider,
    engine: config.engine,
    maxAudioSeconds: MAX_AUDIO_SECONDS,
    maxAudioBytes: MAX_AUDIO_BYTES,
    fallback: 'browser-speech-recognition'
  };
}

module.exports = {
  ALLOWED_ENGINES,
  DEFAULT_ENGINE,
  MAX_AUDIO_SECONDS,
  MAX_AUDIO_BYTES,
  DEFAULT_HOTWORD_TERMS,
  getTencentConfig,
  getTencentConfigured,
  getHotwordList,
  getSpeechCapabilities
};
