// 把较长的播报正文切成可依次播放的短段。
// 短回答保持一整段，行为和原来一次合成整段相同。
// 长回答先合成第一段并开始播放，同时预取下一段，缩短首次出声等待。

export const SPEECH_SEGMENT_THRESHOLD = 80;
export const SPEECH_SEGMENT_TARGET = 60;

const SENTENCE_END = /[。！？!?；;\n]/;

export function splitSpeechSegments(text, options = {}) {
  const source = String(text || '').trim();
  if (!source) return [];

  const threshold = options.threshold ?? SPEECH_SEGMENT_THRESHOLD;
  const target = options.target ?? SPEECH_SEGMENT_TARGET;
  if (source.length <= threshold) return [source];

  const sentences = [];
  let buffer = '';
  for (const char of source) {
    buffer += char;
    if (SENTENCE_END.test(char)) {
      const piece = buffer.trim();
      if (piece) sentences.push(piece);
      buffer = '';
    }
  }
  const tail = buffer.trim();
  if (tail) sentences.push(tail);
  if (sentences.length <= 1) return [source];

  const segments = [];
  let current = '';
  for (const sentence of sentences) {
    if (!current) {
      current = sentence;
      continue;
    }
    const glued = current + sentence;
    // 第一段尽量短，让第一声更快出来；后面的段可以稍长，减少请求次数。
    const limit = segments.length === 0 ? Math.min(target, 42) : target;
    if (glued.length <= limit) {
      current = glued;
    } else {
      segments.push(current);
      current = sentence;
    }
  }
  if (current) segments.push(current);
  return segments.length ? segments : [source];
}
