const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');

const outputDir = path.resolve(__dirname, '../../verification');
fs.mkdirSync(outputDir, { recursive: true });
const baseURL = process.env.PREVIEW_URL || 'http://localhost:3000';
const browserPath = process.env.PLAYWRIGHT_BROWSER_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

(async () => {
  const browser = await chromium.launch({ executablePath: browserPath, headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'zh-CN' });
  const page = await context.newPage();
  const reports = [];
  await page.route('**/api/client-errors', async (route) => {
    reports.push(JSON.parse(route.request().postData() || '{}'));
    await route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({ success: true }) });
  });

  await page.goto(`${baseURL}/login`, { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    setTimeout(() => {
      throw new Error('SMOKE_PRIVATE_ERROR_我最近血压高');
    }, 0);
  });
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    Promise.reject(new Error('SMOKE_PRIVATE_REJECTION_不要发送这段正文'));
  });
  const deadline = Date.now() + 10000;
  while (reports.length < 2 && Date.now() < deadline) {
    await page.waitForTimeout(100);
  }

  assert.ok(reports.length >= 2, `应至少收到 2 条客户端错误上报，实际 ${reports.length}`);
  for (const report of reports) {
    assert.ok(['window-error', 'unhandled-rejection', 'react-error-boundary'].includes(report.source));
    assert.match(report.fingerprint, /^[a-f0-9]{8}$/);
    assert.equal(report.route, '/login');
    assert.equal(Object.prototype.hasOwnProperty.call(report, 'message'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(report, 'stack'), false);
    assert.equal(JSON.stringify(report).includes('SMOKE_PRIVATE'), false);
    assert.equal(JSON.stringify(report).includes('血压高'), false);
  }
  fs.writeFileSync(path.join(outputDir, 'client-error-reports.json'), JSON.stringify(reports, null, 2));
  console.log(`PASS 客户端错误上报 ${reports.length} 条：只发送分组元数据，未发送错误正文、问题或健康内容`);
  await browser.close();
})().catch((error) => {
  console.error(error);
  fs.writeFileSync(path.join(outputDir, 'error-reporting-fatal.txt'), error.stack || String(error));
  process.exit(1);
});
