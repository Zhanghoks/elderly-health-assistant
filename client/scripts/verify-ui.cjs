const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const outputDir = path.resolve(__dirname, '../../verification');
fs.mkdirSync(outputDir, { recursive: true });
const browserPath = process.env.PLAYWRIGHT_BROWSER_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const baseURL = process.env.PREVIEW_URL || 'http://localhost:3000';
const username = process.env.PREVIEW_USERNAME;
const password = process.env.PREVIEW_PASSWORD;
if (!username || !password) throw new Error('请通过 PREVIEW_USERNAME 和 PREVIEW_PASSWORD 提供测试账号');
const results = { checks: [], consoleErrors: [], pageErrors: [], httpErrors: [], requestFailures: [], ignoredMediaAborts: [] };
const check = (name, value, details = '') => {
  results.checks.push({ name, passed: Boolean(value), details });
  console.log(`${value ? 'PASS' : 'FAIL'} ${name}${details ? ` — ${details}` : ''}`);
};

(async () => {
  const browser = await chromium.launch({
    executablePath: browserPath,
    headless: true,
    args: ['--enable-webgl', '--ignore-gpu-blocklist']
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
  const page = await context.newPage();
  page.on('console', (message) => { if (message.type() === 'error') results.consoleErrors.push(`${message.text()} @ ${message.location().url || 'unknown'}`); });
  page.on('pageerror', (error) => results.pageErrors.push(error.message));
  page.on('response', (response) => { if (response.status() >= 400) results.httpErrors.push(`${response.status()} ${response.url()}`); });
  page.on('requestfailed', (request) => {
    const failure = request.failure()?.errorText || 'unknown';
    if (failure === 'net::ERR_ABORTED' && request.url().includes('/media/')) {
      results.ignoredMediaAborts.push(request.url());
      return;
    }
    results.requestFailures.push(`${request.url()} ${failure}`);
  });

  await page.goto(`${baseURL}/login`, { waitUntil: 'networkidle' });
  await page.locator('#username').fill(username);
  await page.locator('#password').fill(password);
  await page.locator('button[type="submit"]').click();
  await page.locator('.home-dashboard').waitFor({ timeout: 20000 });
  check('登录并进入首页', true);
  await page.screenshot({ path: path.join(outputDir, 'home-desktop.png'), fullPage: true });
  check('首页欢迎语可见', await page.getByText('把健康照顾得简简单单。', { exact: false }).isVisible());
  check('桌面无横向滚动', !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)));

  await page.getByRole('button', { name: '打卡', exact: true }).click();
  check('每日打卡反馈', await page.getByText('今日已完成健康打卡', { exact: true }).first().isVisible());
  await page.getByRole('button', { name: /开始练习/ }).click();
  await page.waitForTimeout(500);
  check('呼吸练习可开始', await page.getByRole('button', { name: /暂停/ }).isVisible());
  await page.getByRole('button', { name: /暂停/ }).click();

  const content = page.locator('.content');
  const standardSize = await content.evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
  await page.locator('.font-segmented').getByRole('button', { name: /大字/ }).click();
  await page.locator('.App--large').waitFor();
  const largeSize = await content.evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
  check('大字模式明显增大正文字体', largeSize > standardSize, `${standardSize}px → ${largeSize}px`);
  await page.reload({ waitUntil: 'networkidle' });
  check('刷新后保留大字模式', await page.locator('.App--large').count() === 1);
  await page.locator('.font-segmented').getByRole('button', { name: /标准字/ }).click();

  const pages = [
    ['AI 健康问答', '三层护航，问得明白、答得有据'],
    ['健康百科', '先看索引定位，再读专题综述，关键问题核验原文'],
    ['用药提醒', '按时按量服药，减少漏服与错服'],
    ['药物信息', '查清药品用法、禁忌与相互作用'],
    ['饮食管理', '每日三餐，吃得均衡又安心'],
    ['运动指导', '循序渐进，动得安全更长久'],
    ['健康宣教', '看得懂，才更容易做得对。']
  ];
  for (const [nav, expected] of pages) {
    await page.locator('.app-sidebar').getByRole('button', { name: nav, exact: true }).click();
    await page.getByText(expected, { exact: false }).first().waitFor({ timeout: 20000 });
    check(`导航：${nav}`, true);
  }

  const scene = page.locator('.medicine-scene');
  await scene.locator('canvas').waitFor({ timeout: 60000 });
  check('药物三维分装盒画布已渲染', await scene.locator('canvas').first().isVisible());
  const rotateButton = scene.getByRole('button', { name: /旋转/ });
  const rotateTextBefore = await rotateButton.textContent();
  await rotateButton.click();
  const rotateTextAfter = await rotateButton.textContent();
  check('三维自动旋转可切换', rotateTextBefore !== rotateTextAfter, `${rotateTextBefore} → ${rotateTextAfter}`);
  await page.screenshot({ path: path.join(outputDir, 'education-desktop.png'), fullPage: true });

  await page.getByRole('tab', { name: '血糖测量' }).click();
  await page.locator('video').first().waitFor({ timeout: 30000 });
  await page.waitForFunction(() => {
    const video = document.querySelector('video');
    return video && video.readyState >= 1;
  }, { timeout: 30000 });
  check('血糖宣教视频组件已加载', await page.locator('video').first().isVisible());

  const storageState = await context.storageState();
  const mobileContext = await browser.newContext({ viewport: { width: 375, height: 812 }, locale: 'zh-CN', storageState });
  const mobile = await mobileContext.newPage();
  mobile.on('console', (message) => { if (message.type() === 'error') results.consoleErrors.push(`mobile: ${message.text()}`); });
  mobile.on('pageerror', (error) => results.pageErrors.push(`mobile: ${error.message}`));
  mobile.on('response', (response) => { if (response.status() >= 400) results.httpErrors.push(`mobile: ${response.status()} ${response.url()}`); });
  await mobile.goto(baseURL, { waitUntil: 'networkidle' });
  await mobile.locator('.home-dashboard').waitFor();
  const mobileHome = await mobile.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, width: innerWidth }));
  check('375px 首页无横向滚动', mobileHome.scrollWidth <= mobileHome.width, JSON.stringify(mobileHome));
  await mobile.locator('.mobile-menu-button').click();
  check('手机导航可打开', await mobile.locator('.app-sidebar.is-open').isVisible());
  await mobile.locator('.app-sidebar').getByRole('button', { name: '健康宣教', exact: true }).click();
  await mobile.getByText('看得懂，才更容易做得对。', { exact: false }).waitFor({ timeout: 20000 });
  check('375px 健康宣教页无横向滚动', !(await mobile.evaluate(() => document.documentElement.scrollWidth > innerWidth)));
  await mobile.screenshot({ path: path.join(outputDir, 'education-mobile.png'), fullPage: true });

  const reducedContext = await browser.newContext({ viewport: { width: 1024, height: 768 }, reducedMotion: 'reduce', storageState });
  const reduced = await reducedContext.newPage();
  await reduced.goto(baseURL, { waitUntil: 'networkidle' });
  check('减少动态效果媒体查询生效', await reduced.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches));
  await reduced.locator('.app-sidebar').getByRole('button', { name: '健康宣教', exact: true }).click();
  await reduced.locator('.medicine-scene').getByRole('button', { name: '自动旋转', exact: true }).waitFor({ timeout: 60000 });
  check('减少动态效果时三维默认不自动旋转', true);
  await mobileContext.close();
  await reducedContext.close();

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
