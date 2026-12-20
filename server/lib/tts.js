// 무료 한국어 AI 성우 TTS
// 1순위 (✨ Gemini AI 성우): Google Gemini TTS — 스튜디오급 자연스러운 한국어 음성 (서버 GEMINI_API_KEY)
//   - gemini-3.8-flash-tts → gemini-3.8-flash-lite-tts → gemini-3.1-flash-tts-preview → gemini-2.5-flash-preview-tts 순 자동 폴백
//   - 실패·한도 초과 시 같은 성별의 기본 무료 성우(선희/인준)로 자동 폴백
// 2순위 (⚡ 기본 무료 성우): msedge-tts 한국어 전용 신경망(선희·인준·현수) — 키 없이 바로 사용
// 3순위: Google 번역 TTS — Edge TTS 가 막혔을 때 자동 폴백
// Gemini 가 돌려주는 WAV/raw L16 PCM(24kHz·모노·16bit)은 ffmpeg-static 으로 깔끔한 MP3(-ar 24000 -ac 1 -b:a 128k)로 변환해
// 기존 미리듣기·씬 길이 측정·MP4 렌더링 파이프라인과 100% 호환되게 한다.
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { parseBuffer } from 'music-metadata';
import ffmpegStatic from 'ffmpeg-static';
import { HttpError } from './errors.js';
import { DIRS, getEntry, saveBuffer } from './store.js';

// ── ✨ Gemini AI 성우 (자연스러운 스튜디오 톤, 8명) ─────────────────────────
// 실제 Gemini TTS(3.8 Flash / 3.8 Flash-Lite)로 한국어 샘플을 합성해 발음·전달력을 확인한
// 한국어 전용 스튜디오 성우(Extended Voice Library, 서울 표준어) 8명만 등록한다.
// - apiVoice: Gemini API 에 넘기는 voiceName
// - prebuiltFallback: 구형 TTS 모델(3.1/2.5)은 30개 기본(prebuilt) 음성만 지원하므로 폴백용 음성
// - edgeFallback: Gemini 전체 실패·한도 초과 시 자동으로 대신 읽는 기본 무료 성우
export const GEMINI_VOICES = [
  {
    id: 'gemini-ko-kr-commercial-12',
    provider: 'gemini',
    group: 'gemini',
    apiVoice: 'ko-kr-commercial-12',
    prebuiltFallback: 'Kore',
    edgeFallback: 'ko-KR-SunHiNeural',
    name: '하은',
    gender: '여성',
    desc: '발랄한 쇼츠 크리에이터 · 밝고 경쾌한 20대 여성 톤',
    tone: '밝고 경쾌한 쇼츠 여성',
    lang: 'ko-KR',
    badge: '추천',
  },
  {
    id: 'gemini-ko-kr-podcaster-1',
    provider: 'gemini',
    group: 'gemini',
    apiVoice: 'ko-kr-podcaster-1',
    prebuiltFallback: 'Kore',
    edgeFallback: 'ko-KR-SunHiNeural',
    name: '지민',
    gender: '여성',
    desc: '또렷한 아나운서형 여성 · 정보 전달에 신뢰감 있어요',
    tone: '또렷한 아나운서형 여성',
    lang: 'ko-KR',
  },
  {
    id: 'gemini-ko-kr-storyteller-4',
    provider: 'gemini',
    group: 'gemini',
    apiVoice: 'ko-kr-storyteller-4',
    prebuiltFallback: 'Kore',
    edgeFallback: 'ko-KR-SunHiNeural',
    name: '서윤',
    gender: '여성',
    desc: '따뜻한 스토리텔링 여성 · 차분하고 감성적인 톤',
    tone: '따뜻한 스토리텔링 여성',
    lang: 'ko-KR',
  },
  {
    id: 'gemini-ko-kr-training-3',
    provider: 'gemini',
    group: 'gemini',
    apiVoice: 'ko-kr-training-3',
    prebuiltFallback: 'Kore',
    edgeFallback: 'ko-KR-SunHiNeural',
    name: '유나',
    gender: '여성',
    desc: '에너지 넘치는 친근한 여성 · 활기찬 설명 톤',
    tone: '활기찬 친근한 여성',
    lang: 'ko-KR',
  },
  {
    id: 'gemini-ko-kr-storyteller-8',
    provider: 'gemini',
    group: 'gemini',
    apiVoice: 'ko-kr-storyteller-8',
    prebuiltFallback: 'Puck',
    edgeFallback: 'ko-KR-InJoonNeural',
    name: '민준',
    gender: '남성',
    desc: '밝고 경쾌한 30대 남성 · 친근한 쇼츠 톤',
    tone: '밝고 경쾌한 청년 남성',
    lang: 'ko-KR',
  },
  {
    id: 'gemini-ko-kr-podcaster-8',
    provider: 'gemini',
    group: 'gemini',
    apiVoice: 'ko-kr-podcaster-8',
    prebuiltFallback: 'Charon',
    edgeFallback: 'ko-KR-InJoonNeural',
    name: '도윤',
    gender: '남성',
    desc: '신뢰감 있는 정보형 남성 · 또렷하고 편안한 톤',
    tone: '신뢰감 있는 정보형 남성',
    lang: 'ko-KR',
  },
  {
    id: 'gemini-ko-kr-commercial-10',
    provider: 'gemini',
    group: 'gemini',
    apiVoice: 'ko-kr-commercial-10',
    prebuiltFallback: 'Puck',
    edgeFallback: 'ko-KR-InJoonNeural',
    name: '재민',
    gender: '남성',
    desc: '따뜻한 20대 남성 · 부드럽고 편안한 톤',
    tone: '따뜻한 20대 남성',
    lang: 'ko-KR',
  },
  {
    id: 'gemini-ko-kr-training-4',
    provider: 'gemini',
    group: 'gemini',
    apiVoice: 'ko-kr-training-4',
    prebuiltFallback: 'Charon',
    edgeFallback: 'ko-KR-InJoonNeural',
    name: '성훈',
    gender: '남성',
    desc: '중저음 신뢰형 남성 · 차분한 설명 톤',
    tone: '중저음 신뢰형 남성',
    lang: 'ko-KR',
  },
];

// ── ⚡ 기본 무료 성우 (키 없이 바로 사용, 한국어 전용 3명) ────────────────
// ※ 한국어 억양이 섞이던 en-US 멀티링구얼 5명(아바·엠마·앤드루·브라이언·윌리엄)은
//   목록에서 제외하고, 예전에 저장된 성우 ID 는 아래 VOICE_ALIASES 로 선희·인준에 연결한다.
export const EDGE_VOICES = [
  {
    id: 'ko-KR-SunHiNeural',
    provider: 'msedge-tts',
    group: 'edge',
    name: '선희',
    gender: '여성',
    desc: '밝고 또렷한 여성 · 시선을 끄는 훅에 잘 어울려요',
    tone: '밝고 또렷한 여성',
    lang: 'ko-KR',
    badge: '추천',
  },
  {
    id: 'ko-KR-InJoonNeural',
    provider: 'msedge-tts',
    group: 'edge',
    name: '인준',
    gender: '남성',
    desc: '신뢰감 있는 뉴스 남성 · 현장·설명형 콘텐츠에 좋아요',
    tone: '신뢰감 있는 뉴스 남성',
    lang: 'ko-KR',
  },
  {
    id: 'ko-KR-HyunsuMultilingualNeural',
    provider: 'msedge-tts',
    group: 'edge',
    name: '현수',
    gender: '남성',
    desc: '차분한 설명형 남성 · 정보 전달에 안정적이에요',
    tone: '차분한 설명형 남성',
    lang: 'ko-KR',
  },
];

export const VOICES = [...GEMINI_VOICES, ...EDGE_VOICES];

// 미리듣기(샘플 재생) 대사
const PREVIEW_TEXT = '안녕하세요, 오늘 꼭 알아두셔야 할 핵심 포인트만 쏙쏙 정리해 드릴게요!';

// 키 없이 바로 쓰는 기본 성우(Edge) / Gemini 키가 연결됐을 때의 기본 성우
export const DEFAULT_VOICE = 'ko-KR-SunHiNeural';
export const GEMINI_DEFAULT_VOICE = GEMINI_VOICES[0].id;

export function defaultVoiceId(geminiAvailable = Boolean(process.env.GEMINI_API_KEY)) {
  return geminiAvailable ? GEMINI_DEFAULT_VOICE : DEFAULT_VOICE;
}

// 예전에 저장됐거나 외부에서 넘어온 음성 ID 별칭
const VOICE_ALIASES = {
  'ko-KR-HyunsuNeural': 'ko-KR-HyunsuMultilingualNeural',
  // 목록에서 제거한 멀티링구얼 성우 → 가장 비슷한 한국어 전용 기본 성우로 연결
  'en-US-AvaMultilingualNeural': 'ko-KR-SunHiNeural',
  'en-US-EmmaMultilingualNeural': 'ko-KR-SunHiNeural',
  'en-US-AndrewMultilingualNeural': 'ko-KR-InJoonNeural',
  'en-US-BrianMultilingualNeural': 'ko-KR-InJoonNeural',
  'en-AU-WilliamMultilingualNeural': 'ko-KR-InJoonNeural',
};

function findVoice(id) {
  return VOICES.find((v) => v.id === id) || null;
}

export function resolveVoiceId(voice, { geminiAvailable = Boolean(process.env.GEMINI_API_KEY) } = {}) {
  if (!voice) return defaultVoiceId(geminiAvailable);
  const raw = String(voice).trim();
  if (VOICE_ALIASES[raw]) return VOICE_ALIASES[raw];
  const direct = findVoice(raw);
  if (direct) return direct.id;
  const lower = raw.toLowerCase();
  const byId = VOICES.find((v) => v.id.toLowerCase() === lower);
  if (byId) return byId.id;
  // Gemini API voiceName(예: ko-kr-podcaster-1)이나 한국어 이름으로도 고를 수 있게
  const byApi = GEMINI_VOICES.find((v) => v.apiVoice.toLowerCase() === lower);
  if (byApi) return byApi.id;
  const byName = VOICES.find((v) => v.name === raw);
  if (byName) return byName.id;
  return defaultVoiceId(geminiAvailable);
}

// 화면·API 에 내보내는 공개 성우 정보 (내부 폴백 필드는 숨긴다)
export function publicVoices() {
  return VOICES.map((v) => ({
    id: v.id,
    name: v.name,
    gender: v.gender,
    desc: v.desc,
    tone: v.tone,
    lang: v.lang,
    provider: v.provider,
    group: v.group,
    ...(v.badge ? { badge: v.badge } : {}),
  }));
}

// ── Gemini TTS 모델 우선순위 ───────────────────────────────────────────────
// 3.8 Flash(스튜디오급 최상위) → 3.8 Flash-Lite → 3.1 Flash TTS(preview) → 2.5 Flash TTS(preview)
export const GEMINI_TTS_MODELS = [
  'gemini-3.8-flash-tts',
  'gemini-3.8-flash-lite-tts',
  'gemini-3.1-flash-tts-preview',
  'gemini-2.5-flash-preview-tts',
];

export function geminiTtsModelOrder() {
  const env = String(process.env.GEMINI_TTS_MODELS || process.env.GEMINI_TTS_MODEL || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return [...new Set([...env, ...GEMINI_TTS_MODELS])];
}

// 한국어 쇼츠 크리에이터처럼 밝고 또렷하게 읽도록 하는 스타일 지시 (3.8 TTS 의 turn-level speech_metadata.style)
export const GEMINI_TTS_STYLE =
  '밝고 또렷하고 친근하게, 한국 유튜브 쇼츠 크리에이터가 시청자에게 말 걸듯 자연스럽고 생동감 있게 읽어 주세요. 딱딱한 낭독조나 과장된 뉴스 앵커 톤은 피하고, 문장 사이 호흡은 자연스럽게 이어 주세요.';

function buildGeminiStyle(rateNum) {
  let s = GEMINI_TTS_STYLE;
  if (rateNum >= 1.15) s += ' 말하는 속도는 평소보다 조금 빠르게 해 주세요.';
  else if (rateNum <= 0.85) s += ' 말하는 속도는 평소보다 조금 천천히 해 주세요.';
  return s;
}

// ── 공통 유틸 ──────────────────────────────────────────────────────────────
function xmlEscape(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function cleanForSpeech(text) {
  return String(text || '')
    .replace(/\u200b/g, '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ')
    // 성우가 어색하게 읽는 이모지·해시태그·마크다운 기호·괄호는 제거
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/#[^\s#]+/g, ' ')
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, ' ')
    .replace(/[\[\]{}()<>「」『』【】]/g, ' ')
    .replace(/[*_`~^|<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function shortErr(err) {
  return String(err?.message || err || '오류')
    .replace(/\s+/g, ' ')
    .slice(0, 120);
}

async function measureDuration(buffer) {
  try {
    const meta = await parseBuffer(buffer, { mimeType: 'audio/mpeg' }, { duration: true });
    const d = meta?.format?.duration;
    if (Number.isFinite(d) && d > 0) return Math.round(d * 100) / 100;
  } catch {
    /* fall through */
  }
  return null;
}

// ── Gemini TTS 호출 ────────────────────────────────────────────────────────
function geminiBase() {
  return (process.env.GEMINI_API_BASE || 'https://generativelanguage.googleapis.com').replace(/\/$/, '');
}

function geminiErrorFrom(res, raw, data) {
  const apiMsg = data?.error?.message || raw.slice(0, 200) || `HTTP ${res.status}`;
  const err = new Error(apiMsg);
  err.status = res.status;
  return err;
}

function isPrebuiltGeminiVoice(voiceName) {
  return /^[A-Z][A-Za-z]+$/.test(String(voiceName || ''));
}

function pickAudioFromInteractions(data) {
  for (const step of data?.steps || []) {
    for (const c of step?.content || []) {
      const b64 = c?.data || c?.inline_data?.data || c?.inlineData?.data;
      const mime = c?.mime_type || c?.mimeType || c?.inline_data?.mime_type || c?.inlineData?.mimeType;
      if (typeof b64 === 'string' && b64.length > 100) {
        return { buffer: Buffer.from(b64, 'base64'), mime: mime || 'audio/wav' };
      }
    }
  }
  return null;
}

async function geminiTtsInteractions({ model, apiVoice, text, style, apiKey, timeoutMs = 45000 }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${geminiBase()}/v1beta/interactions`, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        model,
        input: [
          {
            type: 'user_input',
            content: [{ type: 'text', text, annotations: [{ type: 'speech_metadata', style }] }],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: { speech_config: [{ voice: apiVoice }] },
      }),
    });
    const raw = await res.text();
    let data = null;
    try {
      data = JSON.parse(raw);
    } catch {
      /* ignore */
    }
    if (!res.ok) throw geminiErrorFrom(res, raw, data);
    const audio = pickAudioFromInteractions(data);
    if (!audio) throw new Error('Gemini TTS 응답에 오디오가 없습니다.');
    return audio;
  } finally {
    clearTimeout(timer);
  }
}

async function geminiTtsGenerateContent({ model, apiVoice, text, apiKey, timeoutMs = 45000 }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${geminiBase()}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: apiVoice } } },
        },
      }),
    });
    const raw = await res.text();
    let data = null;
    try {
      data = JSON.parse(raw);
    } catch {
      /* ignore */
    }
    if (!res.ok) throw geminiErrorFrom(res, raw, data);
    if (data?.promptFeedback?.blockReason) throw new Error(`안전 필터 차단: ${data.promptFeedback.blockReason}`);
    const parts = data?.candidates?.[0]?.content?.parts || [];
    for (const p of parts) {
      const inl = p?.inlineData || p?.inline_data;
      if (inl?.data && inl.data.length > 100) {
        return { buffer: Buffer.from(inl.data, 'base64'), mime: inl.mimeType || inl.mime_type || 'audio/l16; rate=24000; channels=1' };
      }
    }
    throw new Error('Gemini TTS 응답에 오디오가 없습니다.');
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 한 덩어리(<=420자)의 텍스트를 Gemini TTS 로 합성한다.
 * 모델 우선순위대로 시도하고, 3.8 모델은 스타일 지시가 가능한 Interactions API 를 먼저 쓴다.
 * 구형 모델(3.1/2.5)은 30개 기본 음성만 지원하므로 한국어 라이브러리 음성은 prebuiltFallback 으로 대체한다.
 */
async function synthGeminiChunk(text, info, { apiKey, rateNum }) {
  const models = geminiTtsModelOrder();
  const style = buildGeminiStyle(rateNum);
  const libraryVoice = !isPrebuiltGeminiVoice(info.apiVoice);
  let lastErr = null;

  for (const model of models) {
    const is38 = /^gemini-3\.8/.test(model);
    if (is38) {
      try {
        const r = await geminiTtsInteractions({ model, apiVoice: info.apiVoice, text, style, apiKey });
        return { ...r, model, voiceUsed: info.apiVoice };
      } catch (err) {
        lastErr = err;
        // 잘못된 키는 다른 모델도 실패하므로 즉시 중단
        if (err.status === 401 || err.status === 403) throw err;
        // Interactions API 자체가 없는 서버(모의 서버·이전 게이트웨이)면 같은 모델의 generateContent 로 재시도
        if (err.status == null || err.status === 404 || err.status === 405 || err.status === 501) {
          try {
            const r2 = await geminiTtsGenerateContent({ model, apiVoice: info.apiVoice, text, apiKey });
            return { ...r2, model, voiceUsed: info.apiVoice };
          } catch (err2) {
            lastErr = err2;
            if (err2.status === 401 || err2.status === 403) throw err2;
          }
        }
        // 429(한도 초과)·5xx 등은 같은 모델의 generateContent 를 다시 부르지 않고 다음 모델로 넘어간다
        continue;
      }
    }

    const voiceForModel = libraryVoice && !is38 ? info.prebuiltFallback || 'Kore' : info.apiVoice;
    try {
      const r = await geminiTtsGenerateContent({ model, apiVoice: voiceForModel, text, apiKey });
      return { ...r, model, voiceUsed: voiceForModel };
    } catch (err) {
      lastErr = err;
      if (err.status === 401 || err.status === 403) throw err;
    }
  }
  throw lastErr || new Error('사용할 수 있는 Gemini TTS 모델이 없습니다.');
}

// 긴 대사를 문장 경계에서 나눠 합성 (씬 대사는 보통 1덩어리)
function splitForGemini(text, max = 420) {
  const chars = [...text];
  if (chars.length <= max) return [text];
  const parts = [];
  let rest = text;
  while ([...rest].length > max) {
    const slice = [...rest].slice(0, max).join('');
    let cut = Math.max(
      slice.lastIndexOf('. '),
      slice.lastIndexOf('? '),
      slice.lastIndexOf('! '),
      slice.lastIndexOf('다 '),
      slice.lastIndexOf('요 '),
      slice.lastIndexOf(', '),
      slice.lastIndexOf(' '),
    );
    if (cut < max * 0.5) cut = max;
    const piece = rest.slice(0, cut + (rest[cut] === ' ' ? 0 : 1)).trim();
    parts.push(piece);
    rest = rest.slice(piece.length).trim();
  }
  if (rest) parts.push(rest);
  return parts.filter(Boolean);
}

// ── Gemini 오디오(WAV / raw L16 PCM) → MP3 변환 ─────────────────────────────
const FFMPEG = process.env.FFMPEG_PATH || ffmpegStatic || 'ffmpeg';

function parseWav(buf) {
  if (buf.length < 44) return null;
  if (buf.subarray(0, 4).toString('latin1') !== 'RIFF' || buf.subarray(8, 12).toString('latin1') !== 'WAVE') return null;
  let offset = 12;
  let fmt = null;
  let data = null;
  while (offset + 8 <= buf.length) {
    const id = buf.subarray(offset, offset + 4).toString('latin1');
    const size = buf.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === 'fmt ' && body + 16 <= buf.length) {
      fmt = {
        audioFormat: buf.readUInt16LE(body),
        channels: buf.readUInt16LE(body + 2),
        sampleRate: buf.readUInt32LE(body + 4),
        bitsPerSample: buf.readUInt16LE(body + 14),
      };
    } else if (id === 'data') {
      data = buf.subarray(body, Math.min(buf.length, body + size));
      break;
    }
    offset = body + size + (size % 2);
  }
  if (!fmt || !data) return null;
  return { ...fmt, data };
}

/** Gemini 응답(오디오 버퍼 + mime)을 s16le PCM 으로 꺼낸다. */
function extractPcm(buffer, mime) {
  const wav = parseWav(buffer);
  if (wav) {
    if (wav.audioFormat !== 1 || wav.bitsPerSample !== 16) {
      throw new Error(`지원하지 않는 WAV 형식입니다(${wav.audioFormat}/${wav.bitsPerSample}bit).`);
    }
    return { pcm: wav.data, sampleRate: wav.sampleRate, channels: wav.channels };
  }
  const m = String(mime || '').match(/rate=(\d+)/i);
  const cm = String(mime || '').match(/channels=(\d+)/i);
  return {
    pcm: buffer,
    sampleRate: m ? Number(m[1]) : 24000,
    channels: cm ? Number(cm[1]) : 1,
  };
}

/** s16le PCM → 깔끔한 MP3(-ar 24000 -ac 1 -b:a 128k), 속도(rate)는 atempo 로 보정 */
function encodeMp3FromPcm(pcm, { sampleRate = 24000, channels = 1, rate = 1, timeoutMs = 60000 } = {}) {
  return new Promise((resolve, reject) => {
    const args = [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      's16le',
      '-ar',
      String(sampleRate),
      '-ac',
      String(channels),
      '-i',
      'pipe:0',
    ];
    if (Number.isFinite(rate) && Math.abs(rate - 1) > 0.01) {
      args.push('-filter:a', `atempo=${Math.max(0.5, Math.min(2, rate))}`);
    }
    args.push('-ar', '24000', '-ac', '1', '-b:a', '128k', '-f', 'mp3', 'pipe:1');
    const child = spawn(FFMPEG, args, { stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env } });
    const chunks = [];
    let errText = '';
    let settled = false;
    const done = (err, buf) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) reject(err);
      else resolve(buf);
    };
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        /* ignore */
      }
      done(new Error('MP3 변환 시간 초과'));
    }, timeoutMs);
    child.stdout.on('data', (d) => chunks.push(d));
    child.stderr.on('data', (d) => {
      errText += d.toString();
      if (errText.length > 4000) errText = errText.slice(-3000);
    });
    child.on('error', (e) => done(new Error(`ffmpeg 실행 실패: ${e.message}`)));
    child.on('close', (code) => {
      const out = Buffer.concat(chunks);
      if (code === 0 && out.length) done(null, out);
      else done(new Error(`MP3 변환 실패(코드 ${code}): ${errText.trim().split('\n').slice(-2).join(' | ') || '알 수 없는 오류'}`));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(pcm);
  });
}

// ── Edge TTS / Google TTS 폴백 ─────────────────────────────────────────────
async function synthEdge(text, voiceId, { rate = 1.0, pitch = '+0Hz' } = {}, timeoutMs = 45000) {
  const tts = new MsEdgeTTS({ connectionTimeoutMs: 15000, synthesisTimeoutMs: timeoutMs });
  await tts.setMetadata(voiceId, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
  const safe = xmlEscape(text);
  return await new Promise((resolve, reject) => {
    const chunks = [];
    let settled = false;
    const done = (err, buf) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) reject(err);
      else resolve(buf);
    };
    const timer = setTimeout(() => done(new Error('Edge TTS 응답 시간 초과')), timeoutMs + 5000);
    try {
      const { audioStream } = tts.toStream(safe, { rate, pitch });
      audioStream.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
      audioStream.on('error', (err) => done(err));
      audioStream.on('close', () => {
        const buf = Buffer.concat(chunks);
        if (!buf.length) done(new Error('Edge TTS 오디오가 비어 있습니다.'));
        else done(null, buf);
      });
      audioStream.on('end', () => {
        const buf = Buffer.concat(chunks);
        if (buf.length) done(null, buf);
      });
    } catch (err) {
      done(err);
    }
  });
}

async function synthEdgeWithRetry(text, voiceId, opts) {
  let lastErr = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      // eslint-disable-next-line no-await-in-loop
      return await synthEdge(text, voiceId, opts);
    } catch (err) {
      lastErr = err;
      // eslint-disable-next-line no-await-in-loop
      if (attempt === 0) await new Promise((r) => setTimeout(r, 350));
    }
  }
  throw lastErr;
}

function splitForGoogle(text, max = 150) {
  const chars = [...text];
  if (chars.length <= max) return [text];
  const parts = [];
  let rest = text;
  while ([...rest].length > max) {
    const slice = [...rest].slice(0, max).join('');
    let cut = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('? '), slice.lastIndexOf('! '), slice.lastIndexOf(', '), slice.lastIndexOf(' '));
    if (cut < max * 0.5) cut = max;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

async function synthGoogle(text, { timeoutMs = 20000 } = {}) {
  const parts = splitForGoogle(text, 150);
  const buffers = [];
  for (const part of parts) {
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=ko&total=${parts.length}&idx=${buffers.length}&textlen=${[...part].length}&q=${encodeURIComponent(part)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
          Referer: 'https://translate.google.com/',
        },
      });
      if (!res.ok) throw new Error(`Google TTS HTTP ${res.status}`);
      const ct = res.headers.get('content-type') || '';
      if (!ct.includes('audio') && !ct.includes('mpeg')) throw new Error('Google TTS 응답이 오디오가 아닙니다.');
      buffers.push(Buffer.from(await res.arrayBuffer()));
    } finally {
      clearTimeout(timer);
    }
  }
  const buf = Buffer.concat(buffers);
  if (!buf.length) throw new Error('Google TTS 오디오가 비어 있습니다.');
  return buf;
}

// ── 메인 합성 ──────────────────────────────────────────────────────────────
const cache = new Map(); // hash -> audioId

export async function synthesizeSpeech({ text, voice, rate, pitch, apiKey } = {}) {
  const clean = cleanForSpeech(text);
  if (!clean) throw new HttpError(400, '읽을 대사(narration)가 비어 있습니다.');
  if ([...clean].length > 1500) throw new HttpError(413, '한 씬의 대사는 1,500자 이하로 입력해 주세요.');

  const geminiKey = String(apiKey || process.env.GEMINI_API_KEY || '').trim();
  const geminiAvailable = Boolean(geminiKey);
  const voiceId = resolveVoiceId(voice, { geminiAvailable });
  const info = findVoice(voiceId) || EDGE_VOICES[0];
  const rateNum = Number.isFinite(Number(rate)) ? Math.max(0.5, Math.min(2, Number(rate))) : 1.0;
  const pitchStr = typeof pitch === 'string' && /^[+-]\d+(Hz|st|%)$/.test(pitch) ? pitch : '+0Hz';
  const cacheKey = crypto.createHash('sha1').update(`${voiceId}|${rateNum}|${pitchStr}|${clean}`).digest('hex');

  const cachedId = cache.get(cacheKey);
  if (cachedId) {
    const entry = getEntry(cachedId);
    if (entry) {
      return {
        ok: true,
        audioId: entry.id,
        audioUrl: `/api/audio/${entry.id}`,
        durationSec: entry.meta.durationSec,
        mime: entry.mime,
        size: entry.size,
        voice: entry.meta.voice || voiceId,
        requestedVoice: voiceId,
        voiceName: info.name,
        provider: entry.meta.provider,
        model: entry.meta.model || null,
        fallback: Boolean(entry.meta.fallback),
        cached: true,
        warning: entry.meta.warning || null,
      };
    }
    cache.delete(cacheKey);
  }

  let buffer = null;
  let provider = null;
  let modelUsed = null;
  let voiceUsed = voiceId;
  let warning = null;
  let fallback = false;

  if (info.provider === 'gemini') {
    let geminiErr = null;
    if (geminiAvailable) {
      try {
        const parts = splitForGemini(clean, 420);
        const pcmParts = [];
        let sampleRate = 24000;
        let channels = 1;
        for (const part of parts) {
          // eslint-disable-next-line no-await-in-loop
          const r = await synthGeminiChunk(part, info, { apiKey: geminiKey, rateNum });
          const pcmInfo = extractPcm(r.buffer, r.mime);
          const evenLen = pcmInfo.pcm.length - (pcmInfo.pcm.length % 2);
          pcmParts.push(pcmInfo.pcm.subarray(0, evenLen));
          sampleRate = pcmInfo.sampleRate;
          channels = pcmInfo.channels;
          modelUsed = r.model;
        }
        buffer = await encodeMp3FromPcm(Buffer.concat(pcmParts), { sampleRate, channels, rate: rateNum });
        provider = 'gemini';
      } catch (err) {
        geminiErr = err;
        buffer = null;
      }
    } else {
      geminiErr = new Error('GEMINI_API_KEY가 설정되지 않았습니다.');
    }

    if (!buffer) {
      // Gemini 실패·한도 초과 → 같은 성별의 기본 무료 성우(선희/인준)로 자동 폴백
      const edgeVoiceId = info.edgeFallback || DEFAULT_VOICE;
      const edgeInfo = findVoice(edgeVoiceId) || EDGE_VOICES[0];
      try {
        buffer = await synthEdgeWithRetry(clean, edgeVoiceId, { rate: rateNum, pitch: pitchStr });
        provider = 'msedge-tts';
        voiceUsed = edgeVoiceId;
        modelUsed = null;
        fallback = true;
        warning = `Gemini AI 성우를 사용할 수 없어(${shortErr(geminiErr)}) 기본 무료 성우 ${edgeInfo.name}(으)로 대신 녹음했습니다.`;
      } catch (err) {
        try {
          buffer = await synthGoogle(clean);
          provider = 'google-tts';
          voiceUsed = edgeVoiceId;
          fallback = true;
          warning = `Gemini·Edge 성우 실패 → Google TTS 로 대체했습니다.`;
        } catch (err2) {
          throw new HttpError(502, `음성 합성에 실패했습니다: ${shortErr(err2)}`);
        }
      }
    }
  } else {
    let edgeErr = null;
    // Edge 읽기 서비스가 순간적으로 끊기는 경우가 있어 한 번 더 시도한다
    try {
      buffer = await synthEdgeWithRetry(clean, voiceId, { rate: rateNum, pitch: pitchStr });
      provider = 'msedge-tts';
    } catch (err) {
      edgeErr = err;
      buffer = null;
    }
    if (!buffer) {
      try {
        buffer = await synthGoogle(clean);
        provider = 'google-tts';
        fallback = true;
        warning = `Edge 성우 음성 실패(${shortErr(edgeErr)}) → Google TTS 로 대체했습니다.`;
      } catch (err2) {
        throw new HttpError(502, `음성 합성에 실패했습니다: ${shortErr(err2)}`);
      }
    }
  }

  let durationSec = await measureDuration(buffer);
  if (!durationSec) durationSec = Math.round(([...clean].length / 5.2 + 0.6) * 100) / 100;

  const entry = saveBuffer('audio', buffer, 'audio/mpeg', {
    ext: '.mp3',
    meta: {
      durationSec,
      voice: voiceUsed,
      requestedVoice: voiceId,
      provider,
      model: modelUsed,
      fallback,
      warning: warning || undefined,
      textPreview: clean.slice(0, 80),
      rate: rateNum,
    },
  });
  // 폴백으로 만든 음성은 캐시하지 않아 다음 요청에서 Gemini 를 다시 시도한다
  if (!fallback) cache.set(cacheKey, entry.id);

  return {
    ok: true,
    audioId: entry.id,
    audioUrl: `/api/audio/${entry.id}`,
    durationSec,
    mime: 'audio/mpeg',
    size: entry.size,
    voice: voiceUsed,
    requestedVoice: voiceId,
    voiceName: info.name,
    provider,
    model: modelUsed,
    fallback,
    cached: false,
    warning,
  };
}

/** 미리듣기: 선택한 성우의 짧은 샘플 대사를 합성해 바로 재생할 수 있게 돌려준다 (같은 성우는 캐시). */
export async function synthesizePreview({ voice, rate, pitch } = {}) {
  const result = await synthesizeSpeech({ text: PREVIEW_TEXT, voice, rate, pitch });
  const info = findVoice(result.requestedVoice || result.voice) || findVoice(result.voice) || null;
  return {
    ...result,
    preview: true,
    previewText: PREVIEW_TEXT,
    voiceName: info?.name || '',
  };
}

/** 렌더링 시 저장된 audioId 를 파일 경로로 해석 (없으면 null) */
export function resolveAudio(audioId) {
  const entry = getEntry(audioId);
  if (!entry || entry.kind !== 'audio') return null;
  return { filePath: entry.filePath, durationSec: entry.meta?.durationSec || null, voice: entry.meta?.voice || null };
}

/** 업로드된 MP3/WAV 버퍼의 재생 길이(초)를 측정한다 (씬 길이 자동 싱크용) */
export async function audioDurationFromBuffer(buffer, mime = 'audio/mpeg') {
  try {
    const meta = await parseBuffer(buffer, { mimeType: mime }, { duration: true });
    const d = meta?.format?.duration;
    if (Number.isFinite(d) && d > 0) return Math.round(d * 100) / 100;
  } catch {
    /* 아래에서 null */
  }
  return null;
}

export function audioDurationFromFile(filePath) {
  return parseBuffer(fs.readFileSync(filePath), { mimeType: 'audio/mpeg' }, { duration: true })
    .then((m) => m?.format?.duration || null)
    .catch(() => null);
}

export { DEFAULT_VOICE as EDGE_DEFAULT_VOICE, PREVIEW_TEXT, DIRS, path };
