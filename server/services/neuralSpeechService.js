// 在线中文神经网络语音：短文本合成、内存缓存和超时控制。
// 不持久化用户健康回答；服务不可用时由前端自动回退到系统语音。
const crypto = require('crypto');
const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');
const { readAzureConfig, openAzureAudioStream } = require('./azureSpeechProvider');

const MAX_TEXT_LENGTH = 2000;
const CACHE_TTL_MS = 30 * 60 * 1000;
const MAX_CACHE_ITEMS = 30;
const DEFAULT_VOICE = 'zh-CN-XiaoxiaoNeural';
const configuredVoice = process.env.NEURAL_TTS_VOICE || DEFAULT_VOICE;
const voice = /^zh-CN-[A-Za-z0-9]+Neural$/.test(configuredVoice) ? configuredVoice : DEFAULT_VOICE;
const configuredRate = Number(process.env.NEURAL_TTS_RATE);
const rate = Number.isFinite(configuredRate) ? Math.min(Math.max(configuredRate, 0.5), 2) : 0.88;
const cache = new Map();
const pending = new Map();

function escapeSpeechXml(text) {
  return String(text).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&apos;'
  })[character]);
}

function pruneCache() {
  const now = Date.now();
  for (const [key, item] of cache) {
    if (now - item.createdAt > CACHE_TTL_MS) cache.delete(key);
  }
  while (cache.size > MAX_CACHE_ITEMS) {
    cache.delete(cache.keys().next().value);
  }
}

async function openAudioStream(text) {
  const azure = readAzureConfig();
  if (azure.provider === 'azure') {
    return openAzureAudioStream(text, { voice, rate, escapeSpeechXml });
  }
  const tts = new MsEdgeTTS({ connectionTimeoutMs: 10000, synthesisTimeoutMs: 30000 });
  try {
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = await tts.toStream(escapeSpeechXml(text), { rate });
    return {
      audioStream,
      close: () => tts.close()
    };
  } catch (error) {
    await tts.close();
    throw error;
  }
}

async function createAudio(text) {
  const opened = await openAudioStream(text);
  try {
    const chunks = [];
    for await (const chunk of opened.audioStream) chunks.push(Buffer.from(chunk));
    const audio = Buffer.concat(chunks);
    if (audio.length < 1000) throw new Error('语音服务返回了空音频');
    return audio;
  } finally {
    await opened.close();
  }
}

function normalizeSpeechText(rawText) {
  const text = String(rawText || '').trim();
  if (!text) {
    const error = new Error('播报内容不能为空');
    error.status = 400;
    throw error;
  }
  if (text.length > MAX_TEXT_LENGTH) {
    const error = new Error(`单次播报不能超过 ${MAX_TEXT_LENGTH} 个字符`);
    error.status = 400;
    throw error;
  }
  return text;
}

function cacheKey(text) {
  return crypto.createHash('sha256').update(`${voice}|${rate}|${text}`).digest('hex');
}

function readCache(key) {
  pruneCache();
  const cached = cache.get(key);
  if (!cached) return null;
  cache.delete(key);
  cache.set(key, cached);
  return cached.audio;
}

function writeCache(key, audio) {
  cache.set(key, { audio, createdAt: Date.now() });
  pruneCache();
}

async function synthesizeSpeech(rawText) {
  const text = normalizeSpeechText(rawText);
  const key = cacheKey(text);
  const cached = readCache(key);
  if (cached) return { audio: cached, cached: true, voice };

  if (!pending.has(key)) {
    const request = createAudio(text).then((audio) => {
      writeCache(key, audio);
      return audio;
    }).finally(() => pending.delete(key));
    pending.set(key, request);
  }
  const audio = await pending.get(key);
  return { audio, cached: false, voice };
}

// 流式合成：缓存命中或已有相同请求时，直接给出完整音频。
// 否则把合成过程中的音频块交给调用方，收齐后再写入缓存。
async function synthesizeSpeechStream(rawText) {
  const text = normalizeSpeechText(rawText);
  const key = cacheKey(text);
  const cached = readCache(key);
  if (cached) return { cached: true, voice, audio: cached };

  if (pending.has(key)) {
    const audio = await pending.get(key);
    return { cached: true, voice, audio };
  }

  const opened = await openAudioStream(text);
  let settle;
  const ready = new Promise((resolve, reject) => {
    settle = { resolve, reject };
  });
  ready.catch(() => {});
  pending.set(key, ready);
  return {
    cached: false,
    voice,
    audioStream: opened.audioStream,
    close: opened.close,
    finish(audio) {
      if (audio.length >= 1000) writeCache(key, audio);
      settle.resolve(audio);
      pending.delete(key);
    },
    fail(error) {
      settle.reject(error);
      pending.delete(key);
    }
  };
}

module.exports = {
  synthesizeSpeech,
  synthesizeSpeechStream,
  escapeSpeechXml,
  MAX_TEXT_LENGTH
};
