const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');

const clientDir = path.resolve(__dirname, '..');
const projectDir = path.resolve(clientDir, '..');
const serverDir = path.join(projectDir, 'server');
const mongoDir = path.resolve(projectDir, '../mongodb');
const mongoExe = path.join(mongoDir, 'mongodb-win32-x86_64-windows-8.2.0/bin/mongod.exe');
const mongoDataDir = path.join(mongoDir, 'data');
const ownedChildren = new Set();
let shuttingDown = false;

function readOption(name, fallback) {
  const args = process.argv.slice(2);
  const inline = args.find((arg) => arg.startsWith(`--${name}=`));
  if (inline) return inline.slice(name.length + 3);
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}

const frontendPort = Number(readOption('port', '3000'));
const frontendHost = readOption('host', '0.0.0.0');
if (!Number.isInteger(frontendPort) || frontendPort < 1 || frontendPort > 65535) {
  throw new Error(`无效的前端端口：${frontendPort}`);
}

function isPortInUse(port) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    const finish = (inUse) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(inUse);
    };
    socket.setTimeout(1200);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

async function waitForPort(port, label, timeout = 30000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await isPortInUse(port)) return;
    if (shuttingDown) throw new Error(`${label}启动已中止`);
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw new Error(`${label}在 ${timeout / 1000} 秒内未能启动`);
}

function terminate(child) {
  return new Promise((resolve) => {
    if (!child || !child.pid || child.exitCode !== null || child.signalCode) {
      ownedChildren.delete(child);
      resolve();
      return;
    }
    const timer = setTimeout(resolve, 8000);
    child.once('exit', () => {
      clearTimeout(timer);
      ownedChildren.delete(child);
      resolve();
    });
    if (process.platform === 'win32') {
      const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      killer.once('error', () => {
        child.kill();
      });
      killer.once('exit', () => {
        if (child.exitCode === null && !child.signalCode) child.kill();
      });
    } else {
      child.kill('SIGTERM');
    }
  });
}

async function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  const children = Array.from(ownedChildren).reverse();
  await Promise.all(children.map(terminate));
  process.exit(exitCode);
}

function launch(command, args, options, label) {
  const child = spawn(command, args, {
    stdio: 'inherit',
    windowsHide: false,
    ...options,
  });
  ownedChildren.add(child);
  child.once('error', (error) => {
    console.error(`[${label}] 无法启动：${error.message}`);
    shutdown(1);
  });
  child.once('exit', (code, signal) => {
    ownedChildren.delete(child);
    if (!shuttingDown) {
      console.error(`[${label}] 已退出（${signal || `退出码 ${code}`}），正在关闭本次预览。`);
      shutdown(code || 1);
    }
  });
  return child;
}

async function main() {
  if (!fs.existsSync(serverDir)) throw new Error(`找不到后端目录：${serverDir}`);
  if (!fs.existsSync(mongoExe)) throw new Error(`找不到 MongoDB：${mongoExe}`);
  if (await isPortInUse(frontendPort)) {
    throw new Error(`前端端口 ${frontendPort} 已被占用，请关闭占用程序或更换端口`);
  }
  fs.mkdirSync(mongoDataDir, { recursive: true });

  if (await isPortInUse(27017)) {
    console.log('[数据库] 检测到 27017 端口已有 MongoDB，将复用且不会关闭它。');
  } else {
    console.log('[数据库] 正在启动项目内的 MongoDB…');
    launch(mongoExe, [
      '--dbpath', mongoDataDir,
      '--bind_ip', '127.0.0.1',
      '--port', '27017',
    ], { cwd: mongoDir }, '数据库');
    await waitForPort(27017, 'MongoDB', 45000);
  }

  if (await isPortInUse(5000)) {
    console.log('[后端] 检测到 5000 端口已有服务，将复用且不会关闭它。');
  } else {
    console.log('[后端] 正在启动 API 服务（端口 5000）…');
    launch(process.execPath, ['server.js'], {
      cwd: serverDir,
      env: {
        ...process.env,
        PORT: '5000',
        NODE_ENV: 'development',
        CORS_ORIGIN: `http://localhost:${frontendPort},http://127.0.0.1:${frontendPort}`,
      },
    }, '后端');
    await waitForPort(5000, '后端');
  }

  console.log(`[前端] 正在启动康伴（端口 ${frontendPort}）…`);
  launch(process.execPath, [require.resolve('react-scripts/scripts/start.js')], {
    cwd: clientDir,
    env: {
      ...process.env,
      HOST: frontendHost,
      PORT: String(frontendPort),
      BROWSER: 'none',
      REACT_APP_API_URL: 'http://localhost:5000',
      DANGEROUSLY_DISABLE_HOST_CHECK: 'true',
    },
  }, '前端');

  console.log(`\n康伴预览地址：http://localhost:${frontendPort}/`);
  console.log('关闭此前端进程时，本次启动的后端和数据库也会一起关闭。\n');
}

process.once('SIGINT', () => shutdown(0));
process.once('SIGTERM', () => shutdown(0));
process.once('SIGHUP', () => shutdown(0));

main().catch(async (error) => {
  console.error(`[启动失败] ${error.message}`);
  await shutdown(1);
});
