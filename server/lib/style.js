// v1.3.0 — 슈퍼쇼츠급 연출 스타일 엔진
// - 비주얼 템플릿 4종 (모던 쇼츠형 / 뉴스·정보형 / 예능·리액션형 / 깔끔 카드형)
// - 플랫폼별 세이프존 (유튜브 쇼츠 / 인스타 릴스 / 네이버 클립) → 자막·보조자막·배너 좌표 자동 조정
// - 자동 비율 맞춤 (auto: 가로·정사각 → blur-fit, 세로 → cover-zoom)
// - FFmpeg/libass ASS 자막 빌더 (글래스 박스·키워드 강조·예능 보조자막·훅 배너·카드 프레임)
// 미리보기(React)는 이 파일이 계산한 layout(px, 720×1280 기준)을 그대로 % 로 환산해 같은 위치에 그린다.

export const W = 720;
export const H = 1280;

export const OUTRO_PHRASE = '자세한 정보는 고정댓글이나 블로그에서 확인해 보세요!';

export const TEMPLATES = [
  {
    id: 'modern-shorts',
    name: '모던 쇼츠형',
    emoji: '✨',
    desc: '상단 그라데이션 훅 배너 + 반투명 글래스 자막 박스 + 모션 줌',
    highlightColor: '#FFD54A',
    accent: '#7C5CFF',
    accent2: '#FF4D8D',
    bannerStyle: 'gradient',
    subtitleStyle: 'glass',
  },
  {
    id: 'news-info',
    name: '뉴스/정보형',
    emoji: '📰',
    desc: '상단 속보 컬러 바 + 깔끔한 고대비 하단 자막 바',
    highlightColor: '#34E6C0',
    accent: '#E5383B',
    accent2: '#0E1A2B',
    bannerStyle: 'newsbar',
    subtitleStyle: 'news',
  },
  {
    id: 'variety-pop',
    name: '예능/리액션형',
    emoji: '🎉',
    desc: '상단 컬러 뱃지 + 말풍선 팝 컬러 보조자막 + 통통 튀는 강조',
    highlightColor: '#FF4D8D',
    accent: '#FF4D8D',
    accent2: '#FFE600',
    bannerStyle: 'badge',
    subtitleStyle: 'pop',
  },
  {
    id: 'clean-card',
    name: '깔끔 카드형',
    emoji: '🃏',
    desc: '둥근 카드 프레임 여백 레이아웃 + 미니멀 자막',
    highlightColor: '#3DE8C5',
    accent: '#0E1220',
    accent2: '#FFFFFF',
    bannerStyle: 'label',
    subtitleStyle: 'minimal',
  },
];

// 각 플랫폼 좋아요·댓글·제목 UI가 가리는 영역(화면 비율)과 권장 길이
export const PLATFORMS = [
  {
    id: 'youtube',
    name: '유튜브 쇼츠',
    emoji: '▶️',
    recommendedSec: 60,
    recommendedLabel: '~60초 권장',
    safe: { top: 0.08, bottom: 0.22, right: 0.12, left: 0.04 },
  },
  {
    id: 'instagram',
    name: '인스타 릴스',
    emoji: '📸',
    recommendedSec: 45,
    recommendedLabel: '~45초 권장',
    safe: { top: 0.12, bottom: 0.3, right: 0.15, left: 0.04 },
  },
  {
    id: 'naver',
    name: '네이버 클립',
    emoji: '🟢',
    recommendedSec: 60,
    recommendedLabel: '~60초 권장',
    safe: { top: 0.09, bottom: 0.2, right: 0.1, left: 0.04 },
  },
];

export const ASPECT_MODES = [
  { id: 'auto', name: '자동 맞춤 (추천)', desc: '가로·정사각 사진은 블러 배경 피팅, 세로 사진은 꽉 찬 모션' },
  { id: 'blur-fit', name: '블러 배경 피팅', desc: '어둡게 블러 처리한 9:16 배경 위에 원본 사진을 비율 유지로 배치' },
  { id: 'cover-zoom', name: '꽉 채우기 (Ken Burns)', desc: '9:16 화면을 가득 채우며 줌·팬 모션' },
];

export function normalizeTemplateId(v) {
  const s = String(v || '').trim();
  return TEMPLATES.some((t) => t.id === s) ? s : 'modern-shorts';
}

export function normalizePlatform(v) {
  const s = String(v || '').trim();
  return PLATFORMS.some((p) => p.id === s) ? s : 'youtube';
}

export function normalizeAspectMode(v) {
  const s = String(v || '').trim();
  return ASPECT_MODES.some((m) => m.id === s) ? s : 'auto';
}

export function platformById(id) {
  return PLATFORMS.find((p) => p.id === normalizePlatform(id));
}

export function templateById(id) {
  return TEMPLATES.find((t) => t.id === normalizeTemplateId(id));
}

/** auto: 9:16(0.5625)에 아주 가까운 사진만 꽉 채우고, 비율이 조금이라도 다르면(가로·정사각·3:4 등) 잘림 없이 blur-fit */
export const COVER_RATIO_RANGE = [0.51, 0.63];
export function resolveAspectMode(mode, width, height) {
  const m = normalizeAspectMode(mode);
  if (m !== 'auto') return m;
  if (!width || !height) return 'cover-zoom';
  const ratio = width / height;
  return ratio >= COVER_RATIO_RANGE[0] && ratio <= COVER_RATIO_RANGE[1] ? 'cover-zoom' : 'blur-fit';
}

// ── 레이아웃 (720×1280 px) ──────────────────────────────────────────────
export function resolveLayout(templateId, platformId) {
  const tid = normalizeTemplateId(templateId);
  const tpl = templateById(tid);
  const plat = platformById(platformId);
  const safe = {
    top: Math.round(H * plat.safe.top),
    bottom: Math.round(H * plat.safe.bottom),
    left: Math.round(W * plat.safe.left),
    right: Math.round(W * plat.safe.right),
  };
  const bannerTop = safe.top + 20;
  const marginL = safe.left + 14;
  const marginR = safe.right + 14;
  const base = {
    templateId: tid,
    platformId: plat.id,
    width: W,
    height: H,
    safe,
    marginL,
    marginR,
    bannerTop,
    highlightColor: tpl.highlightColor,
  };

  if (tid === 'news-info') {
    const banner = { x: 0, y: bannerTop, w: W, h: 96, tagW: 140 };
    const aux = { top: bannerTop + banner.h + 34, h: 62, fontPx: 32 };
    const marginV = Math.max(250, safe.bottom + 48);
    return { ...base, banner, aux, subtitle: { marginV, fontPx: 54, maxChars: 14 } };
  }
  if (tid === 'variety-pop') {
    const banner = { x: safe.left, y: bannerTop, w: 0, h: 68 };
    const aux = { top: bannerTop + banner.h + 46, h: 96, fontPx: 42 };
    const marginV = Math.max(292, safe.bottom + 48);
    return { ...base, banner, aux, subtitle: { marginV, fontPx: 64, maxChars: 14 } };
  }
  if (tid === 'clean-card') {
    const card = { x: 24, y: safe.top + 16, w: W - 48, h: 0, r: 40 };
    card.h = H - card.y - (safe.bottom + 20);
    card.h -= card.h % 2;
    const banner = { x: card.x + 30, y: card.y + 26, w: 0, h: 0 };
    const aux = { top: card.y + 86, h: 48, fontPx: 32 };
    const marginV = safe.bottom + 20 + 34;
    return { ...base, card, banner, aux, subtitle: { marginV, fontPx: 48, maxChars: 13 } };
  }
  // modern-shorts
  const banner = { x: 0, y: bannerTop, w: W, h: 150 };
  const aux = { top: bannerTop + banner.h + 54, h: 70, fontPx: 34 };
  const marginV = Math.max(286, safe.bottom + 48);
  return { ...base, banner, aux, subtitle: { marginV, fontPx: 58, maxChars: 14 } };
}

export function buildAllLayouts() {
  const out = {};
  for (const t of TEMPLATES) {
    out[t.id] = {};
    for (const p of PLATFORMS) out[t.id][p.id] = resolveLayout(t.id, p.id);
  }
  return out;
}

/** 자막 최대 줄 길이에 따른 폰트 크기 (미리보기·MP4 공통 규칙) */
export function subtitleFontSize(templateId, maxLen) {
  const tid = normalizeTemplateId(templateId);
  const n = Math.max(1, Number(maxLen) || 1);
  if (tid === 'news-info') return n <= 10 ? 58 : n <= 12 ? 52 : n <= 14 ? 46 : n <= 16 ? 40 : 36;
  if (tid === 'variety-pop') return n <= 8 ? 68 : n <= 10 ? 62 : n <= 12 ? 56 : n <= 14 ? 48 : n <= 16 ? 42 : 38;
  if (tid === 'clean-card') return n <= 10 ? 52 : n <= 12 ? 46 : n <= 14 ? 42 : n <= 16 ? 38 : 34;
  return n <= 8 ? 62 : n <= 10 ? 58 : n <= 12 ? 52 : n <= 14 ? 46 : n <= 16 ? 40 : 36;
}

// ── 텍스트 유틸 ─────────────────────────────────────────────────────────
export function assTime(sec) {
  const t = Math.max(0, Number(sec) || 0);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = Math.floor(t % 60);
  const cs = Math.floor((t - Math.floor(t)) * 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function hexToRgb(hex) {
  const h = String(hex || '#FFFFFF').replace('#', '').trim();
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, 'F').slice(0, 6);
  return { r: parseInt(full.slice(0, 2), 16) || 0, g: parseInt(full.slice(2, 4), 16) || 0, b: parseInt(full.slice(4, 6), 16) || 0 };
}
const h2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0').toUpperCase();

/** ASS 스타일 색상: &HAABBGGRR (alpha 0=불투명, 255=투명) — 스타일 줄에는 끝 & 를 붙이지 않는다 */
export function assColor(hex, alpha = 0) {
  const { r, g, b } = hexToRgb(hex);
  return `&H${h2(alpha)}${h2(b)}${h2(g)}${h2(r)}`;
}
/** 인라인 override 용 색상: &HBBGGRR& */
export function assBgr(hex) {
  const { r, g, b } = hexToRgb(hex);
  return `&H${h2(b)}${h2(g)}${h2(r)}&`;
}

export function lerpHex(a, b, t) {
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  const mix = (x, y) => h2(x + (y - x) * t);
  return `#${mix(A.r, B.r)}${mix(A.g, B.g)}${mix(A.b, B.b)}`;
}

function charLen(s) {
  return [...String(s || '')].length;
}

export function tidyText(s) {
  return String(s || '').replace(/\s+/g, ' ').trim();
}

export function truncateChars(s, max) {
  const chars = [...tidyText(s)];
  if (chars.length <= max) return chars.join('');
  return `${chars.slice(0, Math.max(1, max - 1)).join('')}…`;
}

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 자막/에모지 포함 텍스트를 ASS 안전하게 (중괄호·역슬래시 제거) */
export function assEscapeText(s) {
  return String(s ?? '')
    .replace(/\\/g, ' ')
    .replace(/\{/g, '(')
    .replace(/\}/g, ')')
    .replace(/[\r\n]+/g, ' ')
    .trim();
}

/** 글자 폭 근사 (한글=1em, 영문/숫자=0.58em, 이모지=1.2em) */
export function measureText(text, fontPx) {
  let w = 0;
  for (const ch of String(text || '')) {
    const cp = ch.codePointAt(0);
    if (cp === 0xfe0f || cp === 0x200d) continue;
    if (cp >= 0x1f000 || (cp >= 0x2600 && cp <= 0x27bf)) w += fontPx * 1.15;
    else if (cp < 0x2e80 && cp !== 0x20) w += fontPx * 0.58;
    else if (cp === 0x20) w += fontPx * 0.32;
    else w += fontPx * 0.96;
  }
  return w;
}

/** 균형 2줄 줄바꿈 (단어 경계 우선, 길면 음절 단위로 가운데 분할) */
export function wrapBalanced(text, maxEach = 13) {
  const t = tidyText(text).replace(/[.]+$/g, '').trim();
  if (!t) return '';
  if (charLen(t) <= maxEach) return t;
  const words = t.split(' ');
  if (words.length > 1) {
    let l1 = '';
    let l2 = '';
    const half = Math.ceil(charLen(t) / 2);
    for (const w of words) {
      const cand = l1 ? `${l1} ${w}` : w;
      if (!l2 && (charLen(cand) <= half + 1 || charLen(l1) === 0) && charLen(cand) <= maxEach + 1) l1 = cand;
      else l2 = l2 ? `${l2} ${w}` : w;
    }
    if (l2 && charLen(l1) <= maxEach + 1 && charLen(l2) <= maxEach + 1) return `${l1}\n${l2}`;
  }
  const chars = [...t];
  const mid = Math.ceil(chars.length / 2);
  const l1 = chars.slice(0, mid).join('').trim();
  const l2 = chars.slice(mid).join('').trim();
  return l2 ? `${truncateChars(l1, maxEach)}\n${truncateChars(l2, maxEach)}` : truncateChars(l1, maxEach);
}

export function normalizeHighlightWords(input) {
  let list = [];
  if (Array.isArray(input)) list = input;
  else if (typeof input === 'string') list = input.split(/[,，\n]/);
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    const w = String(raw ?? '').replace(/^[#\s]+|[#\s]+$/g, '').replace(/\s+/g, ' ').trim();
    if (!w || charLen(w) > 16) continue;
    const key = w.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(w);
    if (out.length >= 3) break;
  }
  return out;
}

export function cleanSubtitleLines(subtitle) {
  const raw = String(subtitle ?? '')
    .replace(/\r/g, '')
    .replace(/\\n/g, '\n')
    .replace(/[{}]/g, (m) => (m === '{' ? '(' : ')'))
    .replace(/[<>]/g, '')
    .trim();
  let lines = raw
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  if (lines.length === 0) return [' '];
  if (lines.length === 1 && charLen(lines[0]) > 15) {
    const wrapped = wrapBalanced(lines[0], 13);
    if (wrapped.includes('\n')) lines = wrapped.split('\n');
  }
  if (lines.length > 2) lines = [lines[0], lines.slice(1).join(' ')];
  return lines.slice(0, 2);
}

/** 한 줄의 강조 단어에 템플릿 포인트 컬러(+굵기) override 를 입힌다 */
export function markHighlights(line, words, templateId) {
  const list = normalizeHighlightWords(words).filter(Boolean);
  if (!list.length) return line;
  const tpl = templateById(templateId);
  const tag = `{\\b1\\c${assBgr(tpl.highlightColor)}}`;
  const sorted = [...list].sort((a, b) => charLen(b) - charLen(a));
  const re = new RegExp(sorted.map(escapeRegExp).join('|'), 'gi');
  let out = '';
  let last = 0;
  let m;
  while ((m = re.exec(line)) !== null) {
    if (m.index === re.lastIndex) re.lastIndex += 1;
    out += line.slice(last, m.index) + tag + m[0] + '{\\r}';
    last = m.index + m[0].length;
  }
  out += line.slice(last);
  return out;
}

// ── ASS 그리기 도형 ─────────────────────────────────────────────────────
function roundedRectPath(w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  if (rr <= 0) return `m 0 0 l ${w} 0 ${w} ${h} 0 ${h}`;
  const k = 0.5523;
  const t = rr * k;
  return [
    `m ${rr} 0`,
    `l ${w - rr} 0`,
    `b ${w - rr + t} 0 ${w} ${rr - t} ${w} ${rr}`,
    `l ${w} ${h - rr}`,
    `b ${w} ${h - rr + t} ${w - rr + t} ${h} ${w - rr} ${h}`,
    `l ${rr} ${h}`,
    `b ${rr - t} ${h} 0 ${h - rr + t} 0 ${h - rr}`,
    `l 0 ${rr}`,
    `b 0 ${rr - t} ${rr - t} 0 ${rr} 0`,
  ].join(' ');
}
void roundedRectPath;

function cornerPaths(r) {
  const k = 0.5523;
  const t = r * k;
  return {
    tl: `m 0 0 l ${r} 0 b ${r} ${r - t} ${r - t} ${r} 0 ${r} l 0 0`,
    tr: `m 0 0 l ${r} 0 l ${r} ${r} b ${r} ${r - t} ${t} 0 0 0`,
    bl: `m 0 0 b 0 ${t} ${r - t} ${r} ${r} ${r} l 0 ${r} l 0 0`,
    br: `m ${r} 0 l ${r} ${r} l 0 ${r} b ${t} ${r} ${r} ${t} ${r} 0`,
  };
}
void cornerPaths;

function styleLine({ name, size, primary, back = '&H00000000', outlineColour = '&H00000000', bold = -1, borderStyle = 1, outline = 3, shadow = 0, alignment = 2, mL = 30, mR = 30, mV = 0, spacing = 0 }) {
  return `Style: ${name},Noto Sans KR,${size},${primary},&H000000FF,${outlineColour},${back},${bold},0,0,0,100,100,${spacing},0,${borderStyle},${outline},${shadow},${alignment},${mL},${mR},${mV},1`;
}

function shape({ layer = 0, start = 0, end, x, y, path, color, alpha = 0 }) {
  return `Dialogue: ${layer},${assTime(start)},${assTime(end)},Shape,,0,0,0,,{\\an7\\pos(${Math.round(x)},${Math.round(y)})\\p1\\1c${assBgr(color)}\\1a&H${h2(alpha)}&\\bord0\\shad0}${path}{\\p0}`;
}

function textEvent({ layer = 2, start = 0, end, styleName, text, x, y, an = 5, extra = '' }) {
  const pos = x == null || y == null ? '' : `\\pos(${Math.round(x)},${Math.round(y)})`;
  return `Dialogue: ${layer},${assTime(start)},${assTime(end)},${styleName},,0,0,0,,{\\an${an}${pos}${extra ? `\\${extra}` : ''}}${text}`;
}

/**
 * 한 장면용 ASS 전체 스크립트 생성.
 * 반환값은 [Script Info] ~ [Events] 까지 완성된 .ass 파일 내용.
 */
export function buildSceneAss(opts = {}) {
  const {
    subtitle = '',
    auxSubtitle = '',
    auxEnabled = true,
    highlightWords = [],
    durationSec = 5,
    templateId = 'modern-shorts',
    platformId = 'youtube',
    bannerText = '',
    sceneIndex = 0,
    sceneCount = 1,
    sceneTitle = '',
  } = opts;

  const tid = normalizeTemplateId(templateId);
  const tpl = templateById(tid);
  const layout = resolveLayout(tid, platformId);
  const dur = Math.max(0.3, Number(durationSec) || 5);
  const end = dur;
  const lines = cleanSubtitleLines(subtitle);
  const maxLen = Math.max(...lines.map((l) => charLen(l)), 1);
  const fontPx = subtitleFontSize(tid, maxLen);
  const hl = normalizeHighlightWords(highlightWords);
  const mainText = lines.map((l) => markHighlights(assEscapeText(l), hl, tid)).join('\\N');
  const auxText = auxEnabled !== false ? assEscapeText(auxSubtitle) : '';
  const banner = truncateChars(bannerText || sceneTitle || '대한승강기', tid === 'news-info' ? 16 : 18);
  const events = [];
  const styles = [];
  const contentW = W - layout.safe.left - layout.safe.right;

  // 공통 도형 스타일
  styles.push('Style: Shape,Noto Sans KR,20,&H00FFFFFF,&H000000FF,&H00FFFFFF,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1');

  if (tid === 'modern-shorts') {
    // ── 상단 그라데이션 훅 배너 ──
    const b = layout.banner;
    const slices = 14;
    for (let i = 0; i < slices; i += 1) {
      const x0 = Math.floor((W / slices) * i);
      const x1 = Math.ceil((W / slices) * (i + 1));
      events.push(shape({ end, x: x0, y: b.y, path: `m 0 0 l ${x1 - x0} 0 ${x1 - x0} ${b.h} 0 ${b.h}`, color: lerpHex(tpl.accent, tpl.accent2, i / (slices - 1)), alpha: 0x18 }));
    }
    events.push(shape({ end, x: 0, y: b.y + b.h - 4, path: `m 0 0 l ${W} 0 ${W} 4 0 4`, color: '#FFFFFF', alpha: 0x66 }));
    styles.push(styleLine({ name: 'BannerKicker', size: 20, primary: assColor('#FFFFFF', 0x22), outlineColour: assColor('#000000', 0x66), outline: 1, alignment: 2, spacing: 2 }));
    styles.push(styleLine({ name: 'BannerTitle', size: charLen(banner) > 14 ? 36 : 42, primary: assColor('#FFFFFF'), outlineColour: assColor('#1A1030', 0x40), outline: 2, shadow: 1, alignment: 2 }));
    events.push(textEvent({ end, styleName: 'BannerKicker', text: 'DAEHAN SHORTS · 대한승강기', x: W / 2, y: b.y + 34, an: 5, extra: 'fad(120,0)' }));
    events.push(textEvent({ end, styleName: 'BannerTitle', text: banner, x: W / 2, y: b.y + 92, an: 5, extra: 'fad(120,0)' }));

    // ── 반투명 글래스 자막 박스 (둥근 패널 + 텍스트) ──
    {
      const padX = 34;
      const padY = 22;
      const lineH = Math.round(fontPx * 1.2);
      const maxW = Math.max(...lines.map((l) => measureText(l, fontPx)));
      const cx = layout.marginL + (W - layout.marginL - layout.marginR) / 2;
      const boxW = Math.min(W - layout.marginL - layout.marginR + 24, Math.max(220, Math.ceil(maxW) + padX * 2));
      const boxH = lines.length * lineH + padY * 2;
      const boxY = Math.round(H - layout.subtitle.marginV - lines.length * lineH - padY);
      const boxX = Math.round(cx - boxW / 2);
      events.push(shape({ layer: 1, end, x: boxX - 2, y: boxY - 2, path: roundedRectPath(boxW + 4, boxH + 4, 26), color: '#FFFFFF', alpha: 0xD2 }));
      events.push(shape({ layer: 1, end, x: boxX, y: boxY, path: roundedRectPath(boxW, boxH, 24), color: '#10121C', alpha: 0x50 }));
    }
    styles.push(styleLine({
      name: 'Main', size: fontPx, primary: assColor('#FFFFFF'),
      outlineColour: assColor('#000000', 0x66), back: assColor('#000000', 0x88),
      bold: -1, borderStyle: 1, outline: 2, shadow: 0, alignment: 2,
      mL: layout.marginL, mR: layout.marginR, mV: layout.subtitle.marginV,
    }));
    events.push(textEvent({ layer: 2, end, styleName: 'Main', text: `{\\fad(150,150)}${mainText}`, an: 2 }));

    // ── 보조자막: 골드 테두리 글래스 알약 ──
    if (auxText) {
      const fpx = layout.aux.fontPx;
      const tw = measureText(auxText, fpx);
      const w = Math.min(contentW, Math.max(180, Math.ceil(tw) + 68));
      const h = layout.aux.h;
      const x = Math.round((W - w) / 2);
      const y = layout.aux.top;
      events.push(shape({ layer: 1, end, x, y, path: roundedRectPath(w, h, h / 2), color: tpl.highlightColor, alpha: 0 }));
      events.push(shape({ layer: 1, end, x: x + 3, y: y + 3, path: roundedRectPath(w - 6, h - 6, (h - 6) / 2), color: '#10121C', alpha: 0x2A }));
      styles.push(styleLine({ name: 'Aux', size: fpx, primary: assColor('#FFFFFF'), outlineColour: assColor('#000000', 0x66), outline: 1, bold: -1, alignment: 2 }));
      events.push(textEvent({ layer: 3, end, styleName: 'Aux', text: `{\\fad(100,100)}${auxText}`, x: W / 2, y: y + h / 2, an: 5 }));
    }
  } else if (tid === 'news-info') {
    // ── 상단 속보 컬러 바 ──
    const b = layout.banner;
    events.push(shape({ end, x: 0, y: b.y, path: `m 0 0 l ${W} 0 ${W} ${b.h} 0 ${b.h}`, color: tpl.accent2, alpha: 0x0D }));
    events.push(shape({ end, x: 0, y: b.y, path: `m 0 0 l ${b.tagW} 0 ${b.tagW} ${b.h} 0 ${b.h}`, color: tpl.accent, alpha: 0 }));
    events.push(shape({ end, x: 0, y: b.y + b.h, path: `m 0 0 l ${W} 0 ${W} 4 0 4`, color: tpl.accent, alpha: 0 }));
    styles.push(styleLine({ name: 'NewsTag', size: 40, primary: assColor('#FFFFFF'), bold: -1, outline: 0, shadow: 0, alignment: 2 }));
    styles.push(styleLine({ name: 'NewsHead', size: charLen(banner) > 14 ? 30 : 34, primary: assColor('#FFFFFF'), bold: -1, outline: 1, outlineColour: assColor('#000000', 0x55), alignment: 2 }));
    events.push(textEvent({ layer: 3, end, styleName: 'NewsTag', text: '속보', x: b.tagW / 2, y: b.y + b.h / 2, an: 5, extra: 'fad(100,0)' }));
    events.push(textEvent({ layer: 3, end, styleName: 'NewsHead', text: banner, x: b.tagW + 22, y: b.y + b.h / 2, an: 4, extra: 'fad(100,0)' }));

    // ── 고대비 하단 자막 바 (짙은 네이비 단일 패널) ──
    {
      const padX = 34;
      const padY = 20;
      const lineH = Math.round(fontPx * 1.2);
      const maxW = Math.max(...lines.map((l) => measureText(l, fontPx)));
      const cx = layout.marginL + (W - layout.marginL - layout.marginR) / 2;
      const boxW = Math.min(W - layout.marginL - layout.marginR + 24, Math.max(220, Math.ceil(maxW) + padX * 2));
      const boxH = lines.length * lineH + padY * 2;
      const boxY = Math.round(H - layout.subtitle.marginV - lines.length * lineH - padY);
      const boxX = Math.round(cx - boxW / 2);
      events.push(shape({ layer: 1, end, x: boxX, y: boxY, path: roundedRectPath(boxW, boxH, 12), color: '#0B1626', alpha: 0x10 }));
      events.push(shape({ layer: 1, end, x: boxX, y: boxY, path: `m 0 0 l 8 0 8 ${boxH} 0 ${boxH}`, color: tpl.highlightColor, alpha: 0 }));
    }
    styles.push(styleLine({
      name: 'Main', size: fontPx, primary: assColor('#FFFFFF'),
      outlineColour: assColor('#000000', 0x66), back: assColor('#000000', 0x88),
      bold: -1, borderStyle: 1, outline: 2, shadow: 0, alignment: 2,
      mL: layout.marginL, mR: layout.marginR, mV: layout.subtitle.marginV,
    }));
    events.push(textEvent({ layer: 2, end, styleName: 'Main', text: `{\\fad(150,150)}${mainText}`, an: 2 }));

    // ── 보조자막: 민트 정보 태그 ──
    if (auxText) {
      const fpx = layout.aux.fontPx;
      const tw = measureText(auxText, fpx);
      const w = Math.min(contentW, Math.max(150, Math.ceil(tw) + 56));
      const h = layout.aux.h;
      const x = Math.round((W - w) / 2);
      const y = layout.aux.top;
      events.push(shape({ layer: 1, end, x, y, path: roundedRectPath(w, h, 12), color: tpl.highlightColor, alpha: 0 }));
      styles.push(styleLine({ name: 'AuxNews', size: fpx, primary: assColor('#0A1626'), bold: -1, outline: 0, shadow: 0, alignment: 2 }));
      events.push(textEvent({ layer: 3, end, styleName: 'AuxNews', text: `{\\fad(100,100)}${auxText}`, x: W / 2, y: y + h / 2, an: 5 }));
    }
  } else if (tid === 'variety-pop') {
    // ── 상단 컬러 뱃지 ──
    const badgeText = '오늘의 꿀팁';
    const bw = Math.min(contentW, Math.ceil(measureText(badgeText, 34)) + 60);
    const bh = layout.banner.h;
    const bx = layout.banner.x;
    const by = layout.banner.y;
    events.push(shape({ end, x: bx, y: by, path: roundedRectPath(bw, bh, bh / 2), color: tpl.accent, alpha: 0 }));
    events.push(shape({ end, x: bx, y: by + bh - 6, path: `m 0 0 l ${bw} 0 ${bw} 6 0 6`, color: '#000000', alpha: 0xB0 }));
    styles.push(styleLine({ name: 'Badge', size: 34, primary: assColor('#FFFFFF'), outlineColour: assColor('#7A1B40', 0x44), outline: 2, bold: -1, alignment: 2 }));
    events.push(textEvent({ layer: 3, end, styleName: 'Badge', text: badgeText, x: bx + bw / 2, y: by + bh / 2, an: 5, extra: 'fad(100,0)' }));

    // ── 통통 튀는 팝 자막 ──
    styles.push(styleLine({
      name: 'Main', size: fontPx, primary: assColor('#FFFFFF'),
      outlineColour: assColor('#000000', 0), back: assColor('#000000', 0x60),
      bold: -1, borderStyle: 1, outline: 10, shadow: 4, alignment: 2,
      mL: layout.marginL, mR: layout.marginR, mV: layout.subtitle.marginV,
    }));
    events.push(textEvent({
      layer: 2, end, styleName: 'Main', text: mainText, an: 2,
      extra: 'fad(80,80)\\fscx84\\fscy84\\t(0,120,\\fscx108\\fscy108)\\t(120,220,\\fscx100\\fscy100)',
    }));

    // ── 보조자막: 노란 말풍선 ──
    if (auxText) {
      const fpx = layout.aux.fontPx;
      const tw = measureText(auxText, fpx);
      const w = Math.min(contentW - 20, Math.max(200, Math.ceil(tw) + 72));
      const h = layout.aux.h;
      const x = Math.round((W - w) / 2);
      const y = layout.aux.top;
      events.push(shape({ layer: 1, end, x: x - 5, y: y - 5, path: roundedRectPath(w + 10, h + 10, 34), color: '#111111', alpha: 0 }));
      events.push(shape({ layer: 1, end, x, y, path: roundedRectPath(w, h, 30), color: '#FFE600', alpha: 0 }));
      const tailX = x + Math.round(w * 0.24);
      events.push(shape({ layer: 1, end, x: tailX - 4, y: y + h - 4, path: `m 0 0 l 56 0 l 18 36`, color: '#111111', alpha: 0 }));
      events.push(shape({ layer: 1, end, x: tailX + 1, y: y + h - 2, path: `m 0 0 l 46 0 l 12 28`, color: '#FFE600', alpha: 0 }));
      styles.push(styleLine({ name: 'AuxPop', size: fpx, primary: assColor('#111111'), bold: -1, outline: 0, shadow: 0, alignment: 2 }));
      events.push(textEvent({
        layer: 3, end, styleName: 'AuxPop', text: auxText, x: W / 2, y: y + h / 2, an: 5,
        extra: 'fad(80,0)\\fscx70\\fscy70\\t(0,150,\\fscx108\\fscy108)\\t(150,250,\\fscx100\\fscy100)',
      }));
    }
  } else {
    // ── 깔끔 카드형: 둥근 카드 모서리 마감 + 미니멀 자막 ──
    const card = layout.card;
    const cp = cornerPaths(card.r);
    events.push(shape({ layer: 1, end, x: card.x, y: card.y, path: cp.tl, color: tpl.accent, alpha: 0 }));
    events.push(shape({ layer: 1, end, x: card.x + card.w - card.r, y: card.y, path: cp.tr, color: tpl.accent, alpha: 0 }));
    events.push(shape({ layer: 1, end, x: card.x, y: card.y + card.h - card.r, path: cp.bl, color: tpl.accent, alpha: 0 }));
    events.push(shape({ layer: 1, end, x: card.x + card.w - card.r, y: card.y + card.h - card.r, path: cp.br, color: tpl.accent, alpha: 0 }));

    styles.push(styleLine({ name: 'CardBrand', size: 22, primary: assColor('#FFFFFF', 0x66), bold: -1, outline: 1, outlineColour: assColor('#000000', 0x66), alignment: 2, spacing: 3 }));
    styles.push(styleLine({ name: 'CardIndex', size: 22, primary: assColor('#FFFFFF', 0x99), bold: -1, outline: 1, outlineColour: assColor('#000000', 0x66), alignment: 2 }));
    events.push(textEvent({ layer: 3, end, styleName: 'CardBrand', text: 'DAEHAN SHORTS', x: card.x + 38, y: card.y + 32, an: 4, extra: 'fad(150,0)' }));
    events.push(textEvent({ layer: 3, end, styleName: 'CardIndex', text: `${String(sceneIndex + 1).padStart(2, '0')} / ${String(sceneCount).padStart(2, '0')}`, x: card.x + card.w - 38, y: card.y + 32, an: 6, extra: 'fad(150,0)' }));

    styles.push(styleLine({
      name: 'Main', size: fontPx, primary: assColor('#FFFFFF'),
      outlineColour: assColor('#000000', 0x55), back: assColor('#000000', 0x88),
      bold: 0, borderStyle: 1, outline: 3, shadow: 2, alignment: 2, spacing: 1,
      mL: layout.marginL, mR: layout.marginR, mV: layout.subtitle.marginV,
    }));
    events.push(textEvent({ layer: 2, end, styleName: 'Main', text: `{\\fad(160,160)}${mainText}`, an: 2 }));

    if (auxText) {
      const fpx = layout.aux.fontPx;
      const y = layout.aux.top;
      const x = card.x + 38;
      events.push(shape({ layer: 1, end, x, y: y + 2, path: 'm 0 0 l 6 0 6 38 0 38', color: tpl.highlightColor, alpha: 0 }));
      styles.push(styleLine({ name: 'AuxMini', size: fpx, primary: assColor('#EFFFFA'), bold: -1, outline: 2, outlineColour: assColor('#000000', 0x66), alignment: 2 }));
      events.push(textEvent({ layer: 3, end, styleName: 'AuxMini', text: `{\\fad(100,100)}${auxText}`, x: x + 18, y: y + 21, an: 4 }));
    }
  }

  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${W}
PlayResY: ${H}
WrapStyle: 2
ScaledBorderAndShadow: yes
YCbCr Matrix: TV.601

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
${styles.join('\n')}

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events.join('\n')}
`;
}

/** 템플릿 메타데이터 (config API 용) */
export function publicTemplates() {
  return TEMPLATES.map((t) => ({ ...t }));
}

export function publicPlatforms() {
  return PLATFORMS.map((p) => ({ ...p }));
}
