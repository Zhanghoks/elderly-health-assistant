const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');

const outputDir = path.resolve(__dirname, '../../verification');
fs.mkdirSync(outputDir, { recursive: true });
const baseURL = process.env.PREVIEW_URL || 'http://localhost:3000';
const browserPath = process.env.PLAYWRIGHT_BROWSER_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

(async () => {
  const browser = await chromium.launch({
    executablePath: browserPath,
    headless: true,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    locale: 'zh-CN',
    permissions: ['microphone']
  });
  const page = await context.newPage();
  const pageErrors = [];
  let recognizeRequest = null;
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await page.addInitScript(() => {
    localStorage.setItem('auth_token', 'official-speech-test-token');
    localStorage.setItem('auth_user', JSON.stringify({ _id: 'official-speech-user', username: '官方语音测试员', role: 'user' }));
  });
  await page.route('**/api/auth/current', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: { _id: 'official-speech-user', username: '官方语音测试员', firstName: '官方', role: 'user' }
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
          available: true,
          provider: 'tencent-cloud',
          engine: '16k_zh_dialect',
          maxAudioSeconds: 60,
          fallback: 'browser-speech-recognition'
        }
      })
    });
  });
  await page.route('**/api/speech/recognize', async (route) => {
    recognizeRequest = {
      headers: route.request().headers(),
      body: route.request().postDataBuffer()
    };
    await new Promise((resolve) => setTimeout(resolve, 400));
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: { text: '我最近血压有点高', provider: 'tencent-cloud', engine: '16k_zh_dialect', durationSeconds: 1.2 }
      })
    });
  });

  await page.goto(baseURL, { waitUntil: 'networkidle' });
  await page.locator('.app-sidebar').getByRole('button', { name: /AI 健康问答/ }).click();
  await page.getByText('优先使用官方识别', { exact: false }).waitFor({ timeout: 10000 });

  await page.getByRole('button', { name: '开始语音输入', exact: true }).click();
  await page.getByText('正在聆听', { exact: false }).waitFor({ timeout: 10000 });
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: '停止语音输入', exact: true }).click();
  await page.waitForFunction(() => {
    const input = document.querySelector('textarea[aria-label="健康问题输入框"]');
    return input && input.value.includes('我最近血压有点高');
  }, null, { timeout: 45000 });

  assert.ok(recognizeRequest, '应向后端提交官方识别音频');
  assert.match(recognizeRequest.headers['content-type'], /audio\/wav/i);
  assert.ok(recognizeRequest.body && recognizeRequest.body.length > 1000, 'WAV 音频过短');
  assert.equal(recognizeRequest.body.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(recognizeRequest.body.subarray(8, 12).toString('ascii'), 'WAVE');
  assert.equal(await page.getByLabel('健康问题输入框').inputValue(), '我最近血压有点高');
  assert.deepEqual(pageErrors, []);
  await page.screenshot({ path: path.join(outputDir, 'official-speech-desktop.png'), fullPage: true });
  console.log('PASS 官方语音识别：录音、WAV 上传、转写回填');
  await browser.close();
})().catch((error) => {
  console.error(error);
  fs.writeFileSync(path.join(outputDir, 'official-speech-fatal.txt'), error.stack || String(error));
  process.exit(1);
});
