// 임시 파일 저장소 — 업로드 사진 / TTS 오디오 / 완성 MP4 를 디스크에 보관하고
// TTL 이 지나면 자동으로 정리한다. (Render 무료 서버의 메모리·디스크를 아끼려고
// 큰 데이터는 메모리에 들고 있지 않는다.)
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

export const DATA_DIR = process.env.DATA_DIR || path.join(os.tmpdir(), 'daehan-shorts');
export const DIRS = {
  files: path.join(DATA_DIR, 'files'),
  audio: path.join(DATA_DIR, 'audio'),
  videos: path.join(DATA_DIR, 'videos'),
  jobs: path.join(DATA_DIR, 'jobs'),
  tmp: path.join(DATA_DIR, 'tmp'),
};
for (const dir of Object.values(DIRS)) fs.mkdirSync(dir, { recursive: true });

/** id -> { id, kind, mime, ext, filePath, size, createdAt, meta } */
const registry = new Map();

const TTL_MS = {
  files: 6 * 60 * 60 * 1000,
  audio: 6 * 60 * 60 * 1000,
  videos: 6 * 60 * 60 * 1000,
};

const EXT_BY_MIME = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/bmp': '.bmp',
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/wav': '.wav',
  'video/mp4': '.mp4',
};

export function extFor(mime, fallback = '.bin') {
  return EXT_BY_MIME[String(mime || '').toLowerCase()] || fallback;
}

export function newId(prefix = 'f') {
  return `${prefix}_${crypto.randomBytes(9).toString('base64url')}`;
}

export function dirFor(kind) {
  if (kind === 'files') return DIRS.files;
  if (kind === 'audio') return DIRS.audio;
  if (kind === 'videos') return DIRS.videos;
  if (kind === 'jobs') return DIRS.jobs;
  return DIRS.tmp;
}

export function saveBuffer(kind, buffer, mime, extra = {}) {
  const id = extra.id || newId(kind === 'files' ? 'img' : kind === 'audio' ? 'aud' : 'vid');
  const ext = extra.ext || extFor(mime);
  const filePath = path.join(dirFor(kind), `${id}${ext}`);
  fs.writeFileSync(filePath, buffer);
  const entry = {
    id,
    kind,
    mime: mime || 'application/octet-stream',
    ext,
    filePath,
    size: buffer.length,
    createdAt: Date.now(),
    meta: extra.meta || {},
  };
  registry.set(id, entry);
  return entry;
}

export function saveFromPath(kind, srcPath, mime, extra = {}) {
  const id = extra.id || newId(kind === 'files' ? 'img' : kind === 'audio' ? 'aud' : 'vid');
  const ext = extra.ext || extFor(mime, path.extname(srcPath) || '.bin');
  const filePath = path.join(dirFor(kind), `${id}${ext}`);
  if (extra.move) fs.renameSync(srcPath, filePath);
  else fs.copyFileSync(srcPath, filePath);
  const stat = fs.statSync(filePath);
  const entry = {
    id,
    kind,
    mime: mime || 'application/octet-stream',
    ext,
    filePath,
    size: stat.size,
    createdAt: Date.now(),
    meta: extra.meta || {},
  };
  registry.set(id, entry);
  return entry;
}

export function getEntry(id) {
  if (!id) return null;
  const entry = registry.get(String(id));
  if (!entry) return null;
  if (!fs.existsSync(entry.filePath)) {
    registry.delete(String(id));
    return null;
  }
  return entry;
}

export function updateMeta(id, patch) {
  const entry = getEntry(id);
  if (!entry) return null;
  entry.meta = { ...entry.meta, ...patch };
  return entry;
}

export function deleteEntry(id) {
  const entry = registry.get(String(id));
  if (!entry) return false;
  try {
    fs.rmSync(entry.filePath, { force: true });
  } catch {
    /* ignore */
  }
  registry.delete(String(id));
  return true;
}

export function cleanupExpired(now = Date.now()) {
  for (const [id, entry] of registry) {
    const ttl = TTL_MS[entry.kind] ?? TTL_MS.files;
    if (now - entry.createdAt > ttl) {
      try {
        fs.rmSync(entry.filePath, { force: true });
      } catch {
        /* ignore */
      }
      registry.delete(id);
    }
  }
  // 작업 임시 폴더가 남아 있으면 정리
  try {
    for (const name of fs.readdirSync(DIRS.tmp)) {
      const p = path.join(DIRS.tmp, name);
      const stat = fs.statSync(p);
      if (now - stat.mtimeMs > 2 * 60 * 60 * 1000) fs.rmSync(p, { recursive: true, force: true });
    }
  } catch {
    /* ignore */
  }
}

const timer = setInterval(() => cleanupExpired(), 20 * 60 * 1000);
if (typeof timer.unref === 'function') timer.unref();

export function storeStats() {
  return { dataDir: DATA_DIR, items: registry.size };
}
