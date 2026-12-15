// 神经网络语音实际合成测试：生成短音频，不自动播放。
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');

async function main() {
  const tts = new MsEdgeTTS({ connectionTimeoutMs: 10000, synthesisTimeoutMs: 30000 });
  try {
    await tts.setMetadata('zh-CN-XiaoxiaoNeural', OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const { audioStream } = await tts.toStream('您好，我是康伴健康助手。请慢慢说，我会认真听。', { rate: 0.88 });
    const chunks = [];
    for await (const chunk of audioStream) chunks.push(Buffer.from(chunk));
    const audio = Buffer.concat(chunks);
    assert.ok(audio.length > 1000, '生成的音频内容为空或过短');
    const outputDir = path.resolve(__dirname, '../../verification');
    fs.mkdirSync(outputDir, { recursive: true });
    const outputPath = path.join(outputDir, 'natural-voice-test.mp3');
    fs.writeFileSync(outputPath, audio);
    console.log(JSON.stringify({ result: 'passed', bytes: audio.length, outputPath }, null, 2));
  } finally {
    await tts.close();
  }
}

main().catch((error) => {
  console.error('神经网络语音合成失败:', error.message);
  process.exit(1);
});
