// 把较长的播报正文切成可依次播放的短段。
// 短回答保持一整段，行为和原来一次合成整段相同。
// 长回答先合成第一段并开始播放，同时预取下一段，缩短首次出声等待。
// 没有句号的长回答，改在逗号、顿号处切开；仍没有停顿时，再按长度切开。

export const SPEECH_SEGMENT_THRESHOLD = 80;
export const SPEECH_SEGMENT_TARGET = 60;
export const SPEECH_FIRST_SEGMENT_LIMIT = 42;

const SENTENCE_END = /[。！？!?；;\n]/;
const CLAUSE_END = /[，、,]/;

function splitByMarks(source, mark) {
  const pieces = [];
  let buffer = '';
  for (const char of source) {
    buffer += char;
    if (mark.test(char)) {
      if (buffer) pieces.push(buffer);
      buffer = '';
    }
  }
  if (buffer) pieces.push(buffer);
  return pieces;
}

function splitByLength(source, firstLimit, laterLimit) {
  const pieces = [];
  let offset = 0;
  let first = true;
  while (offset < source.length) {
    const limit = first ? firstLimit : laterLimit;
    pieces.push(source.slice(offset, offset + limit));
    offset += limit;
    first = false;
  }
  return pieces;
}

function mergePieces(pieces, target) {
  const segments = [];
  let current = '';
  for (const piece of pieces) {
    if (!current) {
      current = piece;
      continue;
    }
    const glued = current + piece;
    const limit = segments.length === 0 ? Math.min(target, SPEECH_FIRST_SEGMENT_LIMIT) : target;
    if (glued.length <= limit) {
      current = glued;
    } else {
      segments.push(current);
      current = piece;
    }
  }
  if (current) segments.push(current);
  return segments;
}

function expandLongPieces(pieces, target) {
  const expanded = [];
  for (const piece of pieces) {
    if (piece.length <= target) {
      expanded.push(piece);
      continue;
    }
    const clauses = splitByMarks(piece, CLAUSE_END);
    if (clauses.length > 1) {
      expanded.push(...clauses);
      continue;
    }
    expanded.push(...splitByLength(piece, Math.min(target, SPEECH_FIRST_SEGMENT_LIMIT), target));
  }
  return expanded;
}

export function splitSpeechSegments(text, options = {}) {
  const source = String(text || '').trim();
  if (!source) return [];

  const threshold = options.threshold ?? SPEECH_SEGMENT_THRESHOLD;
  const target = options.target ?? SPEECH_SEGMENT_TARGET;
  if (source.length <= threshold) return [source];

  let pieces = splitByMarks(source, SENTENCE_END);
  if (pieces.length <= 1) {
    const clauses = splitByMarks(source, CLAUSE_END);
    pieces = clauses.length > 1
      ? clauses
      : splitByLength(source, Math.min(target, SPEECH_FIRST_SEGMENT_LIMIT), target);
  } else {
    pieces = expandLongPieces(pieces, target);
  }

  const segments = mergePieces(pieces, target);
  return segments.length ? segments : [source];
}
