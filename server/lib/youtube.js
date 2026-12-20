// 유튜브 쇼츠 업로드 (Google OAuth + YouTube Data API v3)
// 환경변수 GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / YOUTUBE_REDIRECT_URI 가
// 설정된 경우에만 동작한다. 설정이 없으면 UI 에서 제목·설명 복사 + YouTube Studio 열기로 안내한다.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR, getEntry } from './store.js';
import { HttpError } from './errors.js';

const TOKEN_PATH = path.join(DATA_DIR, 'youtube-tokens.json');
const SCOPES = ['https://www.googleapis.com/auth/youtube.upload'];
const states = new Map(); // state -> createdAt

function env() {
  return {
    clientId: process.env.GOOGLE_CLIENT_ID || '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
    redirectUri: process.env.YOUTUBE_REDIRECT_URI || `${process.env.PUBLIC_URL || 'http://localhost:3000'}/api/youtube/callback`,
  };
}

export function youtubeConfigured() {
  const e = env();
  return Boolean(e.clientId && e.clientSecret);
}

function loadTokens() {
  try {
    if (fs.existsSync(TOKEN_PATH)) return JSON.parse(fs.readFileSync(TOKEN_PATH, 'utf8'));
  } catch {
    /* ignore */
  }
  return null;
}

function saveTokens(tokens) {
  try {
    fs.writeFileSync(TOKEN_PATH, JSON.stringify(tokens, null, 2), { mode: 0o600 });
  } catch {
    /* ignore */
  }
}

export function youtubeStatus() {
  const e = env();
  const tokens = loadTokens();
  return {
    ok: true,
    configured: Boolean(e.clientId && e.clientSecret),
    connected: Boolean(tokens?.refresh_token || tokens?.access_token),
    hasRefreshToken: Boolean(tokens?.refresh_token),
    redirectUri: e.redirectUri,
    scope: SCOPES[0],
  };
}

export function buildAuthUrl() {
  const e = env();
  if (!e.clientId || !e.clientSecret) {
    throw new HttpError(400, 'YouTube OAuth 가 설정되지 않았습니다. Render 환경변수에 GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET 을 추가해 주세요.');
  }
  const state = crypto.randomBytes(16).toString('hex');
  states.set(state, Date.now());
  // 오래된 state 정리
  for (const [s, t] of states) if (Date.now() - t > 15 * 60 * 1000) states.delete(s);
  const params = new URLSearchParams({
    client_id: e.clientId,
    redirect_uri: e.redirectUri,
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    include_granted_scopes: 'true',
    prompt: 'consent',
    state,
  });
  return { ok: true, url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`, state };
}

export async function handleOAuthCallback({ code, state, error }) {
  if (error) throw new HttpError(400, `Google 인증이 취소되었습니다: ${error}`);
  if (!code) throw new HttpError(400, '인증 코드가 없습니다.');
  if (!state || !states.has(state)) throw new HttpError(400, 'OAuth 상태 값이 유효하지 않습니다. 다시 시도해 주세요.');
  states.delete(state);
  const e = env();
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: e.clientId,
      client_secret: e.clientSecret,
      redirect_uri: e.redirectUri,
      grant_type: 'authorization_code',
    }).toString(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new HttpError(400, `Google 토큰 교환 실패: ${data.error_description || data.error || res.status}`);
  }
  saveTokens({
    access_token: data.access_token,
    refresh_token: data.refresh_token || loadTokens()?.refresh_token || null,
    expires_at: Date.now() + (Number(data.expires_in) || 3600) * 1000,
    scope: data.scope || SCOPES[0],
    token_type: data.token_type || 'Bearer',
  });
  return { ok: true };
}

async function getAccessToken() {
  const tokens = loadTokens();
  if (!tokens) throw new HttpError(401, 'YouTube 계정이 연결되어 있지 않습니다. 먼저 "YouTube 계정 연결"을 눌러 주세요.');
  if (tokens.access_token && tokens.expires_at && tokens.expires_at > Date.now() + 60 * 1000) return tokens.access_token;
  if (!tokens.refresh_token) throw new HttpError(401, 'YouTube 토큰이 만료되었습니다. 다시 연결해 주세요.');
  const e = env();
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: e.clientId,
      client_secret: e.clientSecret,
      refresh_token: tokens.refresh_token,
      grant_type: 'refresh_token',
    }).toString(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new HttpError(401, `YouTube 토큰 갱신 실패: ${data.error_description || data.error || res.status} — 다시 연결해 주세요.`);
  }
  const next = {
    ...tokens,
    access_token: data.access_token,
    expires_at: Date.now() + (Number(data.expires_in) || 3600) * 1000,
    refresh_token: data.refresh_token || tokens.refresh_token,
  };
  saveTokens(next);
  return next.access_token;
}

const ALLOWED_PRIVACY = ['private', 'unlisted', 'public'];

export async function uploadToYouTube({ jobId, title, description = '', tags = [], privacyStatus = 'private', publishAt = null, categoryId = '22' }) {
  if (!youtubeConfigured()) {
    throw new HttpError(400, 'YouTube 업로드용 Google OAuth 가 설정되지 않았습니다. 환경변수 GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET 을 설정하거나, 제목·설명을 복사해 YouTube Studio 에서 업로드해 주세요.');
  }
  const entry = getEntry(jobId);
  if (!entry || entry.kind !== 'videos') throw new HttpError(404, '렌더링된 MP4 영상을 찾지 못했습니다. 먼저 영상을 렌더링해 주세요.');
  if (!title || !String(title).trim()) throw new HttpError(400, '유튜브 제목을 입력해 주세요.');
  const privacy = ALLOWED_PRIVACY.includes(privacyStatus) ? privacyStatus : 'private';
  const status = { privacyStatus: privacy, selfDeclaredMadeForKids: false };
  if (publishAt) {
    const when = new Date(publishAt);
    if (Number.isNaN(when.getTime())) throw new HttpError(400, '예약 시간 형식이 올바르지 않습니다.');
    if (when.getTime() < Date.now() + 60 * 1000) throw new HttpError(400, '예약 시간은 현재보다 뒤여야 합니다.');
    status.privacyStatus = 'private';
    status.publishAt = when.toISOString();
  }
  const token = await getAccessToken();
  const videoBuffer = fs.readFileSync(entry.filePath);
  const snippet = {
    title: String(title).trim().slice(0, 100),
    description: String(description || '').slice(0, 4900),
    tags: (Array.isArray(tags) ? tags : []).map((t) => String(t).replace(/^#/, '')).filter(Boolean).slice(0, 15),
    categoryId: String(categoryId || '22'),
  };

  // 1) 업로드 세션 시작 (resumable)
  const initRes = await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': 'video/mp4',
      'X-Upload-Content-Length': String(videoBuffer.length),
    },
    body: JSON.stringify({ snippet, status }),
  });
  if (!initRes.ok) {
    const msg = await initRes.text().catch(() => '');
    throw new HttpError(initRes.status, `YouTube 업로드 세션 생성 실패: ${msg.slice(0, 300)}`);
  }
  const uploadUrl = initRes.headers.get('location');
  if (!uploadUrl) throw new HttpError(502, 'YouTube 업로드 주소를 받지 못했습니다.');

  // 2) 영상 본문 업로드
  const putRes = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': 'video/mp4',
      'Content-Length': String(videoBuffer.length),
    },
    body: videoBuffer,
  });
  const putData = await putRes.json().catch(() => ({}));
  if (!putRes.ok || !putData.id) {
    const msg = putData?.error?.message || JSON.stringify(putData).slice(0, 300) || `HTTP ${putRes.status}`;
    throw new HttpError(putRes.status, `YouTube 업로드 실패: ${msg}`);
  }
  return {
    ok: true,
    videoId: putData.id,
    url: `https://www.youtube.com/shorts/${putData.id}`,
    studioUrl: `https://studio.youtube.com/video/${putData.id}/edit`,
    privacyStatus: putData.status?.privacyStatus || status.privacyStatus,
    publishAt: putData.status?.publishAt || status.publishAt || null,
    title: putData.snippet?.title || snippet.title,
  };
}

export function disconnectYouTube() {
  try {
    fs.rmSync(TOKEN_PATH, { force: true });
  } catch {
    /* ignore */
  }
  return { ok: true };
}
