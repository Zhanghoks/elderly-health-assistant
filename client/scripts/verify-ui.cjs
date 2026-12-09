const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const outputDir = path.resolve(__dirname, '../../verification');
fs.mkdirSync(outputDir, { recursive: true });
const browserPath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const baseURL = process.env.PREVIEW_URL || 'http://localhost:7100';
const username = process.env.PREVIEW_USERNAME;
const password = process.env.PREVIEW_PASSWORD;
if (!username || !password) throw new Error('请通过 PREVIEW_USERNAME 和 PREVIEW_PASSWORD 提供测试账号');
const results = { checks: [], consoleErrors: [], pageErrors: [], httpErrors: [], requestFailures: [] };
const check = (name, value, details = '') => {
  results.checks.push({ name, passed: Boolean(value), details });
  console.log(`${value ? 'PASS' : 'FAIL'} ${name}${details ? ` — ${details}` : ''}`);
};

(async () => {
  const browser = await chromium.launch({ executablePath: browserPath, headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
  const page = await context.newPage();
  page.on('console', (message) => { if (message.type() === 'error') results.consoleErrors.push(`${message.text()} @ ${message.location().url || 'unknown'}`); });
  page.on('pageerror', (error) => results.pageErrors.push(error.message));
  page.on('response', (response) => { if (response.status() >= 400) results.httpErrors.push(`${response.status()} ${response.url()}`); });
  page.on('requestfailed', (request) => results.requestFailures.push(`${request.url()} ${request.failure()?.errorText}`));

  await page.goto(`${baseURL}/login`, { waitUntil: 'networkidle' });
  await page.locator('#username').fill(username);
  await page.locator('#password').fill(password);
  await page.locator('button[type="submit"]').click();
  await page.getByText('健康，不必独自操心。', { exact: false }).waitFor({ timeout: 15000 });
  check('登录并进入新首页', true);
  await page.screenshot({ path: path.join(outputDir, 'home-desktop.png'), fullPage: true });
  const desktopOverflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  check('桌面无横向滚动', !desktopOverflow);

  await page.getByRole('button', { name: '打卡', exact: true }).click();
  check('每日打卡反馈', await page.getByText('今日已打卡', { exact: true }).isVisible());
  await page.getByRole('button', { name: /开始练习/ }).click();
  await page.waitForTimeout(1200);
  check('呼吸练习可开始', await page.getByRole('button', { name: /暂停/ }).isVisible());
  await page.getByRole('button', { name: /暂停/ }).click();
  await page.getByRole('button', { name: /开启环境音/ }).click();
  await page.waitForTimeout(500);
  check('CC0 环境音可播放', await page.getByRole('button', { name: /关闭环境音/ }).isVisible());
  await page.getByRole('button', { name: /关闭环境音/ }).click();

  const pages = [
    ['AI 健康问答', 'AI'], ['用药提醒', '用药'], ['药物信息', '药物'],
    ['饮食管理', '饮食'], ['运动指导', '运动'], ['健康宣教', '看得懂']
  ];
  for (const [nav, expected] of pages) {
    await page.locator('.app-sidebar').getByRole('button', { name: new RegExp(nav) }).click();
    await page.getByText(expected, { exact: false }).first().waitFor({ timeout: 20000 });
    check(`导航：${nav}`, true);
  }

  await page.locator('canvas').first().waitFor({ timeout: 60000 });
  await page.waitForTimeout(2000);
  check('药物三维画布已渲染', await page.locator('canvas').first().isVisible());
  await page.screenshot({ path: path.join(outputDir, 'medicine-desktop.png'), fullPage: true });
  await page.getByRole('button', { name: /组装分装盒/ }).click();
  check('三维拆解可逆', await page.getByRole('button', { name: /拆解分装盒/ }).isVisible());
  await page.getByRole('button', { name: /拆解分装盒/ }).click();
  await page.getByText('三维演示参数', { exact: true }).click();
  check('Tweakpane 参数面板可展开', await page.getByText('拆解幅度', { exact: true }).isVisible());

  await page.getByRole('tab', { name: /平衡演示/ }).click();
  await page.locator('canvas').first().waitFor({ timeout: 60000 });
  await page.waitForTimeout(1800);
  await page.getByRole('button', { name: /轻轻向左/ }).click();
  check('物理演示向左施力', await page.getByText(/已轻轻向左施力/).isVisible());
  await page.getByRole('button', { name: /复位/ }).click();
  await page.getByRole('button', { name: /轻轻向右/ }).click();
  check('物理演示向右施力', await page.getByText(/已轻轻向右施力/).isVisible());
  await page.screenshot({ path: path.join(outputDir, 'balance-desktop.png'), fullPage: true });

  await page.getByRole('tab', { name: /血压视频/ }).click();
  const video = page.locator('video').first();
  await video.waitFor({ timeout: 60000 });
  await page.waitForFunction(() => {
    const media = document.querySelector('video');
    return media && media.readyState >= 2;
  }, { timeout: 30000 });
  await video.evaluate(async (media) => { media.muted = true; await media.play(); });
  await page.waitForTimeout(1600);
  const playback = await video.evaluate((media) => ({ time: media.currentTime, paused: media.paused, width: media.videoWidth, height: media.videoHeight }));
  check('Remotion 视频真实播放', playback.time > 0 && playback.width === 1280 && playback.height === 720, JSON.stringify(playback));
  check('人工校对字幕载入', await page.getByText(/已载入 7 条人工校对字幕/).isVisible());
  await page.screenshot({ path: path.join(outputDir, 'video-desktop.png'), fullPage: true });

  const performance = await page.evaluate(() => {
    const resources = performance.getEntriesByType('resource');
    return { requests: resources.length, bytes: resources.reduce((sum, item) => sum + (item.encodedBodySize || 0), 0) };
  });
  results.performance = performance;
  const storageState = await context.storageState();

  const mobileContext = await browser.newContext({ viewport: { width: 375, height: 812 }, locale: 'zh-CN', storageState });
  const mobile = await mobileContext.newPage();
  mobile.on('console', (message) => { if (message.type() === 'error') results.consoleErrors.push(`mobile: ${message.text()}`); });
  mobile.on('pageerror', (error) => results.pageErrors.push(`mobile: ${error.message}`));
  mobile.on('response', (response) => { if (response.status() >= 400) results.httpErrors.push(`mobile: ${response.status()} ${response.url()}`); });
  await mobile.goto(baseURL, { waitUntil: 'networkidle' });
  await mobile.getByText('健康，不必独自操心。', { exact: false }).waitFor();
  const mobileOverflow = await mobile.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, width: innerWidth }));
  check('375px 手机无横向滚动', mobileOverflow.scrollWidth <= mobileOverflow.width, JSON.stringify(mobileOverflow));
  await mobile.screenshot({ path: path.join(outputDir, 'home-mobile.png'), fullPage: true });
  await mobile.getByRole('button', { name: '打开导航', exact: true }).click();
  check('手机导航可打开', await mobile.locator('.app-sidebar.is-open').isVisible());
  await mobile.locator('.app-sidebar').getByRole('button', { name: /健康宣教/ }).click();
  await mobile.locator('canvas').first().waitFor({ timeout: 60000 });
  await mobile.waitForTimeout(1500);
  const mobileEducationOverflow = await mobile.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  check('手机三维页无横向滚动', !mobileEducationOverflow);
  await mobile.screenshot({ path: path.join(outputDir, 'medicine-mobile.png'), fullPage: true });

  const reducedContext = await browser.newContext({ viewport: { width: 1024, height: 768 }, reducedMotion: 'reduce', storageState });
  const reduced = await reducedContext.newPage();
  await reduced.goto(baseURL, { waitUntil: 'networkidle' });
  check('减少动态效果媒体查询生效', await reduced.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches));
  await reduced.locator('.app-sidebar').getByRole('button', { name: /健康宣教/ }).click();
  await reduced.getByRole('button', { name: '自动旋转', exact: true }).waitFor({ timeout: 60000 });
  check('减少动态效果时三维不自动旋转', await reduced.getByRole('button', { name: '自动旋转', exact: true }).isVisible());

  check('浏览器无 JavaScript 异常', results.pageErrors.length === 0, results.pageErrors.join('\n'));
  check('浏览器控制台无错误', results.consoleErrors.length === 0, results.consoleErrors.join('\n'));
  check('网络无 4xx / 5xx', results.httpErrors.length === 0, results.httpErrors.join('\n'));
  check('无失败网络请求', results.requestFailures.length === 0, results.requestFailures.join('\n'));
  fs.writeFileSync(path.join(outputDir, 'results.json'), JSON.stringify(results, null, 2));
  await browser.close();
  if (results.checks.some((item) => !item.passed)) process.exitCode = 1;
})().catch((error) => {
  console.error(error);
  fs.writeFileSync(path.join(outputDir, 'fatal.txt'), error.stack || String(error));
  process.exit(1);
});
