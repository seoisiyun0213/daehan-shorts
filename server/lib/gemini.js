// AI 쇼츠 대본·장면·메타데이터 생성기
// - Gemini API (환경변수 GEMINI_API_KEY 또는 요청에 포함된 UI 키) 사용
// - 모델 폴백: 지정 모델 → 기본 안정 모델 순서(2.5-flash 등)로 자동 재시도
// - 키가 없거나 API 가 모두 실패하면 글 내용으로 로컬 규칙 기반 대본을 만들어 준다.
import { HttpError } from './errors.js';
import {
  OUTRO_PHRASE,
  normalizeTemplateId,
  normalizePlatform,
  normalizeAspectMode,
  platformById,
  templateById,
  wrapBalanced,
  normalizeHighlightWords as sanitizeHighlightWords,
} from './style.js';

export { OUTRO_PHRASE };

// 최신·최상위 모델을 1순위로 시도하고, 미지원(404)·할당량 초과(429)·오류 시 아래 모델로 차례로 내려간다.
// (daehan-blog·daehan1에서 쓰는 최신 상위 모델 → 안정 폴백 순서)
export const DEFAULT_GEMINI_MODELS = [
  'gemini-4-hydrogen',
  'gemini-4-helium',
  'gemini-helium',
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash',
  'gemini-3.1-flash-lite',
  'gemini-3.0-flash',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
];

const MOTIONS = ['zoom-in', 'zoom-out', 'pan'];

// ── v1.3.0: 자동 BGM 매칭 · 예능 보조자막 · 강조 단어 기본값 ──────────────
export const BGM_IDS = ['none', 'calm', 'bright', 'cinematic'];

const BGM_AUTO = {
  urgent: {
    tone: 'urgent',
    label: '긴급·수리정보',
    bgmId: 'bright',
    bgmVolume: 0.14,
    reason: '빠르게 핵심을 전달하는 긴급·수리 정보 톤에 잘 어울리는 밝고 경쾌한 BGM 이에요.',
  },
  tip: {
    tone: 'tip',
    label: '일상·꿀팁',
    bgmId: 'calm',
    bgmVolume: 0.1,
    reason: '차분하게 꿀팁을 들려주는 일상 톤에 어울리는 잔잔한 BGM 이에요.',
  },
  trust: {
    tone: 'trust',
    label: '신뢰·홍보',
    bgmId: 'cinematic',
    bgmVolume: 0.14,
    reason: '브랜드·회사의 신뢰감을 살려 주는 시네마틱 BGM 이에요.',
  },
};

/** 블로그 글의 톤(긴급·수리정보 / 일상·꿀팁 / 신뢰·홍보)을 읽고 BGM 트랙과 볼륨을 추천한다 */
export function recommendBgm({ title = '', text = '' } = {}) {
  const src = `${title}\n${text}`;
  const count = (re) => (src.match(re) || []).length;
  const urgent = count(/긴급|고장|지적|위험|사고|비상|멈춤|멈춰|고립|갇혀|누수|화재|안전|조치|점검|수리|교체|복구|노후/g);
  const trust = count(/대한승강기|전문|믿음|신뢰|상담|문의|견적|시공|실적|후기|만족|감사|약속|책임|정직|대표/g);
  const tip = count(/꿀팁|방법|쉽게|간단|평소|생활|일상|체크|알면|알아두|작은|습관|비교|팁/g);
  let key = 'urgent';
  if (trust > urgent && trust >= tip) key = 'trust';
  else if (tip > urgent && tip > trust) key = 'tip';
  const pick = BGM_AUTO[key];
  return { ...pick, scores: { urgent, tip, trust } };
}

export function normalizeBgmRecommendation(raw, fallback) {
  const base = fallback && BGM_AUTO[fallback.tone] ? fallback : fallback || BGM_AUTO.urgent;
  const out = {
    tone: base.tone || 'urgent',
    label: base.label || '추천 BGM',
    bgmId: base.bgmId || 'bright',
    bgmVolume: Number.isFinite(Number(base.bgmVolume)) ? Number(base.bgmVolume) : 0.12,
    reason: base.reason || '',
  };
  if (raw && typeof raw === 'object') {
    const id = String(raw.bgmId || raw.id || raw.bgm || '').trim().toLowerCase();
    if (BGM_IDS.includes(id)) out.bgmId = id;
    const vol = Number(raw.bgmVolume ?? raw.volume);
    if (Number.isFinite(vol)) out.bgmVolume = vol;
    if (typeof raw.reason === 'string' && raw.reason.trim()) out.reason = truncate(tidy(raw.reason), 90);
    if (typeof raw.label === 'string' && raw.label.trim()) out.label = truncate(tidy(raw.label), 20);
  }
  out.bgmVolume = Math.round(Math.max(0.06, Math.min(0.2, out.bgmVolume)) * 100) / 100;
  delete out.scores;
  return out;
}

const AUX_POOL = [
  '💡 핵심 포인트!',
  '⚠️ 이거 놓치면 손해',
  '🔧 실제 해결 사례',
  '📌 꼭 체크하세요',
  '✅ 이렇게 해결!',
];

/** AI 가 보조자막을 안 줬을 때 씬 위치에 맞춰 기본 예능 보조자막을 붙인다 */
export function defaultAuxSubtitle(index, count) {
  if (count > 1 && index === 0) return '🔥 놓치면 후회!';
  if (count > 1 && index === count - 1) return '📌 꼭 체크하세요';
  return AUX_POOL[index % AUX_POOL.length];
}

export function normalizeAuxSubtitle(raw, index, count) {
  const t = tidy(String(raw ?? '')).replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
  if (t) return truncate(t, 24);
  return defaultAuxSubtitle(index, count);
}

const HL_STOP = new Set([
  '그리고', '하지만', '그래서', '때문에', '있습니다', '해요', '돼요', '이에요', '거예요', '정도', '이거', '그거', '저거',
  '이번', '오늘', '우리', '여러분', '현장', '작업', '경우', '때문', '모습', '진짜', '정말', '바로', '다시', '한번', '꼭',
  '이런', '그런', '저런', '모든', '다음', '이후', '이전', '위해', '통해', '대한', '관련', '있는', '없는', '같은', '다른',
  '어떻게', '왜', '무엇', '뭐', '이렇게', '저렇게', '그렇게', '자세한', '정보', '필수', '체크', '완료', '해결', '확인', '실제',
]);

/** 자막에서 강조할 핵심 키워드·숫자를 규칙 기반으로 추출 */
export function extractHighlightWords(subtitle, narration = '', topic = '') {
  const sub = String(subtitle || '');
  const out = [];
  const push = (w) => {
    const t = tidy(w).replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
    if (charLen(t) < 2 || charLen(t) > 12) return;
    if (HL_STOP.has(t)) return;
    if (out.some((x) => x.toLowerCase() === t.toLowerCase())) return;
    if (out.some((x) => t.includes(x) || x.includes(t))) return;
    if (!sub.includes(t)) return;
    out.push(t);
  };
  // 1) 숫자+단위 (예: 1순위, 4가지, 10년)
  for (const line of sub.split('\n')) {
    for (const m of line.matchAll(/\d[\d,.]*\s?(?:순위|번째|번|가지|개|%|년|개월|초|분|만원|원|배)/g)) {
      push(m[0].replace(/\s+/g, ' '));
    }
  }
  // 2) 아웃트로 안내 문구의 핵심어
  if (sub.includes('고정댓글')) push('고정댓글');
  if (sub.includes('블로그')) push('블로그');
  // 3) 제목에서 뽑은 주제어가 자막에 있으면 최우선
  if (topic) {
    const tt = tidy(topic);
    if (tt && sub.includes(tt)) {
      const idx = out.findIndex((x) => x.includes(tt));
      if (idx >= 0) out.splice(idx, 1);
      out.unshift(tt);
    }
  }
  // 3) 자막의 핵심 명사 (조사 제거)
  for (const line of sub.split('\n')) {
    for (const raw of line.split(/[\s,·!?~]+/)) {
      const t = raw
        .replace(/(은|는|이|가|을|를|의|에|에서|으로|로|와|과|도|만|까지|부터|처럼|보다)$/g, '')
        .replace(/[.!?]+$/g, '');
      if (charLen(t) < 2 || charLen(t) > 12) continue;
      if (HL_STOP.has(t)) continue;
      if (/(까|요|다|죠|함|됨|임|음)$/.test(t)) continue;
      void narration;
      push(t);
      if (out.length >= 3) break;
    }
  }
  return out.slice(0, 3);
}


// ── 목표 영상 길이(30~60초) 프로파일 ────────────────────────────────────
export const TARGET_DURATION_MIN = 30;
export const TARGET_DURATION_MAX = 60;
export const TARGET_DURATION_DEFAULT = 45;
export const TARGET_DURATIONS = [30, 45, 60];

export function normalizeTargetDuration(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return TARGET_DURATION_DEFAULT;
  return Math.max(TARGET_DURATION_MIN, Math.min(TARGET_DURATION_MAX, Math.round(n)));
}

export function durationProfile(value) {
  const targetSec = normalizeTargetDuration(value);
  if (targetSec <= 37) {
    return {
      targetSec,
      key: 'short',
      label: '30초',
      sceneCount: 4,
      sceneRange: [4, 5],
      charsPerScene: [45, 65],
      secPerScene: [5, 7],
      pace: '빠르고 임팩트 있게',
      structure: '훅 → 핵심 → 팁 → 안내',
    };
  }
  if (targetSec <= 52) {
    return {
      targetSec,
      key: 'medium',
      label: '45초',
      sceneCount: 5,
      sceneRange: [5, 6],
      charsPerScene: [60, 80],
      secPerScene: [7, 9],
      pace: '자연스럽게 또박또박',
      structure: '훅 → 상황 → 해결·핵심 → 결과 → 안내',
    };
  }
  return {
    targetSec,
    key: 'long',
    label: '60초',
    sceneCount: 7,
    sceneRange: [7, 8],
    charsPerScene: [65, 90],
    secPerScene: [8, 11],
    pace: '사례와 핵심 포인트를 충분히 설명',
    structure: '훅 → 상황 → 원인 → 해결·핵심 → 추가 포인트 → 결과 → 안내',
  };
}

export function profileInfo(profile) {
  const p = profile || durationProfile(TARGET_DURATION_DEFAULT);
  return {
    targetSec: p.targetSec,
    key: p.key,
    label: p.label,
    sceneCount: p.sceneCount,
    sceneRange: p.sceneRange,
    charsPerScene: p.charsPerScene,
    secPerScene: p.secPerScene,
    pace: p.pace,
    structure: p.structure,
  };
}

function charLen(s) {
  return [...String(s || '')].length;
}

function tidy(s) {
  return String(s || '')
    .replace(/\u200b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function truncate(s, max) {
  const chars = [...tidy(s)];
  if (chars.length <= max) return chars.join('');
  return `${chars.slice(0, Math.max(0, max - 1)).join('')}…`;
}

function splitTitleLines(title) {
  const t = tidy(title).replace(/[|｜]/g, ' ').replace(/\s+/g, ' ').trim();
  if (charLen(t) <= 14) return t;
  const words = t.split(' ');
  let l1 = '';
  let l2 = '';
  for (const w of words) {
    if (charLen(l1) < charLen(t) / 2 && charLen(`${l1} ${w}`.trim()) <= 14) l1 = `${l1} ${w}`.trim();
    else l2 = `${l2} ${w}`.trim();
  }
  if (!l1) return truncate(t, 14);
  if (!l2) return l1;
  return `${truncate(l1, 14)}\n${truncate(l2, 14)}`;
}

function makeSubtitle(text, { maxEach = 13 } = {}) {
  let t = tidy(text).replace(/["'“”‘’]/g, '').replace(/[.!?]+$/g, '').trim();
  if (!t) return '';
  if (charLen(t) <= maxEach) return t;
  const words = t.split(' ');
  let l1 = '';
  let l2 = '';
  const target = Math.min(maxEach, Math.ceil(charLen(t) / 2) + 1);
  for (const w of words) {
    if (charLen(l1) < target) l1 = `${l1} ${w}`.trim();
    else l2 = `${l2} ${w}`.trim();
  }
  if (!l2) {
    const chars = [...t];
    l1 = chars.slice(0, maxEach + 1).join('').trim();
    l2 = chars.slice(maxEach + 1, maxEach * 2 + 1).join('').trim();
  }
  l1 = truncate(l1, maxEach + 1);
  l2 = truncate(l2, maxEach + 1);
  return l2 ? `${l1}\n${l2}` : l1;
}

function estimateDuration(narration) {
  const n = charLen(tidy(narration));
  // 한국어 TTS 기준 초당 약 5.5~6글자 + 여유 (실측 약 6.5~7글자/초)
  const sec = n / 5.8 + 0.6;
  return Math.round(Math.max(2.5, Math.min(11.5, sec)) * 10) / 10;
}

function splitSentences(text) {
  const raw = tidy(text.replace(/\n+/g, ' ')).replace(/\u200b/g, ' ');
  const byPunct = raw
    .split(/(?<=[.!?。！？])\s+|(?<=[다요네죠])\.\s*/)
    .map((s) => tidy(s))
    .filter((s) => charLen(s) >= 8);
  if (byPunct.length >= 3) return byPunct;
  // 문장 부호가 거의 없는 글은 줄 단위로 자른다
  const lines = String(text || '')
    .split(/\n+/)
    .map((s) => tidy(s))
    .filter((s) => charLen(s) >= 8);
  return lines.length >= 3 ? lines : [raw].filter(Boolean);
}

function extractKeywords(text, title, limit = 8) {
  const stop = new Set([
    '그리고', '하지만', '그래서', '때문에', '있습니다', '합니다', '했습니다', '드립니다', '대한', '이번', '현장', '오늘',
    '저희', '여러분', '정말', '아주', '다음', '이런', '저런', '그런', '모든', '통해', '위해', '에서', '으로', '보다',
    '것은', '것을', '수가', '수도', '있는', '없는', '같은', '다른', '우리', '대해', '관련', '이유', '경우', '때문',
  ]);
  const source = `${title} ${text}`;
  const tokens = source.match(/[가-힣A-Za-z0-9]{2,}/g) || [];
  const counts = new Map();
  for (const tok of tokens) {
    const t = tok.replace(/(은|는|이|가|을|를|의|에|에서|으로|로|와|과|도|만|까지|부터|입니다|합니다)$/g, '');
    if (charLen(t) < 2 || charLen(t) > 8 || stop.has(t) || /^\d+$/.test(t)) continue;
    counts.set(t, (counts.get(t) || 0) + 1);
  }
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length).map(([w]) => w);
  const brand = ['대한승강기', '엘리베이터', '승강기', '쇼츠', 'Shorts'];
  const out = [];
  for (const w of [...brand, ...ranked]) {
    const tag = `#${w.replace(/\s+/g, '')}`;
    if (!out.includes(tag) && out.length < limit) out.push(tag);
  }
  return out;
}

function normalizeTags(list, fallbackKeywords) {
  const out = [];
  const push = (v) => {
    const t = String(v || '').replace(/^#+/, '').replace(/\s+/g, '').trim();
    if (t && !out.includes(t)) out.push(t);
  };
  if (Array.isArray(list)) list.forEach(push);
  (fallbackKeywords || []).forEach((k) => push(String(k).replace(/^#/, '')));
  return out.slice(0, 15);
}

function normalizeHashtags(list, keywords) {
  const out = [];
  const push = (v) => {
    const raw = String(v || '').trim().replace(/^#+/, '').replace(/\s+/g, '');
    if (!raw) return;
    const tag = `#${raw}`;
    if (!out.includes(tag)) out.push(tag);
  };
  if (Array.isArray(list)) list.forEach(push);
  else if (typeof list === 'string') list.split(/[\s,]+/).forEach(push);
  (keywords || []).forEach(push);
  return out.slice(0, 12);
}

function normalizeSubtitle(input, narration) {
  let s = Array.isArray(input) ? input.map(tidy).filter(Boolean).join('\n') : String(input || '').replace(/\r/g, '').replace(/\\n/g, '\n').trim();
  let lines = s
    .split('\n')
    .map((l) => tidy(l))
    .filter(Boolean)
    .slice(0, 2);
  if (lines.length === 0) return makeSubtitle(narration || '');
  // 한 줄이 너무 길면 균형 잡힌 두 줄로 나눈다 (1초 만에 읽히는 카피)
  if (lines.length === 1 && charLen(lines[0]) > 14) {
    const wrapped = wrapBalanced(lines[0], 13);
    lines = wrapped.split('\n');
  }
  lines = lines.slice(0, 2).map((l) => (charLen(l) > 14 ? truncate(l, 14) : l));
  return lines.join('\n');
}

function normalizeScenes(rawScenes, { images = [], title = '', text = '', maxScenes = 8, includeOutro = true, outroText = '', topic = '', countHint = 0 } = {}) {
  const list = Array.isArray(rawScenes) ? rawScenes : [];
  const out = [];
  for (let i = 0; i < list.length && out.length < maxScenes; i += 1) {
    const sc = list[i] || {};
    const narration = truncate(sc.narration || sc.script || sc.text || '', 120);
    if (!narration && !sc.subtitle && !sc.title) continue;
    const subtitle = normalizeSubtitle(sc.subtitle, narration || sc.title || '');
    let imageUrl = '';
    if (typeof sc.imageIndex === 'number' && images[sc.imageIndex]) imageUrl = images[sc.imageIndex].url || images[sc.imageIndex];
    else if (typeof sc.imageUrl === 'string' && /^(\/api\/|data:image\/|https?:\/\/)/.test(sc.imageUrl)) {
      // 입력 이미지 목록에 있는 주소면 그대로 쓰고, 아니면 무시하고 순환 배정
      const given = images.map((im) => (typeof im === 'string' ? im : im.url));
      imageUrl = given.includes(sc.imageUrl) ? sc.imageUrl : '';
    }
    if (!imageUrl && images.length) {
      const im = images[i % images.length];
      imageUrl = typeof im === 'string' ? im : im.url || '';
    }
    const motion = MOTIONS.includes(sc.motion) ? sc.motion : MOTIONS[i % MOTIONS.length];
    let durationSec = Number(sc.durationSec);
    if (!Number.isFinite(durationSec) || durationSec <= 0) durationSec = estimateDuration(narration);
    durationSec = Math.round(Math.max(2.5, Math.min(15, durationSec)) * 10) / 10;
    // 강조 단어: AI 가 준 값 중 자막/대사에 실제로 있는 표현만 남기고, 없으면 자동 추출
    let highlights = sanitizeHighlightWords(sc.highlightWords || sc.keywords || sc.highlights);
    const subText = subtitle || truncate(narration, 24);
    highlights = highlights.filter((w) => subText.includes(w) || narration.includes(w)).slice(0, 3);
    if (!highlights.length) highlights = extractHighlightWords(subText, narration, i === 0 ? topic : '');
    out.push({
      title: truncate(sc.title || title || `장면 ${i + 1}`, 40),
      narration,
      subtitle: subText,
      imageUrl,
      motion,
      durationSec,
      highlightWords: highlights,
      auxSubtitle: tidy(sc.auxSubtitle || sc.aux || sc.reactionSubtitle || ''),
      auxEnabled: sc.auxEnabled !== false,
      fitMode: ['auto', 'blur-fit', 'cover-zoom'].includes(sc.fitMode) ? sc.fitMode : 'auto',
    });
  }
  const total = out.length || countHint || 1;
  out.forEach((sc, i) => {
    let aux = normalizeAuxSubtitle(sc.auxSubtitle, i, total);
    // 아웃트로 씬 기본 보조자막은 안내 문구에 맞춘다
    if (!sc.auxSubtitle && total > 1 && i === total - 1) aux = '👉 고정댓글·블로그 확인';
    sc.auxSubtitle = aux;
  });
  if (includeOutro !== false && out.length) {
    applyOutro(out, outroText);
  }
  return out;
}

/** 마지막(아웃트로) 씬에 고정 안내 문구를 자동 반영 — 대본/자막 모두 */
function applyOutro(scenes, outroText = '') {
  const phrase = tidy(outroText) || OUTRO_PHRASE;
  const norm = (x) => String(x || '').replace(/\s+/g, '');
  const last = scenes[scenes.length - 1];
  if (!last) return;
  if (!norm(last.narration).includes(norm(phrase))) {
    const base = String(last.narration || '').trim().replace(/\s+$/, '');
    last.narration = truncate(base ? `${base} ${phrase}` : phrase, 130);
  }
  if (!norm(last.subtitle).includes(norm(phrase))) {
    last.subtitle = wrapBalanced(phrase, 13);
    // 자막이 통째로 바뀌었으면 강조 단어도 새 자막 기준으로 다시 맞춘다
    const kept = (last.highlightWords || []).filter((w) => norm(last.subtitle).includes(norm(w)));
    last.highlightWords = kept.length ? kept : extractHighlightWords(last.subtitle, last.narration, '');
  }
  if (!last.highlightWords?.length) {
    last.highlightWords = extractHighlightWords(last.subtitle, last.narration, '');
  }
}

function buildMetadata({ title, text, scenes, rawMeta = {}, url = '', keywords }) {
  const kw = keywords && keywords.length ? keywords : extractKeywords(text, title, 9);
  const yt = rawMeta.youtube || {};
  const ig = rawMeta.instagram || {};
  const nv = rawMeta.naver || rawMeta.clip || {};

  const cleanTitle = tidy(title || '대한승강기 쇼츠');
  let ytTitle = tidy(yt.title || cleanTitle);
  if (!/#shorts/i.test(ytTitle)) ytTitle = `${ytTitle} #Shorts`;
  ytTitle = truncate(ytTitle, 95);

  const summary = scenes.map((s) => s.narration).filter(Boolean).join(' ');
  const fallbackDesc = [summary, '', url ? `원문 블로그: ${url}` : '', '대한승강기 — 엘리베이터 수리·교체·유지관리 상담 문의 환영합니다.']
    .filter(Boolean)
    .join('\n')
    .trim();

  const ytTags = normalizeTags(yt.tags, kw.map((k) => k.replace(/^#/, '')));
  const ytHashtags = normalizeHashtags(yt.hashtags, kw);
  let ytDesc = tidy(yt.description || fallbackDesc)
    .replace(/\s+\n/g, '\n')
    .trim()
    .slice(0, 4500);
  for (const tag of ytHashtags.slice(0, 8)) {
    if (!ytDesc.includes(tag)) ytDesc += ` ${tag}`;
  }

  const igHashtags = normalizeHashtags(ig.hashtags, [...kw, '#릴스', '#reels']);
  let igCaption = String(ig.caption || summary || cleanTitle).trim();
  if (igCaption && !igCaption.includes('\n\n')) igCaption = `${igCaption}\n\n대한승강기 | 엘리베이터 전문`;
  for (const tag of igHashtags) {
    if (!igCaption.includes(tag)) igCaption += ` ${tag}`;
  }

  const nvHashtags = normalizeHashtags(nv.hashtags, kw).slice(0, 5);
  const nvTitle = truncate(nv.title || cleanTitle, 60);
  let nvDesc = String(nv.description || summary || cleanTitle).trim();
  for (const tag of nvHashtags) {
    if (!nvDesc.includes(tag)) nvDesc += ` ${tag}`;
  }

  return {
    keywords: kw,
    youtube: {
      title: ytTitle,
      description: ytDesc,
      tags: ytTags,
      hashtags: ytHashtags,
      privacyStatus: 'private',
      categoryId: '22',
    },
    instagram: {
      caption: igCaption.slice(0, 2000),
      hashtags: igHashtags,
    },
    naver: {
      title: nvTitle,
      description: nvDesc.slice(0, 1000),
      hashtags: nvHashtags,
    },
  };
}

// ── 규칙 기반(무료) 구어체 대본 생성기 ─────────────────────────────────
// TTS가 어색하게 읽는 괄호·특수문자·이모지·해시태그를 지우고, 문어체(~합니다/되었습니다)를
// 실제 쇼츠 크리에이터가 말하듯 자연스러운 해요체 구어로 바꾼다.
const SPOKEN_RULES = [
  [/https?:\/\/\S+/g, ' '],
  [/#[^\s#]+/g, ' '],
  [/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, ' '],
  [/[\[\]{}()<>「」『』【】]/g, ' '],
  [/[*_`~^|]/g, ' '],
  [/안녕하세요[.!]?\s*/g, ''],
  [/감사합니다/g, '고마워요'],
  [/드립니다/g, '드려요'],
  [/아닙니다/g, '아니에요'],
  [/이었습니다/g, '이었어요'],
  [/였습니다/g, '였어요'],
  [/되었습니다/g, '됐어요'],
  [/되었어요/g, '됐어요'],
  [/됐습니다/g, '됐어요'],
  [/했습니다/g, '했어요'],
  [/하였습니다/g, '했어요'],
  [/됩니다/g, '돼요'],
  [/겁니다/g, '거예요'],
  [/좋습니다/g, '좋아요'],
  [/많습니다/g, '많아요'],
  [/있습니다/g, '있어요'],
  [/없습니다/g, '없어요'],
  [/([았었였했겠])습니다/g, '$1어요'],
  [/합니다/g, '해요'],
  [/립니다/g, '려요'],
  [/옵니다/g, '와요'],
  [/줍니다/g, '줘요'],
  [/봅니다/g, '봐요'],
  [/납니다/g, '나요'],
  [/입니다/g, '이에요'],
  [/습니다/g, '어요'],
  [/니다/g, '요'],
];

const PAD_POOL = [
  '꼭 기억해 두세요.',
  '작은 차이가 큰 결과를 만들어요.',
  '생각보다 간단하게 해결돼요.',
  '평소에 조금만 신경 쓰면 돼요.',
  '안전에는 작은 빈틈도 없어야 해요.',
  '모르고 지나치면 나중에 더 번거로워요.',
  '오늘 꼭 한 번 확인해 보세요.',
  '별거 아닌 것 같아도 정말 중요해요.',
];

function rotatedPads(offset = 0) {
  const n = PAD_POOL.length;
  const k = ((offset % n) + n) % n;
  return [...PAD_POOL.slice(k), ...PAD_POOL.slice(0, k)];
}

function stripUnspeakable(s) {
  return tidy(
    String(s || '')
      .replace(/https?:\/\/\S+/g, ' ')
      .replace(/#[^\s#]+/g, ' ')
      .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, ' ')
      .replace(/[\[\]{}()<>「」『』【】]/g, ' ')
      .replace(/[*_`~^|]/g, ' '),
  );
}

function withInstrumentalKo(word) {
  const t = tidy(word);
  if (!t) return '';
  if (/[로]$/.test(t)) return t;
  const last = t[t.length - 1];
  const code = last ? last.charCodeAt(0) - 0xac00 : -1;
  if (code >= 0 && code <= 11171) {
    const jong = code % 28;
    return jong !== 0 && jong !== 8 ? `${t}으로` : `${t}로`;
  }
  return `${t}로`;
}

function withSubjectParticle(word) {
  const last = word[word.length - 1];
  const code = last ? last.charCodeAt(0) - 0xac00 : -1;
  if (code >= 0 && code <= 11171) return code % 28 !== 0 ? `${word}이` : `${word}가`;
  return `${word}가`;
}

function withTopicParticle(word) {
  const last = word[word.length - 1];
  const code = last ? last.charCodeAt(0) - 0xac00 : -1;
  if (code >= 0 && code <= 11171) return code % 28 !== 0 ? `${word}은` : `${word}는`;
  return `${word}는`;
}

function toSpokenKorean(sentence) {
  let t = tidy(String(sentence || '').replace(/\r/g, ' '));
  if (!t) return '';
  // "증상: ..." / "원인: ..." 같은 라벨은 "증상은 ..."처럼 말하듯 바꾼다
  t = t.replace(/([가-힣]{2,5})\s*[:：]\s*/g, (m, w) => `${withTopicParticle(w)} `);
  for (const [re, rep] of SPOKEN_RULES) t = t.replace(re, rep);
  // 라벨 값("…발생", "…노후화", "…완료")을 기사가 말하듯 자연스러운 구어로 다듬는다
  t = t.replace(/([가-힣]+)에 따른\s+/g, (m, w) => `${withInstrumentalKo(w)} 인해 `);
  t = t.replace(/(지적|고장|문제|누수|소음|이상)\s*발생/g, (m, w) => `${withSubjectParticle(w)} 생겼어요`);
  t = t.replace(/\s*및\s*/g, ', ');
  t = t.replace(/노후화\s*[.!?]?$/, '노후화됐어요.');
  t = t.replace(/완료\s*[.!?]?$/, '마쳤어요.');
  t = tidy(t).replace(/\s+([,.!?])/g, '$1').replace(/,\s*,/g, ',');
  if (t && !/[.!?]$/.test(t)) t = `${t}.`;
  return t;
}

/** 원문을 줄·문장·라벨 단위로 잘게 나눠 구어체 소재 목록으로 만든다 */
function spokenPieces(text) {
  const pieces = [];
  const lines = String(text || '')
    .replace(/\r/g, '\n')
    .split(/\n+/)
    .flatMap((line) => line.split(/(?<=[.!?。！？])\s+|(?<=[가-힣])\s*(?=(?:증상|원인|결과|특징|주의|방법|해결)\s*[:：])/));
  for (const sentence of lines) {
    const chunks = String(sentence).split(/(?<=[.!?。！？])\s+|\s+(?=(?:증상|원인|결과|특징|주의|방법|해결|시공|작업)\s*[:：])/);
    for (const ch of chunks) {
      const raw = String(ch).trim();
      // 사진 캡션("3. ... 모습입니다")·체크리스트("✓ ...")·Q&A 라벨은 성우 대사 소재에서 뺀다
      if (/^(?:\d+\.|✓|✔|Q\d+[.)]?|A\s*[.)]|\[|【)/.test(raw)) continue;
      const c = toSpokenKorean(raw).replace(/\s+/g, ' ').replace(/^(?:증상은|원인은|결과는)\s*/, '').trim();
      if (charLen(c) < 14) continue;
      if (/^(안녕하세요|저희 대한승강기)/.test(c)) continue;
      if (/모습(이에요|이었어요|입니다)|사진입니다|박스를 개봉/.test(c)) continue;
      if (!pieces.some((u) => u.includes(c) || c.includes(u))) pieces.push(c);
    }
  }
  return pieces;
}

function pickTopic(title, text) {
  const first = tidy(String(title || '').split(/[|｜\-–—:]/)[0]) || tidy(title);
  const stop = new Set([
    '강서구', '강동구', '서울', '부산', '빌라', '아파트', '주택', '상가', '오피스텔', '건물', '고장', '교체', '수리',
    '현장', '후기', '해결', '지적', '신품', '사례', '문제', '점검', '정기검사', '대한승강기', '엘리베이터', '승강기',
    '안녕하세요', '대표입니다', '작업', '완료', '진행',
  ]);
  const toks = (first.match(/[가-힣A-Za-z0-9]{2,}/g) || []).filter((w) => !stop.has(w) && charLen(w) <= 10);
  const ranked = toks
    .map((w) => ({ w, score: (String(text).split(w).length - 1) * 10 + charLen(w) }))
    .sort((a, b) => b.score - a.score);
  return ranked[0]?.w || '엘리베이터';
}

function clipSpoken(text, max) {
  const chars = [...tidy(text)];
  if (chars.length <= max) return chars.join('');
  const slice = chars.slice(0, max).join('');
  const cut = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('? '), slice.lastIndexOf('! '), slice.lastIndexOf(', '), slice.lastIndexOf(' '));
  const clipped = cut >= Math.floor(max * 0.5) ? slice.slice(0, cut) : slice;
  return clipped.replace(/[\s,.;:!?]+$/g, '').trim();
}

function fitNarration(core, charsPerScene, extras = []) {
  const [min, max] = charsPerScene;
  let t = tidy(core);
  if (!t) return '';
  if (charLen(t) > max) {
    const parts = t.split(/(?<=[.!?])\s+/).filter(Boolean);
    let acc = '';
    for (const part of parts) {
      const cand = acc ? `${acc} ${part}` : part;
      if (charLen(cand) <= max) acc = cand;
      else break;
    }
    t = acc || clipSpoken(t, max);
  }
  const pads = [...extras, ...rotatedPads(0)];
  for (const p of pads) {
    if (charLen(t) >= min) break;
    const cand = `${t} ${p}`.trim();
    if (charLen(cand) <= max) t = cand;
  }
  if (charLen(t) > max) t = clipSpoken(t, max);
  if (t && !/[.!?]$/.test(t) && charLen(t) < max) t = `${t}.`;
  return t;
}

/** 리드 문장 + 원문 소재를 목표 글자 수(범위)에 맞춰 자연스럽게 조합 */
function buildContentNarration(lead, phrase, charsPerScene, extras = []) {
  const [min, max] = charsPerScene;
  const candidates = [];
  if (phrase) {
    candidates.push(`${lead} ${phrase}`);
    candidates.push(phrase);
    if (charLen(phrase) > max) candidates.push(clipSpoken(phrase, max));
  }
  candidates.push(lead);
  for (const c of candidates) {
    let t = tidy(c);
    if (charLen(t) > max) continue;
    if (charLen(t) < min) t = fitNarration(t, charsPerScene, extras);
    if (charLen(t) >= min && charLen(t) <= max) {
      if (!/[.!?]$/.test(t) && charLen(t) < max) t = `${t}.`;
      return t;
    }
  }
  return fitNarration(lead, charsPerScene, extras);
}

// ── v1.3.0 규칙 기반 대본: 현장 전문가가 말하듯 자연스러운 구어체 + 1초에 꽂히는 쇼츠 카피 ──
const ROLE_TITLES = { hook: '훅', situation: '상황', cause: '원인', core: '해결·핵심', tip: '추가 포인트', result: '결과', cta: '안내 (CTA)' };
const ROLE_MOTIONS = { hook: 'zoom-in', situation: 'zoom-out', cause: 'pan', core: 'pan', tip: 'zoom-out', result: 'zoom-in', cta: 'zoom-out' };

const COPY_STOP = new Set([
  '그리고', '하지만', '그래서', '때문에', '있습니다', '합니다', '했습니다', '드립니다', '입니다', '이에요', '있어요', '없어요', '해요', '돼요', '거예요', '예요',
  '대한', '이번', '현장', '오늘', '저희', '여러분', '정말', '아주', '다음', '이런', '저런', '그런', '모든', '통해', '위해', '에서', '으로', '보다', '까지', '부터',
  '것은', '것을', '수가', '수도', '있는', '없는', '같은', '다른', '우리', '대해', '관련', '이유', '경우', '때문', '모습', '기존', '내부', '장기간', '사용', '따른',
  '발생', '완료', '진행', '작업', '및', '후', '전', '때', '거', '수', '등', '더', '잘', '한', '두', '세', '네', '매우', '조금', '정도', '부분', '위한', '통한',
  '빌라', '아파트', '주택', '상가', '오피스텔', '건물', '엘리베이터', '승강기', '고장', '중', '위', '내', '외', '함께', '다시', '바로', '이런', '어떤',
]);

function findLabeled(text, label) {
  const m = String(text || '').match(new RegExp(`${label}\\s*[:：]\\s*([^\\n]+)`));
  if (!m) return '';
  return tidy(m[1].split(/\s*(?:증상|원인|결과|특징|주의|방법)\s*[:：]/)[0]).slice(0, 120);
}

function contentTokens(str) {
  const out = [];
  for (const raw of String(str || '').split(/[\s,·/()\[\]{}「」『』"'“”‘’!?;:]+/)) {
    let t = tidy(raw).replace(/[.]+$/g, '');
    if (!t) continue;
    t = t.replace(/(은|는|이|가|을|를|의|에|에서|으로|로|와|과|도|만|까지|부터|에게|한테|처럼|보다)$/g, '');
    t = t.replace(/(이에요|예요|해요|돼요|입니다|했습니다)$/g, '');
    if (charLen(t) < 2 || charLen(t) > 10) continue;
    if (/^\d+$/.test(t)) continue;
    if (COPY_STOP.has(t)) continue;
    out.push(t);
  }
  return out;
}

function withInstrumental(word) {
  const t = tidy(word);
  if (!t) return '';
  if (/[로]$/.test(t)) return t;
  const last = t[t.length - 1];
  const code = last ? last.charCodeAt(0) - 0xac00 : -1;
  if (code >= 0 && code <= 11171) {
    const jong = code % 28;
    return jong !== 0 && jong !== 8 ? `${t}으로` : `${t}로`; // 받침 없거나 ㄹ(8) 이면 '로'
  }
  return `${t}로`;
}

/** 규칙 기반 '1초 카피' 자막 — 대사를 자르지 않고 핵심 명사·숫자로 짧게 압축한다 */
function buildLocalCopies({ topic, text, includeOutro = true, outroText = '' }) {
  const topicKey = tidy(topic);
  const topicShort = truncate(topicKey, 13);
  const notTopic = (t) => t && !t.includes(topicKey) && !topicKey.includes(t);
  const symptom = findLabeled(text, '증상');
  const cause = findLabeled(text, '원인');
  const result = findLabeled(text, '결과');
  const out = {};

  // 1) 훅: 점검 1순위, {주제}!
  out.hook = { text: `점검 1순위,\n${topicShort}!`, highlights: ['1순위', topicShort] };

  // 2) 상황: 증상의 핵심 두 단어로 질문형 카피
  const symTokens = contentTokens(symptom).filter(notTopic);
  if (symTokens.length >= 2) {
    const key = truncate(symTokens.slice(-2).join(' '), 14);
    out.situation = { text: `${key}\n어떻게 해결했을까?`, highlights: charLen(key) <= 12 ? [key] : [] };
  } else if (symTokens.length === 1) {
    const key = truncate(symTokens[0], 14);
    out.situation = { text: `${key}\n어떻게 해결했을까?`, highlights: charLen(key) <= 12 ? [key] : [] };
  } else {
    out.situation = { text: `${topicShort}\n이렇게 해결했어요!`, highlights: [topicShort] };
  }

  // 3) 원인
  const causeTokens = contentTokens(cause).filter(notTopic);
  if (causeTokens.length) {
    const key = causeTokens.slice(-2).join(' ');
    out.cause = { text: `원인은 바로\n${truncate(key + '!', 14)}`, highlights: charLen(key) <= 12 ? [key] : [] };
  } else {
    out.cause = { text: '원인은 따로\n있더라고요!', highlights: [] };
  }

  // 4) 핵심 해결책 + 5) 결과 테스트
  const allResult = contentTokens(result);
  const resultTokens = allResult.filter(notTopic);
  if (resultTokens.length) {
    const solTokens = resultTokens.filter((t) => t !== '테스트').slice(0, 2);
    const solKey = solTokens.join(' ');
    const l1 = solTokens.length ? withInstrumental(solKey) : topicShort;
    let l2 = '';
    let hl2 = '';
    const tIdx = allResult.findIndex((t) => t === '테스트');
    if (tIdx >= 0) {
      const prev = tIdx > 0 ? allResult[tIdx - 1] : '';
      if (prev && prev !== '통화' && prev !== '비상벨') {
        l2 = `${prev} 테스트까지!`;
        hl2 = `${prev} 테스트`;
      } else if (allResult.includes('통화')) {
        l2 = '통화 테스트까지!';
        hl2 = '통화 테스트';
      } else {
        l2 = '테스트까지 완료!';
        hl2 = '테스트';
      }
    } else if (resultTokens.includes('교체')) {
      l2 = '깔끔하게 교체 완료!';
      hl2 = '교체 완료';
    } else {
      l2 = '테스트까지 완료!';
      hl2 = '테스트';
    }
    const hls = [];
    if (solKey && charLen(solKey) <= 12) hls.push(solKey);
    if (hl2 && !hls.some((x) => hl2.includes(x))) hls.push(hl2);
    out.core = { text: `${truncate(l1, 14)}\n${truncate(l2, 14)}`, highlights: hls.slice(0, 3) };
    if (allResult.includes('통화') && allResult.includes('테스트')) out.result = { text: '실제 통화까지\n테스트 완료!', highlights: ['실제 통화', '테스트 완료'] };
    else if (allResult.includes('작동') || allResult.includes('테스트')) out.result = { text: '작동 확인까지\n완료!', highlights: ['작동 확인'] };
    else out.result = { text: '작업 완료 후\n직접 확인까지!', highlights: ['직접 확인'] };
  } else {
    out.core = { text: `핵심은 바로\n${truncate(topicShort + '!', 14)}`, highlights: [topicShort] };
    out.result = { text: '작업 후 테스트\n완료!', highlights: ['테스트'] };
  }

  // 6) 팁: 체크리스트 개수 활용
  const nM = String(text || '').match(/(\d+)\s*가지/);
  out.tip = nM
    ? { text: `작업 전 필수 체크\n${nM[1]}가지!`, highlights: ['필수 체크', `${nM[1]}가지`] }
    : { text: '작업 전에\n이것만 체크!', highlights: ['이것만'] };

  // 7) 아웃트로: 고정 안내 문구
  if (includeOutro === false) {
    out.cta = { text: '자세한 내용은\n블로그에서 확인!', highlights: ['블로그'] };
  } else {
    out.cta = { text: wrapBalanced(tidy(outroText) || OUTRO_PHRASE, 13), highlights: ['고정댓글', '블로그'] };
  }
  // 자막에 실제로 들어 있는 강조어만 남긴다
  for (const k of Object.keys(out)) out[k].highlights = (out[k].highlights || []).filter((w) => w && out[k].text.includes(w)).slice(0, 3);
  return out;
}

export function buildLocalScript({
  title = '',
  text = '',
  images = [],
  url = '',
  targetDurationSec,
  templateId,
  targetPlatform,
  aspectMode,
  includeOutro = true,
  outroText = '',
} = {}) {
  const profile = durationProfile(targetDurationSec);
  const charsPerScene = profile.charsPerScene;
  const cleanTitle = stripUnspeakable(title) || '대한승강기 현장 이야기';
  const topic = pickTopic(cleanTitle, text);

  // 원문 문장을 구어체로 바꿔 소재로 쓴다
  const spoken = spokenPieces(text);
  const phrases = [...spoken];
  for (const s of spoken) {
    if (charLen(s) > charsPerScene[1]) {
      for (const part of s.split(/(?<=[,.!?])\s+/)) {
        const p = tidy(part);
        if (charLen(p) >= 18 && !phrases.includes(p)) phrases.push(p);
      }
    }
  }
  let cursor = 0;
  const nextPhrase = () => {
    if (!phrases.length) return '';
    const p = phrases[cursor % phrases.length];
    cursor += 1;
    return p;
  };

  const rolesByProfile = {
    short: ['hook', 'core', 'tip', 'cta'],
    medium: ['hook', 'situation', 'core', 'result', 'cta'],
    long: ['hook', 'situation', 'cause', 'core', 'tip', 'result', 'cta'],
  };
  const roles = rolesByProfile[profile.key] || rolesByProfile.medium;
  const copies = buildLocalCopies({ topic, text, includeOutro, outroText });

  // 현장 전문가가 말로 설명하듯 자연스러운 구어체 리드 (요약·보고서투 금지)
  const leads = {
    hook: [`${topic}, 갑자기 안 되면 정말 당황스럽잖아요.`, `혹시 ${topic} 때문에 고민하고 계셨나요?`],
    situation: ['이번 현장은 이런 문제로 연락 주신 사례인데요.', '현장에 가 보니 상태가 생각보다 좋지 않았어요.'],
    cause: ['알고 보면 원인은 의외로 간단한 경우가 많아요.', '무작정 새 걸로 바꾸기 전에 원인부터 봐야 해요.'],
    core: ['그래서 이번엔 확실하게 손봤어요.', '실제로 점검해 보니 해결 방법이 뚜렷하더라고요.'],
    tip: ['여기서 꿀팁 하나 알려드릴게요.', '작업 전에 이것만 기억해 두셔도 큰 도움이 돼요.'],
    result: ['작업이 끝난 뒤에는 직접 테스트까지 해 봐야 끝이에요.', '이렇게 정리하고 나니 속이 다 시원하더라고요.'],
    cta: ['궁금한 점이 있으시면 언제든 편하게 문의해 주세요.', '도움이 되셨다면 좋아요와 구독도 부탁드려요.'],
  };
  const hookExtras = ['끝까지 보시면 도움 될 거예요.', '지금부터 차분히 알려드릴게요.'];
  const outro = tidy(outroText) || OUTRO_PHRASE;
  const ctaCore = includeOutro === false
    ? '궁금한 점이 있으시면 언제든 편하게 문의해 주세요. 상담은 대한승강기 블로그에서 확인해 보세요.'
    : `궁금한 점이 있으시면 언제든 편하게 문의해 주세요. ${outro}`;
  const ctaExtras = ['도움이 되셨다면 좋아요도 부탁드려요.', '구독해 두시면 놓치지 않아요.'];

  const raw = [];
  for (let idx = 0; idx < roles.length; idx += 1) {
    const role = roles[idx];
    const copy = copies[role] || { text: `${truncate(topic, 13)}\n핵심 포인트`, highlights: [] };
    const subtitle = copy.text;
    const subtitleHighlights = copy.highlights;
    if (role === 'hook') {
      const phrase = nextPhrase();
      const first = buildContentNarration(leads.hook[0], phrase, charsPerScene, hookExtras);
      const narration = charLen(first) >= charsPerScene[0] ? first : fitNarration(leads.hook[1], charsPerScene, hookExtras);
      raw.push({ role, title: ROLE_TITLES.hook, narration, subtitle, motion: ROLE_MOTIONS.hook, highlightWords: subtitleHighlights });
      continue;
    }
    if (role === 'cta') {
      raw.push({
        role,
        title: ROLE_TITLES.cta,
        narration: fitNarration(ctaCore, charsPerScene, ctaExtras),
        subtitle,
        motion: ROLE_MOTIONS.cta,
        highlightWords: subtitleHighlights,
      });
      continue;
    }
    const pool = leads[role] || leads.core;
    const lead = pool[idx % pool.length];
    const phrase = nextPhrase();
    const extras = rotatedPads(idx + 2);
    const narration = phrase
      ? buildContentNarration(lead, phrase, charsPerScene, extras)
      : fitNarration(`${lead} ${topic} 관련해서 꼭 챙겨야 할 부분이에요.`, charsPerScene, extras);
    raw.push({
      role,
      title: ROLE_TITLES[role] || '장면',
      narration,
      subtitle,
      motion: ROLE_MOTIONS[role] || 'pan',
      highlightWords: subtitleHighlights,
    });
  }

  const scenes = raw.map((s, i) => ({
    title: s.title,
    narration: s.narration,
    subtitle: s.subtitle,
    imageUrl: images.length ? (typeof images[i % images.length] === 'string' ? images[i % images.length] : images[i % images.length].url) : '',
    motion: s.motion,
    durationSec: estimateDuration(s.narration),
    highlightWords: (s.highlightWords || []).length ? s.highlightWords : extractHighlightWords(s.subtitle, s.narration, i === 0 ? topic : ''),
    auxSubtitle: i === raw.length - 1 ? '👉 고정댓글·블로그 확인' : defaultAuxSubtitle(i, raw.length),
    auxEnabled: true,
    fitMode: 'auto',
  }));
  const keywords = extractKeywords(text, cleanTitle, 9);
  const platform = platformById(targetPlatform);
  const bgm = normalizeBgmRecommendation(null, recommendBgm({ title: cleanTitle, text }));
  return {
    ok: true,
    provider: 'local-fallback',
    model: null,
    title: cleanTitle,
    targetDurationSec: profile.targetSec,
    durationProfile: profileInfo(profile),
    templateId: normalizeTemplateId(templateId),
    targetPlatform: platform.id,
    platformInfo: { id: platform.id, name: platform.name, recommendedSec: platform.recommendedSec, recommendedLabel: platform.recommendedLabel },
    aspectMode: normalizeAspectMode(aspectMode),
    recommendedBgm: bgm,
    outro: { included: includeOutro !== false, phrase: outro },
    scenes,
    metadata: buildMetadata({ title: cleanTitle, text, scenes, rawMeta: {}, url, keywords }),
    warning: null,
  };
}

function buildPrompt({ title, text, images, url, profile, templateId, targetPlatform, includeOutro = true, outroText = '' }) {
  const p = profile || durationProfile(TARGET_DURATION_DEFAULT);
  const [minSc, maxSc] = p.sceneRange;
  const [minCh, maxCh] = p.charsPerScene;
  const [minSec, maxSec] = p.secPerScene;
  const tpl = templateById(templateId);
  const plat = platformById(targetPlatform);
  const pct = (v) => Math.round(v * 100);
  const outro = tidy(outroText) || OUTRO_PHRASE;
  const imageList = images.map((im, i) => `[${i}] ${truncate(im.name || im.url, 110)}`).join('\n') || '(사진 없음)';
  return `당신은 대한승강기(엘리베이터 수리·교체·유지관리 전문 업체)의 유튜브 쇼츠·인스타 릴스·네이버 클립 전문 PD입니다.
아래 네이버 블로그 글을 읽고, 목표 길이 ${p.targetSec}초(${p.label})의 세로형(9:16) 쇼츠 영상 대본을 JSON 으로만 답하세요. 설명 문장이나 마크다운 코드블록 없이 순수 JSON 만 출력하세요.

[블로그 글]
제목: ${title || '(제목 없음)'}
주소: ${url || '(없음)'}
본문:
${truncate(text, 6000)}

[사용 가능한 사진 목록]
${imageList}

[이번 영상 설정]
- 비주얼 템플릿: ${tpl.name} — ${tpl.desc}
- 타깃 플랫폼: ${plat.name} (${plat.recommendedLabel}) — 좋아요·댓글·제목 UI 가 화면 상단 ${pct(plat.safe.top)}% · 하단 ${pct(plat.safe.bottom)}% · 우측 ${pct(plat.safe.right)}% 를 가리므로 자막과 문구는 짧고 핵심만 담으세요.

[목표 영상 길이 — ${p.label} (${p.targetSec}초)]
- 씬(scenes)은 ${minSc}~${maxSc}개(권장 ${p.sceneCount}개)로 구성하세요. 구성: ${p.structure}
- 각 씬 narration 은 성우가 읽을 자연스러운 구어체 1~2문장으로, 공백 포함 ${minCh}~${maxCh}자 내외(씬당 약 ${minSec}~${maxSec}초).
- 전체 분위기: ${p.pace}. 과장 없이 블로그 사실에 근거해 쓰세요.

[대본(narration) 말투 — 진짜 현장 전문가가 말로 설명하듯]
- 요약·보고서투·AI 말투를 완전히 버리세요. "~포인트가 있어요", "~에 대해 알아볼게요", "~내용입니다", "~정리해 드릴게요", "~살펴보겠습니다", "~부분입니다" 같은 표현 금지.
- 보고서체(~합니다, ~되었습니다, ~입니다) 금지. 실제 엘리베이터 기사가 건물주·관리자에게 옆에서 말 걸듯 친근한 해요체로 쓰세요.
- 좋은 예: "빌라 엘리베이터 비상통화장치, 갑자기 안 되면 당황스럽잖아요.", "실제로 점검해 보니 원인은 의외로 간단했습니다.", "여기서 꿀팁 하나 알려드릴게요.", "작업 끝나고 통화 테스트까지 직접 해 봤어요."
- 씬이 바뀔 때 앞 씬 내용을 자연스럽게 이어받으세요("그래서", "그런데", "여기서", "작업해 보니" 등). 같은 어미·문장 구조를 반복하지 마세요.
- TTS 가 어색하게 읽는 괄호·이모지·해시태그·영문 약어 남발은 넣지 마세요. 숫자와 전문 용어는 읽기 쉽게 풀어 주세요.
- 1번 씬은 2초 안에 시선을 끄는 질문이나 공감 문장으로 시작하고, 마지막 씬은 상담·블로그 안내로 자연스럽게 마무리하세요.

[자막(subtitle) — 소리 끄고 봐도 1초 만에 꽂히는 쇼츠 카피]
- narration 을 그대로 잘라낸 문장이 아니라, 소리 끄고 보는 시청자도 1초 만에 핵심이 꽂히는 짧고 직관적인 한국어 쇼츠 카피를 쓰세요.
- 주어·서술어·조사를 덜어낸 명사형·구어체 카피, 느낌표·질문 활용. 음절을 아끼고 리듬을 살리세요.
- 좋은 예: "점검 1순위, 비상통화장치!", "이 부품만 갈면 끝!", "원인은 모듈 노후화!", "작업 후엔 통화 테스트!", "자세한 건 고정댓글 확인!"
- 각 씬 subtitle 은 정확히 2줄, 각 줄 13자 이내(공백 포함), "\\n" 으로 구분하세요. 두 줄 길이는 비슷하게 맞추세요.
- narration(성우 대사)은 subtitle 을 그대로 읽지 말고, 같은 내용을 시청자에게 자연스럽게 풀어 설명하세요.

[강조 단어 highlightWords]
- 각 씬 subtitle 안에서 시청자 눈에 꽂혀야 할 핵심 키워드·숫자 1~3개를 subtitle 에 실제로 들어 있는 문자열 그대로 배열로 넣으세요. (예: ["비상통화장치", "1순위"], ["모듈 노후화"])
- 너무 흔한 단어("이거", "현장", "작업")는 빼고, 핵심 명사와 숫자를 고르세요.

[예능 보조자막 auxSubtitle]
- 메인 자막과 별개로 화면 위쪽에 뜨는 짧은 리액션·포인트 자막입니다. 이모지 1개로 시작하는 5~14자 문구로 쓰세요.
- 예: "💡 핵심 포인트!", "⚠️ 이거 놓치면 손해", "🔥 실제 해결 사례", "📌 꼭 체크하세요", "✅ 이렇게 해결!"

[아웃트로 고정 문구]
${includeOutro === false ? '- 아웃트로 고정 문구("고정댓글이나 블로그에서 확인")는 넣지 마세요.' : `- 마지막 씬 narration 과 subtitle 에 "${outro}" 안내 문구를 반드시 포함하세요. subtitle 은 두 줄로 자연스럽게 나눠 담으세요.`}

[추천 BGM — metadata.recommendedBgm]
- 블로그 글의 톤을 판단해 가장 어울리는 BGM 을 고르세요: 긴급·수리정보 → "bright", 일상·꿀팁 → "calm", 신뢰·홍보·브랜드 → "cinematic".
- "bgmVolume" 은 0.08~0.16 사이, "reason" 은 한 줄 이유.

[그 밖의 규칙]
- 각 씬 title 은 관리용 짧은 제목(20자 이내).
- 각 씬 motion 은 "zoom-in" | "zoom-out" | "pan" 중 하나.
- 각 씬 durationSec 은 narration 길이에 맞춘 예상 초(3~${maxSec} 사이 숫자).
- 각 씬 imageIndex 는 위 사진 목록의 번호(0부터). 장면 내용과 가장 어울리는 사진을 고르고, 부족하면 순환 사용.
- 과장·허위·확정되지 않은 가격/수치는 쓰지 말 것. 블로그에 없는 사실을 지어내지 말 것.

[메타데이터 규칙]
- youtube.title: 클릭을 부르지만 과장 없는 제목, 끝에 #Shorts 포함, 95자 이내.
- youtube.description: 2~4문장 요약 + 상담 안내 + 해시태그.
- youtube.tags: 검색에 도움되는 한국어 태그 배열(해시태그 # 없이, 최대 15개).
- instagram.caption: 친근한 2~3문장 캡션(해시태그는 hashtags 배열로 따로).
- instagram.hashtags: 배열(최대 12개, # 포함).
- naver.title / naver.description / naver.hashtags: 네이버 클립용.

[출력 JSON 스키마]
{
  "scenes": [
    { "title": "...", "narration": "...", "subtitle": "첫째 줄\\n둘째 줄", "highlightWords": ["핵심", "숫자"], "auxSubtitle": "💡 핵심 포인트!", "imageIndex": 0, "motion": "zoom-in", "durationSec": 5 }
  ],
  "metadata": {
    "recommendedBgm": { "bgmId": "bright", "bgmVolume": 0.14, "reason": "한 줄 이유" },
    "youtube": { "title": "...", "description": "...", "tags": ["..."], "hashtags": ["#..."] },
    "instagram": { "caption": "...", "hashtags": ["#..."] },
    "naver": { "title": "...", "description": "...", "hashtags": ["#..."] }
  }
}`;
}

function extractJson(text) {
  let s = String(text || '').trim();
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try {
    return JSON.parse(s);
  } catch {
    const start = s.indexOf('{');
    const end = s.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(s.slice(start, end + 1));
    }
    throw new Error('AI 응답에서 JSON 을 찾지 못했습니다.');
  }
}

async function callGeminiModel({ model, apiKey, prompt, timeoutMs = 40000 }) {
  const base = (process.env.GEMINI_API_BASE || 'https://generativelanguage.googleapis.com').replace(/\/$/, '');
  const endpoint = `${base}/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.8,
          topP: 0.95,
          maxOutputTokens: 2048,
          responseMimeType: 'application/json',
        },
        safetySettings: [
          { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_ONLY_HIGH' },
          { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_ONLY_HIGH' },
          { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_ONLY_HIGH' },
          { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_ONLY_HIGH' },
        ],
      }),
    });
    const raw = await res.text();
    let data = null;
    try {
      data = JSON.parse(raw);
    } catch {
      /* fallthrough */
    }
    if (!res.ok) {
      const apiMsg = data?.error?.message || raw.slice(0, 200) || `HTTP ${res.status}`;
      const err = new Error(apiMsg);
      err.status = res.status;
      throw err;
    }
    if (data?.promptFeedback?.blockReason) {
      throw new Error(`안전 필터 차단: ${data.promptFeedback.blockReason}`);
    }
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const text = parts.map((p) => p.text || '').join('');
    if (!text) throw new Error('AI 응답이 비어 있습니다.');
    return extractJson(text);
  } finally {
    clearTimeout(timer);
  }
}

export async function generateScript({
  text,
  title = '',
  images = [],
  url = '',
  apiKey,
  model,
  targetDurationSec,
  templateId,
  targetPlatform,
  aspectMode,
  includeOutro = true,
  outroText = '',
} = {}) {
  const cleanText = tidy(text);
  const profile = durationProfile(targetDurationSec);
  if (charLen(cleanText) < 30) {
    throw new HttpError(400, '대본을 만들려면 블로그 본문이나 텍스트를 30자 이상 입력해 주세요.');
  }
  const imageList = (Array.isArray(images) ? images : [])
    .map((im) => (typeof im === 'string' ? { url: im, name: im } : { url: im?.url || im?.src || '', name: im?.name || im?.url || '' }))
    .filter((im) => im.url);

  const tplId = normalizeTemplateId(templateId);
  const platId = normalizePlatform(targetPlatform);
  const platform = platformById(platId);
  const aspect = normalizeAspectMode(aspectMode);
  const wantOutro = includeOutro !== false;
  const outro = tidy(outroText) || OUTRO_PHRASE;
  const topic = pickTopic(stripUnspeakable(title) || '', cleanText);
  const autoBgm = recommendBgm({ title, text: cleanText });
  const platformInfo = { id: platform.id, name: platform.name, recommendedSec: platform.recommendedSec, recommendedLabel: platform.recommendedLabel };

  const key = String(apiKey || process.env.GEMINI_API_KEY || '').trim();
  const wantedModel = typeof model === 'string' && /^[a-zA-Z0-9.\-]+$/.test(model.trim()) ? model.trim() : '';
  const envModels = String(process.env.GEMINI_MODELS || '')
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);
  const models = [...new Set([wantedModel, ...envModels, ...DEFAULT_GEMINI_MODELS].filter(Boolean))];

  const local = buildLocalScript({
    title,
    text: cleanText,
    images: imageList,
    url,
    targetDurationSec: profile.targetSec,
    templateId: tplId,
    targetPlatform: platId,
    aspectMode: aspect,
    includeOutro: wantOutro,
    outroText: outro,
  });

  if (!key) {
    return {
      ...local,
      warning: `Gemini API 키가 설정되지 않아 규칙 기반 기본 대본(${profile.label})을 만들었습니다. 설정에서 API 키를 입력하면 AI가 더 자연스러운 대본을 만듭니다.`,
    };
  }

  const prompt = buildPrompt({
    title,
    text: cleanText,
    images: imageList,
    url,
    profile,
    templateId: tplId,
    targetPlatform: platId,
    includeOutro: wantOutro,
    outroText: outro,
  });
  const errors = [];
  for (const m of models) {
    try {
      const data = await callGeminiModel({ model: m, apiKey: key, prompt });
      // 목표 길이(30~60초)에 맞는 씬 수(최대 8씬까지)를 그대로 살린다
      let scenes = normalizeScenes(data.scenes || data.scene || data.shots, {
        images: imageList.map((im) => ({ url: im.url })),
        title,
        text: cleanText,
        maxScenes: profile.sceneRange[1],
        includeOutro: wantOutro,
        outroText: outro,
        topic,
        countHint: profile.sceneCount,
      });
      if (scenes.length < 3) throw new Error('AI 가 만든 씬이 너무 적습니다.');
      if (scenes.length > profile.sceneRange[1]) scenes = scenes.slice(0, profile.sceneRange[1]);
      // 씬 길이 총합이 목표 길이를 크게 넘으면 부드럽게 줄인다
      const total = scenes.reduce((a, s) => a + s.durationSec, 0);
      if (total > profile.targetSec * 1.25) {
        const ratio = (profile.targetSec * 1.15) / total;
        scenes = scenes.map((s) => ({ ...s, durationSec: Math.round(Math.max(2.8, s.durationSec * ratio) * 10) / 10 }));
      }
      const metadata = buildMetadata({
        title: data.title || title,
        text: cleanText,
        scenes,
        rawMeta: data.metadata || {},
        url,
      });
      const recommendedBgm = normalizeBgmRecommendation(data?.metadata?.recommendedBgm || data?.recommendedBgm, autoBgm);
      return {
        ok: true,
        provider: 'gemini',
        model: m,
        title: tidy(data.title || title) || local.title,
        targetDurationSec: profile.targetSec,
        durationProfile: profileInfo(profile),
        templateId: tplId,
        targetPlatform: platId,
        platformInfo,
        aspectMode: aspect,
        recommendedBgm,
        outro: { included: wantOutro, phrase: outro },
        scenes,
        metadata,
        warning: null,
      };
    } catch (err) {
      errors.push(`${m}: ${err?.message || err}`);
      // 키 오류(400/401/403)는 다른 모델에서도 똑같이 실패하므로 중단
      if (err?.status === 400 && /API key not valid|API_KEY_INVALID|invalid api key/i.test(err.message)) break;
      if (err?.status === 401 || err?.status === 403) break;
    }
  }
  return {
    ...local,
    warning: `Gemini 호출에 실패해 기본 대본으로 대체했습니다. (${truncate(errors.join(' / '), 220)})`,
    geminiErrors: errors,
  };
}

export { buildMetadata, normalizeScenes, makeSubtitle, splitTitleLines, estimateDuration, splitSentences };
