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

// 모든 목소리는 msedge-tts(Microsoft Edge 읽기 기능)로 실제 합성·재생을 확인한 무료 음성만 등록한다.
// - 한국어 전용 신경망(ko-KR-*): 선희·인준·현수
// - 멀티링구얼 신경망(MultilingualNeural): 한국어 입력을 자동 감지해 한국어로 읽는 무료 음성들
//   ※ ko-KR-BongJin/GookMin/JiMin/SeoHyeon/SoonBok/YuJinNeural 은 Edge 무료 읽기 서비스에서
//     음성 목록에 없고 합성 시 연결이 거절(close 1007)되어 제외했다. (Azure 유료 전용 음성)
export const VOICES = [
  {
    id: 'ko-KR-SunHiNeural',
    name: '선희',
    gender: '여성',
    desc: '밝고 또렷한 여성 · 시선을 끄는 훅에 잘 어울려요',
    tone: '밝고 또렷한 여성',
    lang: 'ko-KR',
    badge: '추천',
  },
  {
    id: 'ko-KR-InJoonNeural',
    name: '인준',
    gender: '남성',
    desc: '신뢰감 있는 뉴스 남성 · 현장·설명형 콘텐츠에 좋아요',
    tone: '신뢰감 있는 뉴스 남성',
    lang: 'ko-KR',
  },
  {
    id: 'ko-KR-HyunsuMultilingualNeural',
    name: '현수',
    gender: '남성',
    desc: '차분한 설명형 남성 · 정보 전달에 안정적이에요',
    tone: '차분한 설명형 남성',
    lang: 'ko-KR',
  },
  {
    id: 'en-US-AvaMultilingualNeural',
    name: '아바',
    gender: '여성',
    desc: '표정 풍부하고 친근한 여성 · 멀티링구얼(한국어 지원)',
    tone: '표정 풍부한 친근한 여성',
    lang: 'ko-KR',
    multilingual: true,
  },
  {
    id: 'en-US-EmmaMultilingualNeural',
    name: '엠마',
    gender: '여성',
    desc: '밝고 경쾌한 대화형 여성 · 멀티링구얼(한국어 지원)',
    tone: '밝고 경쾌한 대화형 여성',
    lang: 'ko-KR',
    multilingual: true,
  },
  {
    id: 'en-US-AndrewMultilingualNeural',
    name: '앤드루',
    gender: '남성',
    desc: '따뜻하고 자신감 있는 남성 · 멀티링구얼(한국어 지원)',
    tone: '따뜻하고 자신감 있는 남성',
    lang: 'ko-KR',
    multilingual: true,
  },
  {
    id: 'en-US-BrianMultilingualNeural',
    name: '브라이언',
    gender: '남성',
    desc: '편안한 캐주얼 남성 · 멀티링구얼(한국어 지원)',
    tone: '편안하고 캐주얼한 남성',
    lang: 'ko-KR',
    multilingual: true,
  },
  {
    id: 'en-AU-WilliamMultilingualNeural',
    name: '윌리엄',
    gender: '남성',
    desc: '친근하고 부드러운 남성 · 멀티링구얼(한국어 지원)',
    tone: '친근하고 부드러운 남성',
    lang: 'ko-KR',
    multilingual: true,
  },
];

// 미리듣기(샘플 재생) 대사
const PREVIEW_TEXT = '안녕하세요, 오늘 꼭 알아두셔야 할 핵심 포인트만 쏙쏙 정리해 드릴게요!';

const DEFAULT_VOICE = VOICES[0].id;

// 예전에 저장됐거나 외부에서 넘어온 음성 ID 별칭
const VOICE_ALIASES = {
  'ko-KR-HyunsuNeural': 'ko-KR-HyunsuMultilingualNeural',
};

function resolveVoiceId(voice) {
  if (!voice) return DEFAULT_VOICE;
  const raw = String(voice).trim();
  if (VOICE_ALIASES[raw]) return VOICE_ALIASES[raw];
  if (VOICES.some((v) => v.id === raw)) return raw;
  const lower = raw.toLowerCase();
  const byId = VOICES.find((v) => v.id.toLowerCase() === lower);
  if (byId) return byId.id;
  const byName = VOICES.find((v) => v.name === raw || v.id.toLowerCase().includes(lower));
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
    // 성우가 어색하게 읽는 이모지·해시태그·마크다운 기호·괄호는 제거
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/#[^\s#]+/g, ' ')
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, ' ')
    .replace(/[\[\]{}()<>「」『』【】]/g, ' ')
    .replace(/[*_`~^|<>]/g, ' ')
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
  let edgeErr = null;
  // Edge 읽기 서비스가 순간적으로 끊기는 경우가 있어 한 번 더 시도한다
  for (let attempt = 0; attempt < 2 && !buffer; attempt += 1) {
    try {
      // eslint-disable-next-line no-await-in-loop
      buffer = await synthEdge(clean, voiceId, { rate: rateNum, pitch: pitchStr });
    } catch (err) {
      edgeErr = err;
      // eslint-disable-next-line no-await-in-loop
      if (attempt === 0) await new Promise((r) => setTimeout(r, 350));
    }
  }
  if (!buffer) {
    warning = `Edge 성우 음성 실패(${edgeErr?.message || edgeErr}) → Google TTS 로 대체했습니다.`;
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

/** 미리듣기: 선택한 성우의 짧은 샘플 대사를 합성해 바로 재생할 수 있게 돌려준다 (같은 성우는 캐시). */
export async function synthesizePreview({ voice, rate, pitch } = {}) {
  const result = await synthesizeSpeech({ text: PREVIEW_TEXT, voice, rate, pitch });
  const info = VOICES.find((v) => v.id === result.voice) || null;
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

export function audioDurationFromFile(filePath) {
  return parseBuffer(fs.readFileSync(filePath), { mimeType: 'audio/mpeg' }, { duration: true })
    .then((m) => m?.format?.duration || null)
    .catch(() => null);
}

export { DEFAULT_VOICE, PREVIEW_TEXT, DIRS, path };
