// 轻量结构化日志：只输出事件元数据，不输出请求体、用户问题、转写或回答正文。
function logEvent(level, event, fields = {}) {
  const payload = {
    timestamp: new Date().toISOString(),
    level,
    event,
    ...fields
  };
  const line = JSON.stringify(payload);
  if (level === 'error') {
    console.error(line);
    return;
  }
  if (level === 'warn') {
    console.warn(line);
    return;
  }
  console.log(line);
}

module.exports = { logEvent };
