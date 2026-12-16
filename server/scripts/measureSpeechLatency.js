// 在独立进程里测量同一段文本的冷启动合成。每次进程缓存为空。
const { performance } = require('perf_hooks');
const { synthesizeSpeech, synthesizeSpeechStream } = require('../services/neuralSpeechService');

const mode = process.argv[2];
const text = process.argv[3];

(async () => {
  const started = performance.now();
  if (mode === 'buffered') {
    const { audio, cached } = await synthesizeSpeech(text);
    const ended = performance.now();
    console.log(JSON.stringify({
      mode,
      chars: text.length,
      cached,
      firstMs: Math.round(ended - started),
      completeMs: Math.round(ended - started),
      bytes: audio.length
    }));
    return;
  }
  if (mode === 'stream') {
    const session = await synthesizeSpeechStream(text);
    if (session.audio) {
      const ended = performance.now();
      console.log(JSON.stringify({
        mode,
        chars: text.length,
        cached: true,
        firstMs: Math.round(ended - started),
        completeMs: Math.round(ended - started),
        bytes: session.audio.length
      }));
      return;
    }
    let first = null;
    const chunks = [];
    try {
      for await (const chunk of session.audioStream) {
        if (first === null) first = performance.now();
        chunks.push(Buffer.from(chunk));
      }
      const audio = Buffer.concat(chunks);
      session.finish(audio);
      const ended = performance.now();
      console.log(JSON.stringify({
        mode,
        chars: text.length,
        cached: false,
        firstMs: first === null ? null : Math.round(first - started),
        completeMs: Math.round(ended - started),
        bytes: audio.length
      }));
    } catch (error) {
      session.fail(error);
      throw error;
    } finally {
      await session.close();
    }
    return;
  }
  throw new Error('mode must be buffered or stream');
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
