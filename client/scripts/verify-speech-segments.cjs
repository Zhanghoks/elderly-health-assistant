// 验证长回答分段播报：第一段先请求并播放，后续段预取；停止后不再继续下一段。
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');

const sampleAudio = fs.readFileSync(path.join(__dirname, 'fixtures', 'natural-voice-test.mp3'));
const baseURL = process.env.PREVIEW_URL || 'http://localhost:3000';
const browserPath = process.env.PLAYWRIGHT_BROWSER_PATH || '/usr/bin/google-chrome';

const longAnswer = '高血压患者平时可以适量散步，每次二十到三十分钟。运动前后要注意测量血压，如果出现头晕、胸闷，应立即停止并休息。降压药需要按医嘱服用，不要因为一次血压正常就自行停药。饮食上建议少盐，每天食盐尽量控制在五克以内。如果连续几天血压明显升高，或者伴有剧烈头痛，请及时就医。';

(async () => {
  const browser = await chromium.launch({ executablePath: browserPath, headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
  await context.addInitScript(() => {
    localStorage.setItem('auth_token', 'speech-ui-test-token');
    localStorage.setItem('auth_user', JSON.stringify({ _id: 'speech-test-user', username: '语音测试员', role: 'user' }));
    window.__playedAudioUrls = [];
    window.__audioPauseCount = 0;
    window.__audioInstances = [];
    window.Audio = class {
      constructor(url) {
        this.url = url;
        window.__audioInstances.push(this);
      }
      play() {
        window.__playedAudioUrls.push(this.url);
        return Promise.resolve();
      }
      pause() { window.__audioPauseCount += 1; }
      end() { this.onended?.(); }
    };
  });

  const page = await context.newPage();
  const speechRequests = [];
  await page.route('**/api/auth/current', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: { _id: 'speech-test-user', username: '语音测试员', firstName: '语音', role: 'user' }
      })
    });
  });
  await page.route('**/api/speech/capabilities', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, data: { available: false, provider: 'tencent-cloud' } })
    });
  });
  await page.route('**/api/ai/ask', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: {
          answer: longAnswer,
          conversationId: 'speech-segment-conversation',
          sources: [],
          riskLevel: 'normal',
          answerCheck: { status: 'passed', citationStatus: 'not-applicable' }
        }
      })
    });
  });
  await page.route('**/api/speech/synthesize', async (route) => {
    speechRequests.push(JSON.parse(route.request().postData() || '{}'));
    await route.fulfill({ status: 200, contentType: 'audio/mpeg', body: sampleAudio });
  });

  await page.goto(baseURL, { waitUntil: 'networkidle' });
  await page.locator('.app-sidebar').getByRole('button', { name: /AI 健康问答/ }).click();
  await page.getByLabel('健康问题输入框').fill('高血压平时要注意什么');
  await page.getByRole('button', { name: /发\s*送/ }).click();
  await page.getByRole('button', { name: '播放这条回答', exact: true }).click();
  await page.waitForFunction(() => window.__playedAudioUrls.length >= 1);
  await page.waitForTimeout(300);

  assert.ok(speechRequests.length >= 2, `长回答应分段请求，实际 ${speechRequests.length}`);
  assert.ok(speechRequests[0].text.length < longAnswer.length, '第一段应短于整段回答');
  assert.ok(longAnswer.startsWith(speechRequests.map((item) => item.text).join('')), '已请求的分段应是原文的前缀');
  assert.equal(await page.evaluate(() => window.__playedAudioUrls.length), 1, '下一段要等当前段播完');
  console.log('PASS 长回答先播放第一段，并预取后续分段');

  await page.evaluate(() => window.__audioInstances[window.__audioInstances.length - 1].end());
  await page.waitForFunction(() => window.__playedAudioUrls.length >= 2);
  console.log('PASS 第一段结束后继续播放下一段');

  const requestsBeforeStop = speechRequests.length;
  await page.getByRole('button', { name: '停止播报这条回答', exact: true }).click();
  await page.waitForTimeout(200);
  const playedAfterStop = await page.evaluate(() => window.__playedAudioUrls.length);
  await page.evaluate(() => {
    const last = window.__audioInstances[window.__audioInstances.length - 1];
    last?.end?.();
  });
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.__playedAudioUrls.length), playedAfterStop, '停止后不应再播放后续分段');
  assert.ok(speechRequests.length >= requestsBeforeStop);
  console.log('PASS 停止播报后不再继续后续分段');

  await browser.close();
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
