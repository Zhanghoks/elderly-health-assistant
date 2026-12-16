import { describe, expect, it } from 'vitest';
import { splitSpeechSegments } from './speechSegments';

describe('splitSpeechSegments', () => {
  it('短回答不切段', () => {
    const text = '可以适量运动。如有不适，请及时就医。';
    expect(splitSpeechSegments(text)).toEqual([text]);
  });

  it('空文本返回空数组', () => {
    expect(splitSpeechSegments('')).toEqual([]);
    expect(splitSpeechSegments('   ')).toEqual([]);
  });

  it('长回答按句子切成多段，拼接后与原文一致', () => {
    const text = [
      '高血压患者平时可以适量散步，每次二十到三十分钟。',
      '运动前后要注意测量血压，如果出现头晕、胸闷，应立即停止并休息。',
      '降压药需要按医嘱服用，不要因为一次血压正常就自行停药。',
      '饮食上建议少盐，每天食盐尽量控制在五克以内。',
      '如果连续几天血压明显升高，或者伴有剧烈头痛，请及时就医。'
    ].join('');
    const segments = splitSpeechSegments(text);
    expect(segments.length).toBeGreaterThan(1);
    expect(segments.join('')).toBe(text);
    expect(segments[0].length).toBeLessThan(text.length);
  });

  it('没有句末标点但有逗号的长文本按逗号切开', () => {
    const text = '高血压患者平时可以适量散步每次二十到三十分钟，运动前后要注意测量血压如果出现头晕胸闷应立即停止并休息，降压药需要按医嘱服用不要因为一次血压正常就自行停药，饮食上建议少盐每天食盐尽量控制在五克以内';
    expect(text.length).toBeGreaterThan(80);
    const segments = splitSpeechSegments(text);
    expect(segments.length).toBeGreaterThan(1);
    expect(segments.join('')).toBe(text);
    expect(segments[0].length).toBeLessThanOrEqual(42);
  });

  it('没有任何停顿标点的长文本按长度切开，拼接后与原文一致', () => {
    const text = '这是一段没有句号而且长度已经超过切分阈值的说明文字用来确认长文本仍能先播出前面一小段还要再补一些字并且继续补充足够多的汉字让整段明显超过八十个字符后面再补一段没有标点的说明文字确保长度足够';
    expect(text.length).toBeGreaterThan(80);
    const segments = splitSpeechSegments(text);
    expect(segments.length).toBeGreaterThan(1);
    expect(segments.join('')).toBe(text);
    expect(segments[0].length).toBeLessThanOrEqual(42);
  });
});
