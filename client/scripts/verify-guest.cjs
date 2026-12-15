const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const outputDir = path.resolve(__dirname, '../../verification');
fs.mkdirSync(outputDir, { recursive: true });
const baseURL = process.env.PREVIEW_URL || 'http://localhost:5000';
const username = process.env.PREVIEW_USERNAME;
const password = process.env.PREVIEW_PASSWORD;
if (!username || !password) throw new Error('请提供用于注册流程验证的临时账号');
const browserPath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const results = { checks: [], consoleErrors: [], pageErrors: [], httpErrors: [], requestFailures: [] };
const check = (name, value, details = '') => {
  results.checks.push({ name, passed: Boolean(value), details });
  console.log(`${value ? 'PASS' : 'FAIL'} ${name}${details ? ` — ${details}` : ''}`);
};

(async () => {
  const browser = await chromium.launch({ executablePath: browserPath, headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
  const page = await context.newPage();
  page.on('console', (message) => { if (message.type() === 'error') results.consoleErrors.push(message.text()); });
  page.on('pageerror', (error) => results.pageErrors.push(error.message));
  page.on('response', (response) => { if (response.status() >= 400) results.httpErrors.push(`${response.status()} ${response.url()}`); });
  page.on('requestfailed', (request) => results.requestFailures.push(`${request.url()} ${request.failure()?.errorText}`));

  await page.goto(`${baseURL}/login`, { waitUntil: 'networkidle' });
  check('登录页展示醒目游客入口', await page.locator('.guest-entry').isVisible());
  await page.screenshot({ path: path.join(outputDir, 'guest-login-desktop.png'), fullPage: true });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.waitForTimeout(300);
  check('375px 登录页无横向滚动', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: path.join(outputDir, 'guest-login-mobile.png'), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });

  await page.locator('.guest-entry').click();
  await page.locator('.guest-banner').waitFor();
  check('游客直接进入首页', await page.locator('.home-dashboard').isVisible());
  check('游客没有任何登录凭证', await page.evaluate(() => !localStorage.getItem('auth_token') && !localStorage.getItem('auth_user')));
  await page.reload({ waitUntil: 'networkidle' });
  check('刷新后保持游客状态', await page.locator('.guest-banner').isVisible());
  await page.screenshot({ path: path.join(outputDir, 'guest-home-desktop.png'), fullPage: true });

  await page.getByRole('button', { name: '打卡', exact: true }).click();
  check('游客打卡不写入本地健康记录', await page.evaluate(() => localStorage.getItem('health-check-in-date') === null));
  await page.getByRole('button', { name: /开始练习/ }).click();
  await page.waitForTimeout(500);
  check('游客可使用呼吸练习', await page.getByRole('button', { name: /暂停/ }).isVisible());
  await page.getByRole('button', { name: /暂停/ }).click();

  const standardSize = await page.locator('.content').evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
  await page.locator('.font-mode-button').click();
  const largeSize = await page.locator('.content').evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
  check('大字模式明显增大正文字体', largeSize > standardSize, `${standardSize}px → ${largeSize}px`);
  await page.reload({ waitUntil: 'networkidle' });
  check('刷新后保留大字模式', await page.locator('.App--large').count() === 1);
  await page.screenshot({ path: path.join(outputDir, 'guest-large-desktop.png'), fullPage: true });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.waitForTimeout(300);
  check('375px 大字首页无横向滚动', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: path.join(outputDir, 'guest-large-mobile.png'), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });

  await page.locator('.app-sidebar').getByRole('button', { name: '健康宣教', exact: true }).click();
  await page.getByText('看得懂', { exact: false }).first().waitFor({ timeout: 20000 });
  check('游客可访问健康宣教', await page.locator('.guest-gate').count() === 0);

  await page.locator('.app-sidebar').getByRole('button', { name: '药物信息', exact: true }).click();
  await page.getByPlaceholder('请输入药物名称（如：阿司匹林）').fill('阿司匹林');
  const drugResponsePromise = page.waitForResponse((response) => response.url().includes('/api/medication/drug-info') && response.request().method() === 'GET');
  await page.getByRole('button', { name: /查\s*询/ }).click();
  const drugResponse = await drugResponsePromise;
  await page.getByText('多个品牌生产', { exact: false }).waitFor();
  check('公共药物查询返回成功', drugResponse.status() === 200);
  check('公共药物查询未携带 Token', !drugResponse.request().headers().authorization);

  for (const [navigation, title] of [
    ['AI 健康问答，登录后使用', 'AI 健康问答'],
    ['用药提醒，登录后使用', '用药提醒'],
    ['饮食管理，登录后使用', '饮食管理'],
    ['运动指导，登录后使用', '运动指导']
  ]) {
    await page.locator('.app-sidebar').getByRole('button', { name: navigation, exact: true }).click();
    await page.getByRole('heading', { name: `“${title}”需要登录后使用`, exact: true }).waitFor();
    check(`游客受限提示：${title}`, (await page.locator('#guest-gate-title').textContent()).includes(title));
    check(`受限功能不渲染个人模块：${title}`, await page.locator('.guest-gate').count() === 1);
  }
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(outputDir, 'guest-access-gate.png'), fullPage: true });
  await page.getByRole('button', { name: /返回游客首页/ }).click();
  await page.locator('.home-dashboard').waitFor();
  check('受限提示可返回游客首页', await page.locator('.home-dashboard').isVisible());

  await page.locator('.sidebar-bottom').getByRole('button', { name: /退出游客模式/ }).click();
  await page.waitForURL('**/login');
  check('游客可主动退出', await page.locator('.guest-entry').isVisible());
  check('退出后清除游客状态', await page.evaluate(() => sessionStorage.getItem('kangban_guest_mode') === null));

  await page.goto(`${baseURL}/register`, { waitUntil: 'networkidle' });
  check('注册页同样提供游客入口', await page.locator('.guest-entry').isVisible());
  await page.locator('#username').fill(username);
  await page.locator('#email').fill(`${username}@example.com`);
  await page.locator('#password').fill(password);
  await page.locator('#passwordConfirm').fill(password);
  await page.locator('button[type="submit"]').click();
  await page.locator('.home-dashboard').waitFor({ timeout: 20000 });
  check('游客可注册并进入正式账户', await page.locator('.guest-banner').count() === 0);
  check('注册后清除游客状态', await page.evaluate(() => sessionStorage.getItem('kangban_guest_mode') === null));
  check('注册后获得正式登录凭证', await page.evaluate(() => Boolean(localStorage.getItem('auth_token') && localStorage.getItem('auth_user'))));

  await page.locator('.app-sidebar').getByRole('button', { name: 'AI 健康问答', exact: true }).click();
  await page.locator('.ai-assistant-container').waitFor();
  await page.locator('.sidebar-bottom').getByRole('button', { name: /安全退出/ }).click();
  await page.waitForURL('**/login');
  await page.locator('.guest-entry').click();
  await page.locator('.home-dashboard').waitFor();
  check('从个人页面退出后进入游客仍回到首页', await page.locator('.guest-gate').count() === 0);
  await page.locator('.app-sidebar').getByRole('button', { name: 'AI 健康问答，登录后使用', exact: true }).click();
  await page.locator('#guest-gate-title').waitFor();
  await page.locator('.guest-gate').getByRole('button', { name: /登录账号/ }).click();
  await page.locator('#username').fill(username);
  await page.locator('#password').fill(password);
  await page.locator('button[type="submit"]').click();
  await page.locator('.ai-assistant-container').waitFor({ timeout: 20000 });
  check('游客可从受限说明页登录并恢复功能', await page.locator('.guest-banner').count() === 0);

  check('浏览器无 JavaScript 异常', results.pageErrors.length === 0, results.pageErrors.join('\n'));
  check('浏览器控制台无错误', results.consoleErrors.length === 0, results.consoleErrors.join('\n'));
  check('网络无 4xx / 5xx', results.httpErrors.length === 0, results.httpErrors.join('\n'));
  check('无失败网络请求', results.requestFailures.length === 0, results.requestFailures.join('\n'));
  fs.writeFileSync(path.join(outputDir, 'guest-results.json'), JSON.stringify(results, null, 2));
  await browser.close();
  if (results.checks.some((item) => !item.passed)) process.exitCode = 1;
})().catch((error) => {
  console.error(error);
  fs.writeFileSync(path.join(outputDir, 'guest-fatal.txt'), error.stack || String(error));
  process.exit(1);
});
