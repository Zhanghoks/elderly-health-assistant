// 匿名问答日志（上周幻灯片第 2 页“下周计划”：推进匿名日志采集）。
// 每次问答只记录风险等级、模式、生成来源、来源条数、分阶段耗时和结果，
// 不记录问题、回答、用户、会话、IP 或 requestId，因此不能回溯到某个人或某句话。
// 日志按行追加到 JSONL 文件，写失败不影响问答本身。
// 设置 ANONYMOUS_QA_LOG=off 可关闭；ANONYMOUS_QA_LOG_PATH 可改存放位置。

const fs = require('fs');
const path = require('path');

const DEFAULT_PATH = path.join(__dirname, '../logs/anonymous-qa.jsonl');
const RISK_LEVELS = new Set(['normal', 'high', 'emergency']);
const OUTCOMES = new Set(['answered', 'error']);
const TIMING_KEYS = ['riskMs', 'retrievalMs', 'generationMs', 'safetyMs', 'persistenceMs', 'serverTotalMs'];

function logPath() {
  return process.env.ANONYMOUS_QA_LOG_PATH || DEFAULT_PATH;
}

function isEnabled() {
  return String(process.env.ANONYMOUS_QA_LOG || '').toLowerCase() !== 'off';
}

function safeToken(value, max = 40) {
  const text = String(value ?? '');
  return /^[A-Za-z0-9_.:-]+$/.test(text) && text.length <= max ? text : 'unknown';
}

function buildAnonymousRecord(input = {}, now = new Date()) {
  const timing = {};
  for (const key of TIMING_KEYS) {
    const value = Number(input.timing?.[key]);
    if (Number.isFinite(value) && value >= 0) timing[key] = Math.round(value * 10) / 10;
  }
  const sourceCount = Number(input.sourceCount);
  return {
    timestamp: now.toISOString(),
    outcome: OUTCOMES.has(input.outcome) ? input.outcome : 'answered',
    riskLevel: RISK_LEVELS.has(input.riskLevel) ? input.riskLevel : 'unknown',
    responseType: safeToken(input.responseType),
    mode: safeToken(input.mode),
    generationProvider: safeToken(input.generationProvider),
    sourceCount: Number.isInteger(sourceCount) && sourceCount >= 0 ? sourceCount : 0,
    timing
  };
}

async function recordAnonymousQa(input) {
  if (!isEnabled()) return false;
  try {
    const file = logPath();
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    await fs.promises.appendFile(file, JSON.stringify(buildAnonymousRecord(input)) + '\n');
    return true;
  } catch (error) {
    console.warn('匿名问答日志写入失败:', error.message);
    return false;
  }
}

module.exports = { buildAnonymousRecord, recordAnonymousQa, logPath, isEnabled, TIMING_KEYS };
