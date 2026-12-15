#!/usr/bin/env node
/**
 * 兼容入口：等价于从项目根目录执行 npm run dev。
 * 统一由 client/scripts/dev.js 负责 Vite、后端、MongoDB 检测和恢复。
 * 用法：node quick-start.js [--port 3000] [--api-port 5000] [--seed]
 */
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const args = process.argv.slice(2);
const shouldSeed = args.includes('--seed');
const serverDir = path.join(__dirname, 'server');
const clientDir = path.join(__dirname, 'client');
const devScript = path.join(clientDir, 'scripts', 'dev.js');

console.log('提示：quick-start.js 为兼容入口；推荐直接执行 npm run dev。\n');

if (!fs.existsSync(devScript)) {
  console.error('❌ 找不到 client/scripts/dev.js，请确认项目完整。');
  process.exit(1);
}

if (shouldSeed) {
  const seedScript = path.join(serverDir, 'scripts', 'seedDrugData.js');
  if (fs.existsSync(seedScript)) {
    console.log('正在执行药物数据初始化（需要 MongoDB 已运行）…');
    const seed = spawnSync(process.execPath, [seedScript], { cwd: serverDir, stdio: 'inherit' });
    if (seed.status !== 0) console.warn('药物数据初始化失败，后续仍将继续启动。');
  } else {
    console.warn('未找到 server/scripts/seedDrugData.js，跳过初始化。');
  }
}

const forwarded = args.filter((arg) => arg !== '--seed');
const child = spawn(process.execPath, [devScript, ...forwarded], {
  cwd: __dirname,
  stdio: 'inherit'
});

child.once('error', (error) => {
  console.error('❌ 启动失败:', error.message);
  process.exit(1);
});
child.once('exit', (code, signal) => {
  if (signal) process.exit(1);
  process.exit(code ?? 0);
});
