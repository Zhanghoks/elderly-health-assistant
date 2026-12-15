import request from '../api/request';

const recentReports = new Map();
const CHUNK_RECOVERY_KEY = 'kangban_chunk_recovery_at';
const CHUNK_RECOVERY_COOLDOWN_MS = 30 * 1000;

function fingerprintOf(text) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function isChunkLoadError(error) {
  const message = String(error?.message || error || '');
  return /Failed to fetch dynamically imported module|Loading chunk|Importing a module script failed|error loading dynamically imported module/i.test(message);
}

export function recoverFromChunkLoadError() {
  try {
    const lastAttempt = Number(window.sessionStorage.getItem(CHUNK_RECOVERY_KEY) || 0);
    if (Date.now() - lastAttempt < CHUNK_RECOVERY_COOLDOWN_MS) return false;
    window.sessionStorage.setItem(CHUNK_RECOVERY_KEY, String(Date.now()));
  } catch (error) {
    return false;
  }
  window.location.reload();
  return true;
}

// 只上报可分组的最小元数据：不发送问题、回答、音频、错误正文和用户输入。
export function reportClientError({ source, error, route }) {
  if (typeof window === 'undefined') return;
  if (import.meta.env.MODE === 'test') return;
  const name = String(error?.name || 'Error').slice(0, 80);
  const message = String(error?.message || error || '').slice(0, 1000);
  const safeRoute = String(route || window.location.pathname || '/').split(/[?#]/)[0].slice(0, 200);
  const fingerprint = fingerprintOf(`${source}|${name}|${message}|${safeRoute}`);
  const now = Date.now();
  const last = recentReports.get(fingerprint) || 0;
  if (now - last < 10000) return;
  recentReports.set(fingerprint, now);
  if (recentReports.size > 80) {
    for (const [key, timestamp] of recentReports) {
      if (now - timestamp > 60000) recentReports.delete(key);
    }
  }
  request.post('/api/client-errors', {
    source,
    name,
    fingerprint,
    route: safeRoute,
    release: import.meta.env.VITE_RELEASE || import.meta.env.MODE || 'unknown',
    occurredAt: now
  }, { timeout: 4000 }).catch(() => {});
}
