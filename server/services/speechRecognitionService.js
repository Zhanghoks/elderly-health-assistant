// 官方语音识别适配：当前提供腾讯云一句话识别（TC3-HMAC-SHA256）。
// 约束：只接收服务端收到的短音频缓冲；不落盘、不记录转写正文。
const crypto = require('crypto');
const axios = require('axios');
const {
  getTencentConfig,
  getTencentConfigured,
  getHotwordList,
  MAX_AUDIO_SECONDS,
  MAX_AUDIO_BYTES,
  DEFAULT_ENGINE
} = require('../config/speech');

const TENCENT_HOST = 'asr.tencentcloudapi.com';
const TENCENT_ACTION = 'SentenceRecognition';
const TENCENT_VERSION = '2019-06-14';
const MIN_AUDIO_BYTES = 512;
const MIN_AUDIO_SECONDS = 0.2;

class SpeechRecognitionError extends Error {
  constructor(message, statusCode = 502, code = 'ASR_FAILED') {
    super(message);
    this.name = 'SpeechRecognitionError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

function hmac(key, content) {
  return crypto.createHmac('sha256', key).update(content, 'utf8').digest();
}

function sha256Hex(content) {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

function getHostFromEndpoint(endpoint) {
  try {
    return new URL(endpoint).host;
  } catch (error) {
    return TENCENT_HOST;
  }
}

// 公开纯函数，便于不依赖网络验证签名与参数组装逻辑。
function buildTencentHeaders({ payload, secretId, secretKey, timestamp = Math.floor(Date.now() / 1000), host = TENCENT_HOST }) {
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10);
  const contentType = 'application/json; charset=utf-8';
  const canonicalHeaders = `content-type:${contentType}\nhost:${host}\n`;
  const signedHeaders = 'content-type;host';
  const canonicalRequest = [
    'POST',
    '/',
    '',
    canonicalHeaders,
    signedHeaders,
    sha256Hex(payload)
  ].join('\n');
  const credentialScope = `${date}/asr/tc3_request`;
  const stringToSign = [
    'TC3-HMAC-SHA256',
    timestamp,
    credentialScope,
    sha256Hex(canonicalRequest)
  ].join('\n');
  const secretDate = hmac(`TC3${secretKey}`, date);
  const secretService = hmac(secretDate, 'asr');
  const secretSigning = hmac(secretService, 'tc3_request');
  const signature = crypto.createHmac('sha256', secretSigning).update(stringToSign, 'utf8').digest('hex');
  const authorization = `TC3-HMAC-SHA256 Credential=${secretId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  return {
    Authorization: authorization,
    'Content-Type': contentType,
    'X-TC-Action': TENCENT_ACTION,
    'X-TC-Timestamp': String(timestamp),
    'X-TC-Version': TENCENT_VERSION
  };
}

// 解析标准 RIFF/WAVE，确定 PCM 格式、时长和 data 区间；不依赖第三方库。
function parsePcmWav(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 44) {
    throw new SpeechRecognitionError('音频文件过短或格式不正确', 400, 'INVALID_AUDIO');
  }
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
    throw new SpeechRecognitionError('只支持 WAV 音频', 415, 'INVALID_AUDIO_FORMAT');
  }
  let offset = 12;
  let format = null;
  let dataBytes = 0;
  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString('ascii', offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const contentStart = offset + 8;
    if (contentStart + chunkSize > buffer.length + 1) {
      throw new SpeechRecognitionError('WAV 数据块不完整', 400, 'INVALID_AUDIO');
    }
    if (chunkId === 'fmt ') {
      if (chunkSize < 16) throw new SpeechRecognitionError('WAV 格式块不完整', 400, 'INVALID_AUDIO');
      format = {
        audioFormat: buffer.readUInt16LE(contentStart),
        channels: buffer.readUInt16LE(contentStart + 2),
        sampleRate: buffer.readUInt32LE(contentStart + 4),
        bitsPerSample: buffer.readUInt16LE(contentStart + 14)
      };
    } else if (chunkId === 'data') {
      dataBytes = Math.min(chunkSize, buffer.length - contentStart);
    }
    offset = contentStart + chunkSize + (chunkSize % 2);
  }
  if (!format || !dataBytes) throw new SpeechRecognitionError('WAV 缺少格式或音频数据', 400, 'INVALID_AUDIO');
  if (format.audioFormat !== 1 || format.bitsPerSample !== 16) {
    throw new SpeechRecognitionError('只支持 16 位 PCM WAV 音频', 415, 'UNSUPPORTED_AUDIO_FORMAT');
  }
  if (![1, 2].includes(format.channels)) {
    throw new SpeechRecognitionError('WAV 声道数不支持', 415, 'UNSUPPORTED_AUDIO_FORMAT');
  }
  if (format.sampleRate < 8000 || format.sampleRate > 48000) {
    throw new SpeechRecognitionError('WAV 采样率不支持', 415, 'UNSUPPORTED_AUDIO_FORMAT');
  }
  const bytesPerSecond = format.sampleRate * format.channels * (format.bitsPerSample / 8);
  const durationSeconds = dataBytes / bytesPerSecond;
  if (durationSeconds < MIN_AUDIO_SECONDS) {
    throw new SpeechRecognitionError('说话时间太短，请完整说一句后重试', 400, 'AUDIO_TOO_SHORT');
  }
  if (durationSeconds > MAX_AUDIO_SECONDS) {
    throw new SpeechRecognitionError(`语音不能超过 ${MAX_AUDIO_SECONDS} 秒`, 400, 'AUDIO_TOO_LONG');
  }
  return { ...format, durationSeconds, bytes: buffer.length };
}

function buildTencentPayload(buffer, { engine = DEFAULT_ENGINE, hotwordList = getHotwordList() } = {}) {
  const payload = {
    EngSerViceType: engine,
    SourceType: 1,
    VoiceFormat: 'wav',
    Data: buffer.toString('base64'),
    DataLen: buffer.length
  };
  if (hotwordList) payload.HotwordList = hotwordList;
  return payload;
}

async function transcribeWithTencent(buffer, { engine } = {}) {
  if (!getTencentConfigured()) {
    throw new SpeechRecognitionError('官方语音识别未配置，请使用浏览器语音或文字输入', 503, 'ASR_NOT_CONFIGURED');
  }
  const config = getTencentConfig();
  const selectedEngine = engine || config.engine;
  const payloadObject = buildTencentPayload(buffer, { engine: selectedEngine });
  const payload = JSON.stringify(payloadObject);
  const endpoint = config.endpoint;
  const host = getHostFromEndpoint(endpoint);
  const headers = buildTencentHeaders({
    payload,
    secretId: config.secretId,
    secretKey: config.secretKey,
    host
  });

  let response;
  try {
    response = await axios.post(endpoint, payload, {
      headers,
      timeout: 30000,
      maxContentLength: 1024 * 1024,
      maxBodyLength: 4 * 1024 * 1024,
      validateStatus: (status) => status >= 200 && status < 500
    });
  } catch (error) {
    if (error.code === 'ECONNABORTED') {
      throw new SpeechRecognitionError('语音识别响应超时，请稍后重试', 504, 'ASR_TIMEOUT');
    }
    throw new SpeechRecognitionError('官方语音识别暂时不可用，请稍后重试', 502, 'ASR_PROVIDER_UNAVAILABLE');
  }

  const body = response?.data || {};
  if (!response || response.status >= 400 || body?.Response?.Error) {
    throw new SpeechRecognitionError('官方语音识别暂时不可用，请稍后重试', 502, 'ASR_PROVIDER_ERROR');
  }
  const result = body?.Response?.Result;
  if (typeof result !== 'string' || !result.trim()) {
    throw new SpeechRecognitionError('没有听清您的语音，请靠近麦克风再试一次', 422, 'ASR_EMPTY_TRANSCRIPT');
  }
  return {
    text: result.trim(),
    provider: config.provider,
    engine: selectedEngine,
    requestId: body?.Response?.RequestId || '',
    durationMs: Number(body?.Response?.AudioDuration) || 0
  };
}

async function recognizeAudio(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < MIN_AUDIO_BYTES) {
    throw new SpeechRecognitionError('没有收到有效音频', 400, 'INVALID_AUDIO');
  }
  if (buffer.length > MAX_AUDIO_BYTES) {
    throw new SpeechRecognitionError(`音频不能超过 ${Math.round(MAX_AUDIO_BYTES / 1000000 * 10) / 10} MB`, 413, 'AUDIO_TOO_LARGE');
  }
  const wavInfo = parsePcmWav(buffer);
  const transcript = await transcribeWithTencent(buffer);
  return { ...transcript, wavInfo };
}

module.exports = {
  SpeechRecognitionError,
  buildTencentHeaders,
  parsePcmWav,
  buildTencentPayload,
  recognizeAudio,
  MIN_AUDIO_BYTES
};
