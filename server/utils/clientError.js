const SOURCES = new Set(['window-error', 'unhandled-rejection', 'react-error-boundary']);
const FINGERPRINT_PATTERN = /^[a-f0-9]{8,32}$/;

function cleanRoute(route) {
  const value = String(route || '/').split(/[?#]/)[0].trim();
  if (!value.startsWith('/')) return '/';
  return value.slice(0, 200);
}

// 只接受监控所需的元数据：不接收错误正文、问题、回答、音频或健康记录。
function normalizeClientError(input = {}) {
  const source = String(input.source || '');
  const name = String(input.name || 'Error').trim().slice(0, 80);
  const fingerprint = String(input.fingerprint || '').trim().toLowerCase();
  if (!SOURCES.has(source)) return { ok: false, error: 'source 不合法' };
  if (!name) return { ok: false, error: 'name 不能为空' };
  if (!FINGERPRINT_PATTERN.test(fingerprint)) return { ok: false, error: 'fingerprint 不合法' };
  return {
    ok: true,
    data: {
      source,
      name,
      fingerprint,
      route: cleanRoute(input.route),
      release: String(input.release || '').trim().slice(0, 40),
      occurredAt: Number.isFinite(Number(input.occurredAt)) ? Number(input.occurredAt) : undefined
    }
  };
}

module.exports = { normalizeClientError };
