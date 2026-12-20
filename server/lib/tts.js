// 무료 한국어 AI 성우 TTS
// 1순위: msedge-tts (Microsoft Edge 읽기 기능 — 무료, 자연스러운 한국어 신경망 음성)
// 2순위: Google 번역 TTS (translate.google.com) — Edge TTS 가 막혔을 때 자동 폴백
import crypto from 'node:crypto';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { parseBuffer } from 'music-metadata';
import { HttpError } from './errors.js';
import { DIRS, getEntry, saveBuffer } from './store.js';
import fs from 'node:fs';
import path from 'node:path';

export const VOICES = [
  {
    id: 'ko-KR-SunHiNeural',
    name: '선희',
    gender: '여성',
    desc: '밝고 또렷한 여성 성우 · 시선을 끄는 훅에 잘 어울려요',
    badge: '추천',
  },
  {
    id: 'ko-KR-InJoonNeural',
    name: '인준',
    gender: '남성',
    desc: '신뢰감 있는 남성 성우 · 현장·설명형 콘텐츠에 좋아요',
  },
  {
    id: 'ko-KR-HyunsuMultilingualNeural',
    name: '현수',
    gender: '남성',
    desc: '부드럽고 차분한 남성 성우 · 정보 전달에 안정적이에요',
  },
];

const DEFAULT_VOICE = VOICES[0].id;

function resolveVoiceId(voice) {
  if (!voice) return DEFAULT_VOICE;
  if (VOICES.some((v) => v.id === voice)) return voice;
  const byName = VOICES.find((v) => v.name === voice || v.id.toLowerCase().includes(String(voice).toLowerCase()));
  return byName ? byName.id : DEFAULT_VOICE;
}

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
    .replace(/\s+/g, ' ')
    .trim();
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

const cache = new Map(); // hash -> audioId

export async function synthesizeSpeech({ text, voice, rate, pitch } = {}) {
  const clean = cleanForSpeech(text);
  if (!clean) throw new HttpError(400, '읽을 대사(narration)가 비어 있습니다.');
  if ([...clean].length > 1500) throw new HttpError(413, '한 씬의 대사는 1,500자 이하로 입력해 주세요.');
  const voiceId = resolveVoiceId(voice);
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
        voice: voiceId,
        provider: entry.meta.provider,
        cached: true,
      };
    }
    cache.delete(cacheKey);
  }

  let buffer = null;
  let provider = 'msedge-tts';
  let warning = null;
  try {
    buffer = await synthEdge(clean, voiceId, { rate: rateNum, pitch: pitchStr });
  } catch (err) {
    warning = `Edge 성우 음성 실패(${err?.message || err}) → Google TTS 로 대체했습니다.`;
    try {
      buffer = await synthGoogle(clean);
      provider = 'google-tts';
    } catch (err2) {
      throw new HttpError(502, `음성 합성에 실패했습니다: ${err2?.message || err2}`);
    }
  }

  let durationSec = await measureDuration(buffer);
  if (!durationSec) durationSec = Math.round((([...clean].length / 5.2) + 0.6) * 100) / 100;

  const entry = saveBuffer('audio', buffer, 'audio/mpeg', {
    ext: '.mp3',
    meta: { durationSec, voice: voiceId, provider, textPreview: clean.slice(0, 80), rate: rateNum },
  });
  cache.set(cacheKey, entry.id);

  return {
    ok: true,
    audioId: entry.id,
    audioUrl: `/api/audio/${entry.id}`,
    durationSec,
    mime: 'audio/mpeg',
    size: entry.size,
    voice: voiceId,
    provider,
    cached: false,
    warning,
  };
}

/** 렌더링 시 저장된 audioId 를 파일 경로로 해석 (없으면 null) */
export function resolveAudio(audioId) {
  const entry = getEntry(audioId);
  if (!entry || entry.kind !== 'audio') return null;
  return { filePath: entry.filePath, durationSec: entry.meta?.durationSec || null, voice: entry.meta?.voice || null };
}

export function audioDurationFromFile(filePath) {
  return parseBuffer(fs.readFileSync(filePath), { mimeType: 'audio/mpeg' }, { duration: true })
    .then((m) => m?.format?.duration || null)
    .catch(() => null);
}

export { DEFAULT_VOICE, DIRS, path };
