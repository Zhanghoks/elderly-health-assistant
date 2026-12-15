const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');

const outputDir = path.resolve(__dirname, '../../verification');
fs.mkdirSync(outputDir, { recursive: true });
const sampleAudio = fs.readFileSync(path.join(__dirname, 'fixtures', 'natural-voice-test.mp3'));
const baseURL = process.env.PREVIEW_URL || 'http://localhost:3000';
const browserPath = process.env.PLAYWRIGHT_BROWSER_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

(async () => {
  const browser = await chromium.launch({ executablePath: browserPath, headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
  await context.addInitScript(() => {
    localStorage.setItem('auth_token', 'speech-ui-test-token');
    localStorage.setItem('auth_user', JSON.stringify({ _id: 'speech-test-user', username: '语音测试员', role: 'user' }));

    class MockRecognition {
      start() {
        window.__mockRecognition = this;
        setTimeout(() => {
          const result = [{ transcript: '血压高' }];
          result.isFinal = false;
          this.onresult?.({ results: [result] });
        }, 30);
      }
      stop() { this.onend?.(); }
      abort() {}
      emitFinal(text) {
        const result = [{ transcript: text }];
        result.isFinal = true;
        this.onresult?.({ results: [result] });
        this.onend?.();
      }
    }
    window.SpeechRecognition = MockRecognition;
    window.webkitSpeechRecognition = MockRecognition;

    window.__playedAudioUrls = [];
    window.__audioPauseCount = 0;
    window.Audio = class {
      constructor(url) { this.url = url; }
      play() {
        window.__playedAudioUrls.push(this.url);
        return Promise.resolve();
      }
      pause() { window.__audioPauseCount += 1; }
    };
    const createObjectURL = window.URL.createObjectURL.bind(window.URL);
    window.URL.createObjectURL = (blob) => {
      window.__lastSpeechBlob = blob;
      return createObjectURL(blob);
    };

    window.__speeches = [];
    window.__speechCancelCount = 0;
    window.SpeechSynthesisUtterance = class {
      constructor(text) { this.text = text; }
    };
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: {
        getVoices: () => [
          { name: 'English Test Voice', lang: 'en-US' },
          { name: 'Microsoft Xiaoxiao', lang: 'zh-CN' }
        ],
        speak: (utterance) => { window.__speeches.push(utterance); },
        cancel: () => { window.__speechCancelCount += 1; }
      }
    });
  });

  const page = await context.newPage();
  const pageErrors = [];
  const speechRequests = [];
  let failNeural = false;
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.route('**/api/auth/current', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: {
          _id: 'speech-test-user',
          username: '语音测试员',
          firstName: '语音',
          role: 'user'
        }
      })
    });
  });
  await page.route('**/api/speech/capabilities', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: {
          available: false,
          provider: 'tencent-cloud',
          engine: '16k_zh_dialect',
          maxAudioSeconds: 60,
          fallback: 'browser-speech-recognition'
        }
      })
    });
  });
  await page.route('**/api/ai/ask', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: {
          answer: '可以适量运动。**如有不适，请及时就医。**\n\n【本次检索来源】\n1. 测试来源',
          conversationId: 'speech-test-conversation',
          sources: [],
          riskLevel: 'normal',
          answerCheck: { status: 'passed', citationStatus: 'not-applicable' }
        }
      })
    });
  });
  await page.route('**/api/speech/synthesize', async (route) => {
    speechRequests.push(JSON.parse(route.request().postData() || '{}'));
    if (failNeural) {
      await route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ success: false }) });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'audio/mpeg', body: sampleAudio });
  });

  await page.goto(baseURL, { waitUntil: 'networkidle' });
  await page.locator('.app-sidebar').getByRole('button', { name: /AI 健康问答/ }).click();
  await page.getByText('支持打字或下方', { exact: false }).waitFor();

  await page.getByRole('button', { name: '开始语音输入', exact: true }).click();
  await page.getByText('正在识别：血压高', { exact: false }).waitFor();
  assert.equal(await page.getByLabel('健康问题输入框').inputValue(), '血压高');
  await page.evaluate(() => window.__mockRecognition.emitFinal('如何预防骨质疏松'));
  await page.getByRole('button', { name: '开始语音输入', exact: true }).waitFor();
  assert.equal(await page.getByLabel('健康问题输入框').inputValue(), '如何预防骨质疏松');
  console.log('PASS 语音识别回填并可确认后发送');

  await page.getByRole('button', { name: /发\s*送/ }).click();
  await page.getByRole('button', { name: '播放这条回答', exact: true }).click();
  await page.waitForFunction(() => window.__playedAudioUrls.length === 1);
  await page.getByText('晓晓自然语音', { exact: true }).waitFor();
  assert.equal(speechRequests[0].text.includes('【本次检索来源】'), false);
  assert.equal(speechRequests[0].text.includes('**'), false);
  assert.ok(await page.evaluate(() => window.__lastSpeechBlob.size > 1000));
  assert.equal(await page.evaluate(() => window.__speeches.length), 0, '自然语音成功时不应使用系统语音');
  console.log('PASS 晓晓自然语音请求、正文清理与音频播放');

  await page.getByRole('button', { name: '停止播报这条回答', exact: true }).click();
  assert.equal(await page.getByRole('button', { name: '播放这条回答', exact: true }).count(), 1);
  assert.ok(await page.evaluate(() => window.__audioPauseCount >= 1));
  console.log('PASS 当前自然语音可停止播报');

  await page.getByRole('switch', { name: '新回答自动播报' }).check();
  await page.getByLabel('健康问题输入框').fill('老年人适合哪些运动');
  await page.getByRole('button', { name: /发\s*送/ }).click();
  await page.waitForFunction(() => window.__playedAudioUrls.length === 2);
  await page.locator('.assistant-header-actions').getByText('停止播报', { exact: true }).click();
  console.log('PASS 新回答自动使用自然语音与全局停止');

  failNeural = true;
  await page.getByRole('button', { name: '播放这条回答', exact: true }).first().click();
  await page.waitForFunction(() => window.__speeches.length === 1);
  await page.getByText('系统语音', { exact: true }).waitFor();
  const fallback = await page.evaluate(() => ({
    text: window.__speeches[0].text,
    lang: window.__speeches[0].lang,
    rate: window.__speeches[0].rate,
    voice: window.__speeches[0].voice?.name
  }));
  assert.equal(fallback.lang, 'zh-CN');
  assert.equal(fallback.rate, 0.88);
  assert.equal(fallback.voice, 'Microsoft Xiaoxiao');
  assert.equal(fallback.text.includes('【本次检索来源】'), false);
  console.log('PASS 自然语音失败后自动降级为中文系统语音');

  await page.setViewportSize({ width: 375, height: 812 });
  await page.waitForTimeout(400);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  if (overflow) {
    const diagnostics = await page.evaluate(() => ({
      documentWidth: document.documentElement.scrollWidth,
      bodyWidth: document.body.scrollWidth,
      viewportWidth: window.innerWidth,
      offenders: [...document.querySelectorAll('body *')]
        .map((element) => {
          const rect = element.getBoundingClientRect();
          return { tag: element.tagName, className: String(element.className || '').slice(0, 80), left: Math.round(rect.left), right: Math.round(rect.right), width: Math.round(rect.width) };
        })
        .filter((item) => item.right > window.innerWidth + 1)
        .slice(0, 12)
    }));
    console.log('OVERFLOW_DIAGNOSTICS', JSON.stringify(diagnostics));
  }
  assert.equal(overflow, false, '手机页面存在横向滚动');
  await page.screenshot({ path: path.join(outputDir, 'ai-speech-mobile.png'), fullPage: true });
  assert.deepEqual(pageErrors, []);
  console.log('PASS 375px 手机布局与浏览器运行无异常');

  await browser.close();
})().catch((error) => {
  console.error(error);
  fs.writeFileSync(path.join(outputDir, 'speech-fatal.txt'), error.stack || String(error));
  process.exit(1);
});
