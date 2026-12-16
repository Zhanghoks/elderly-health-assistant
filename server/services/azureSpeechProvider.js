// Azure Speech 官方文本转语音的可替换适配器。
// 默认不启用。只有 SPEECH_TTS_PROVIDER=azure，并且配置了密钥和区域时，才替换当前的 msedge-tts。
// 密钥只从环境变量读取，不写入日志。
const { Readable } = require('stream');

const OUTPUT_FORMAT = 'audio-24khz-48kbitrate-mono-mp3';

function readAzureConfig(env = process.env) {
  const provider = String(env.SPEECH_TTS_PROVIDER || 'edge').trim().toLowerCase();
  const key = String(env.AZURE_SPEECH_KEY || '').trim();
  const region = String(env.AZURE_SPEECH_REGION || '').trim();
  const endpoint = String(env.AZURE_SPEECH_ENDPOINT || '').trim();
  return { provider, key, region, endpoint };
}

function resolveAzureEndpoint(config) {
  if (config.endpoint) return config.endpoint.replace(/\/$/, '');
  if (!config.region) return '';
  return `https://${config.region}.tts.speech.microsoft.com/cognitiveservices/v1`;
}

function buildAzureSsml(text, voice, rate, escapeSpeechXml) {
  const safeText = escapeSpeechXml(text);
  const safeVoice = escapeSpeechXml(voice);
  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="zh-CN"><voice name="${safeVoice}"><prosody rate="${rate}">${safeText}</prosody></voice></speak>`;
}

function assertAzureReady(config) {
  if (config.provider !== 'azure') return;
  if (!config.key || (!config.region && !config.endpoint)) {
    const error = new Error('已选择 Azure Speech，但未配置 AZURE_SPEECH_KEY，以及 AZURE_SPEECH_REGION 或 AZURE_SPEECH_ENDPOINT');
    error.status = 503;
    throw error;
  }
}

async function openAzureAudioStream(text, { voice, rate, escapeSpeechXml, fetchImpl = fetch, env = process.env } = {}) {
  const config = readAzureConfig(env);
  assertAzureReady(config);
  const endpoint = resolveAzureEndpoint(config);
  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      'Ocp-Apim-Subscription-Key': config.key,
      'Content-Type': 'application/ssml+xml',
      'X-Microsoft-OutputFormat': OUTPUT_FORMAT,
      'User-Agent': 'kangban-speech'
    },
    body: buildAzureSsml(text, voice, rate, escapeSpeechXml)
  });
  if (!response.ok || !response.body) {
    const error = new Error(`Azure Speech 合成失败（HTTP ${response.status}）`);
    error.status = 502;
    throw error;
  }
  return {
    audioStream: Readable.fromWeb(response.body),
    close: async () => {}
  };
}

module.exports = {
  OUTPUT_FORMAT,
  readAzureConfig,
  resolveAzureEndpoint,
  buildAzureSsml,
  assertAzureReady,
  openAzureAudioStream
};
