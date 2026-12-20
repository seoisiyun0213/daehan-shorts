export async function api(path, { method = 'GET', body, headers = {} } = {}) {
  let res;
  try {
    res = await fetch(path, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    throw new Error(`서버에 연결하지 못했습니다: ${err?.message || err}`);
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* JSON 아님 */
  }
  if (!res.ok) {
    const err = new Error(data?.error || `요청 실패 (HTTP ${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

/** 화면 표시용 이미지 주소 — 네이버 이미지는 서버 프록시를 거친다 */
export function displayImageUrl(url) {
  const s = String(url || '').trim();
  if (!s) return '';
  if (s.startsWith('/api/') || s.startsWith('data:') || s.startsWith('blob:')) return s;
  if (/^https?:\/\//i.test(s)) {
    try {
      const host = new URL(s).hostname.toLowerCase();
      if (/(^|\.)(pstatic\.net|naver\.net|naver\.com)$/.test(host)) {
        return `/api/proxy-image?url=${encodeURIComponent(s)}`;
      }
    } catch {
      /* ignore */
    }
    return s;
  }
  return s;
}

export function formatSec(sec) {
  const s = Number(sec) || 0;
  if (s < 60) return `${s.toFixed(1).replace(/\.0$/, '')}초`;
  const m = Math.floor(s / 60);
  const r = Math.round(s % 60);
  return `${m}분 ${r}초`;
}

export function formatBytes(n) {
  const b = Number(n) || 0;
  if (b < 1024) return `${b}B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)}KB`;
  return `${(b / 1024 / 1024).toFixed(1)}MB`;
}

export async function copyText(text) {
  const value = String(text ?? '');
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    /* fallback */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = value;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    return true;
  } catch {
    return false;
  }
}

export function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('파일을 읽지 못했습니다.'));
    reader.readAsDataURL(file);
  });
}

export function newId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `id_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}
