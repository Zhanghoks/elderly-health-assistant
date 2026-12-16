const test = require('node:test');
const assert = require('node:assert/strict');
const {
  readAzureConfig,
  resolveAzureEndpoint,
  buildAzureSsml,
  assertAzureReady,
  openAzureAudioStream,
  OUTPUT_FORMAT
} = require('../services/azureSpeechProvider');
const { escapeSpeechXml } = require('../services/neuralSpeechService');

test('默认语音提供方仍是 edge，不要求 Azure 密钥', () => {
  const config = readAzureConfig({});
  assert.equal(config.provider, 'edge');
  assert.doesNotThrow(() => assertAzureReady(config));
});

test('选择 Azure 但缺少密钥时拒绝启用', () => {
  const config = readAzureConfig({ SPEECH_TTS_PROVIDER: 'azure', AZURE_SPEECH_REGION: 'eastasia' });
  assert.throws(() => assertAzureReady(config), /未配置 AZURE_SPEECH_KEY/);
});

test('区域会拼成官方 TTS 地址，自定义终结点优先', () => {
  assert.equal(
    resolveAzureEndpoint({ region: 'eastasia', endpoint: '' }),
    'https://eastasia.tts.speech.microsoft.com/cognitiveservices/v1'
  );
  assert.equal(
    resolveAzureEndpoint({ region: 'eastasia', endpoint: 'https://example.cognitiveservices.azure.cn/' }),
    'https://example.cognitiveservices.azure.cn'
  );
});

test('SSML 保留晓晓音色和当前语速，并转义正文', () => {
  const ssml = buildAzureSsml('血压<120 & 注意', 'zh-CN-XiaoxiaoNeural', 0.88, escapeSpeechXml);
  assert.match(ssml, /zh-CN-XiaoxiaoNeural/);
  assert.match(ssml, /rate="0.88"/);
  assert.match(ssml, /血压&lt;120 &amp; 注意/);
  assert.equal(ssml.includes('血压<120'), false);
  assert.equal(OUTPUT_FORMAT, 'audio-24khz-48kbitrate-mono-mp3');
});

test('Azure 请求使用官方请求头，并把响应体作为音频流', async () => {
  let captured;
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array([1, 2, 3]));
      controller.close();
    }
  });
  const opened = await openAzureAudioStream('请按时服药', {
    voice: 'zh-CN-XiaoxiaoNeural',
    rate: 0.88,
    escapeSpeechXml,
    env: {
      SPEECH_TTS_PROVIDER: 'azure',
      AZURE_SPEECH_KEY: 'test-key',
      AZURE_SPEECH_REGION: 'eastasia'
    },
    fetchImpl: async (url, options) => {
      captured = { url, options };
      return { ok: true, status: 200, body };
    }
  });
  assert.equal(captured.url, 'https://eastasia.tts.speech.microsoft.com/cognitiveservices/v1');
  assert.equal(captured.options.headers['Ocp-Apim-Subscription-Key'], 'test-key');
  assert.equal(captured.options.headers['X-Microsoft-OutputFormat'], 'audio-24khz-48kbitrate-mono-mp3');
  assert.equal(captured.options.headers['Content-Type'], 'application/ssml+xml');
  assert.match(captured.options.body, /请按时服药/);
  const chunks = [];
  for await (const chunk of opened.audioStream) chunks.push(Buffer.from(chunk));
  assert.deepEqual(Buffer.concat(chunks), Buffer.from([1, 2, 3]));
  await opened.close();
});
