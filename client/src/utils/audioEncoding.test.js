import { describe, expect, it } from 'vitest';
import { encodePcm16Wav, TARGET_SAMPLE_RATE } from './audioEncoding';

describe('encodePcm16Wav', () => {
  it('输出 16k 单声道 16 位 WAV 头和数据长度', async () => {
    const samples = new Float32Array([0, 0.5, -0.5, 1]);
    const blob = encodePcm16Wav(samples);
    const buffer = await blob.arrayBuffer();
    const view = new DataView(buffer);
    expect(blob.type).toBe('audio/wav');
    expect(buffer.byteLength).toBe(44 + samples.length * 2);
    expect(String.fromCharCode(...new Uint8Array(buffer, 0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...new Uint8Array(buffer, 8, 4))).toBe('WAVE');
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(TARGET_SAMPLE_RATE);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getInt16(44, true)).toBe(0);
    expect(view.getInt16(46, true)).toBe(Math.trunc(0.5 * 0x7fff));
    expect(view.getInt16(48, true)).toBe(-0.5 * 0x8000);
  });
});
