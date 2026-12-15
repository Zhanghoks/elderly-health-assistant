// 官方语音识别的前端音频处理：不引入额外依赖，把浏览器录音统一转成 16k 单声道 WAV。
export const MAX_RECORDING_SECONDS = 58;
export const TARGET_SAMPLE_RATE = 16000;

export function canUseOfficialRecording() {
  return typeof window !== 'undefined'
    && typeof navigator !== 'undefined'
    && Boolean(navigator.mediaDevices?.getUserMedia)
    && typeof window.MediaRecorder === 'function'
    && Boolean(window.AudioContext || window.webkitAudioContext)
    && Boolean(window.OfflineAudioContext || window.webkitOfflineAudioContext);
}

export function pickRecorderMimeType() {
  if (typeof window === 'undefined' || typeof window.MediaRecorder !== 'function') return '';
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
  return candidates.find((type) => {
    try {
      return window.MediaRecorder.isTypeSupported?.(type);
    } catch (error) {
      return false;
    }
  }) || '';
}

function writeAscii(view, offset, text) {
  for (let index = 0; index < text.length; index += 1) {
    view.setUint8(offset + index, text.charCodeAt(index));
  }
}

// samples: Float32Array [-1,1]；输出 16-bit PCM 单声道 WAV。
export function encodePcm16Wav(samples, sampleRate = TARGET_SAMPLE_RATE) {
  const dataLength = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataLength);
  const view = new DataView(buffer);
  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataLength, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataLength, true);
  for (let index = 0; index < samples.length; index += 1) {
    const value = Math.max(-1, Math.min(1, Number(samples[index]) || 0));
    view.setInt16(44 + index * 2, value < 0 ? value * 0x8000 : value * 0x7fff, true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

export async function convertRecordingToWav(blob, { maxSeconds = MAX_RECORDING_SECONDS } = {}) {
  if (!blob || !blob.size) throw new Error('没有录到有效声音');
  if (!canUseOfficialRecording()) throw new Error('当前浏览器不支持录音格式转换');

  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  const OfflineAudioContextClass = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const arrayBuffer = await blob.arrayBuffer();
  const audioContext = new AudioContextClass();
  let decoded;
  try {
    decoded = await audioContext.decodeAudioData(arrayBuffer.slice(0));
  } finally {
    await audioContext.close?.();
  }

  const duration = Number(decoded.duration) || 0;
  if (!duration) throw new Error('没有录到有效声音');
  const usableSeconds = Math.min(duration, maxSeconds);
  const targetFrames = Math.max(1, Math.round(usableSeconds * TARGET_SAMPLE_RATE));
  const offline = new OfflineAudioContextClass(1, targetFrames, TARGET_SAMPLE_RATE);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start(0);
  const rendered = await offline.startRendering();
  return encodePcm16Wav(rendered.getChannelData(0), TARGET_SAMPLE_RATE);
}
