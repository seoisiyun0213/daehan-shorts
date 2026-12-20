// AI 쇼츠 대본·장면·메타데이터 생성기
// - Gemini API (환경변수 GEMINI_API_KEY 또는 요청에 포함된 UI 키) 사용
// - 모델 폴백: 지정 모델 → 기본 안정 모델 순서(2.5-flash 등)로 자동 재시도
// - 키가 없거나 API 가 모두 실패하면 글 내용으로 로컬 규칙 기반 대본을 만들어 준다.
import { HttpError } from './errors.js';

export const DEFAULT_GEMINI_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
  'gemini-2.0-flash-lite',
  'gemini-1.5-flash',
];

const MOTIONS = ['zoom-in', 'zoom-out', 'pan'];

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
  // 한국어 TTS 기준 초당 약 5글자 + 여유
  const sec = n / 5.0 + 0.7;
  return Math.round(Math.max(2.5, Math.min(10, sec)) * 10) / 10;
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
  let s = '';
  if (Array.isArray(input)) s = input.map(tidy).filter(Boolean).join('\n');
  else s = String(input || '').replace(/\r/g, '').trim();
  let lines = s
    .split('\n')
    .map((l) => tidy(l))
    .filter(Boolean)
    .slice(0, 2);
  if (lines.length === 0) return makeSubtitle(narration || '');
  // 한 줄이 너무 길면 보기 좋게 두 줄로 나눈다
  if (lines.length === 1 && charLen(lines[0]) > 15) return makeSubtitle(lines[0]);
  lines = lines.map((l) => truncate(l, 14));
  return lines.join('\n');
}

function normalizeScenes(rawScenes, { images = [], title = '', text = '' } = {}) {
  const list = Array.isArray(rawScenes) ? rawScenes : [];
  const out = [];
  for (let i = 0; i < list.length && out.length < 6; i += 1) {
    const sc = list[i] || {};
    const narration = truncate(sc.narration || sc.script || sc.text || '', 110);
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
    durationSec = Math.round(Math.max(2.5, Math.min(12, durationSec)) * 10) / 10;
    out.push({
      title: truncate(sc.title || title || `장면 ${i + 1}`, 40),
      narration,
      subtitle: subtitle || truncate(narration, 24),
      imageUrl,
      motion,
      durationSec,
    });
  }
  return out;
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

export function buildLocalScript({ title = '', text = '', images = [], url = '' }) {
  const cleanTitle = tidy(title) || '대한승강기 현장 이야기';
  const sentences = splitSentences(text);
  const filler = [
    '현장에서 바로 확인한 부분을 알기 쉽게 정리했습니다.',
    '작은 문제도 미리 점검하면 큰 고장을 막을 수 있습니다.',
    '증상이 보이면 빠르게 점검받는 것이 안전합니다.',
    '전문가가 직접 방문해 꼼꼼하게 살펴드립니다.',
  ];
  const pick = (start, count) => {
    const picked = sentences.slice(start, start + count).filter(Boolean);
    while (picked.length < count) picked.push(filler[picked.length % filler.length]);
    return picked;
  };

  const hookNarration = truncate(`${cleanTitle.replace(/\s*[|｜].*$/, '').replace(/\s*[-–].*$/, '')}. 지금 바로 확인하세요.`, 42);
  const problem = pick(0, 2).join(' ');
  const solution = pick(2, 2).join(' ');
  const result = pick(4, 2).join(' ');
  const cta = '자세한 내용과 상담은 대한승강기 블로그에서 확인하세요.';

  const raw = [
    { title: cleanTitle, narration: hookNarration, subtitle: splitTitleLines(cleanTitle), motion: 'zoom-in' },
    { title: '상황', narration: truncate(problem, 45), subtitle: makeSubtitle(sentences[0] || cleanTitle), motion: 'zoom-out' },
    { title: '해결·핵심', narration: truncate(solution, 45), subtitle: makeSubtitle(sentences[2] || sentences[0] || cleanTitle), motion: 'pan' },
    { title: '결과', narration: truncate(result, 45), subtitle: makeSubtitle(sentences[4] || sentences[1] || cleanTitle), motion: 'zoom-in' },
    { title: '안내 (CTA)', narration: cta, subtitle: '자세한 내용은\n블로그에서 확인하세요', motion: 'zoom-out' },
  ];
  const scenes = raw.map((s, i) => ({
    ...s,
    imageUrl: images.length ? (typeof images[i % images.length] === 'string' ? images[i % images.length] : images[i % images.length].url) : '',
    durationSec: estimateDuration(s.narration),
  }));
  const keywords = extractKeywords(text, cleanTitle, 9);
  return {
    ok: true,
    provider: 'local-fallback',
    model: null,
    title: cleanTitle,
    scenes,
    metadata: buildMetadata({ title: cleanTitle, text, scenes, rawMeta: {}, url, keywords }),
    warning: null,
  };
}

function buildPrompt({ title, text, images, url }) {
  const imageList = images.map((im, i) => `[${i}] ${truncate(im.name || im.url, 110)}`).join('\n') || '(사진 없음)';
  return `당신은 대한승강기(엘리베이터 수리·교체·유지관리 전문 업체)의 유튜브 쇼츠·인스타 릴스·네이버 클립 전문 PD입니다.
아래 네이버 블로그 글을 읽고, 30~45초 길이의 세로형(9:16) 쇼츠 영상 대본을 JSON 으로만 답하세요. 설명 문장이나 마크다운 코드블록 없이 순수 JSON 만 출력하세요.

[블로그 글]
제목: ${title || '(제목 없음)'}
주소: ${url || '(없음)'}
본문:
${truncate(text, 6000)}

[사용 가능한 사진 목록]
${imageList}

[대본 구성 규칙]
- 씬(scenes)은 정확히 5~6개로 구성: 1) Hook(첫 2초 시선 끄는 문제 제기) 2) 상황/문제 3) 해결/핵심 4) 결과/효과 5) CTA(상담·블로그 안내)
- 각 씬 narration 은 성우가 읽을 자연스러운 한국어 1~2문장, 28~42자 이내(씬당 6~8초). 말하듯이 쉽게, 과장 없이 사실에 근거.
- 각 씬 subtitle 은 화면에 크게 표시할 자막으로 정확히 2줄, 각 줄 13자 이내(공백 포함). "\\n" 으로 구분.
- 각 씬 title 은 관리용 짧은 제목(20자 이내).
- 각 씬 motion 은 "zoom-in" | "zoom-out" | "pan" 중 하나.
- 각 씬 durationSec 은 narration 길이에 맞춘 예상 초(3~9 사이 숫자).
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
    { "title": "...", "narration": "...", "subtitle": "첫째 줄\\n둘째 줄", "imageIndex": 0, "motion": "zoom-in", "durationSec": 5 }
  ],
  "metadata": {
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

export async function generateScript({ text, title = '', images = [], url = '', apiKey, model } = {}) {
  const cleanText = tidy(text);
  if (charLen(cleanText) < 30) {
    throw new HttpError(400, '대본을 만들려면 블로그 본문이나 텍스트를 30자 이상 입력해 주세요.');
  }
  const imageList = (Array.isArray(images) ? images : [])
    .map((im) => (typeof im === 'string' ? { url: im, name: im } : { url: im?.url || im?.src || '', name: im?.name || im?.url || '' }))
    .filter((im) => im.url);

  const key = String(apiKey || process.env.GEMINI_API_KEY || '').trim();
  const wantedModel = typeof model === 'string' && /^[a-zA-Z0-9.\-]+$/.test(model.trim()) ? model.trim() : '';
  const envModels = String(process.env.GEMINI_MODELS || '')
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);
  const models = [...new Set([wantedModel, ...envModels, ...DEFAULT_GEMINI_MODELS].filter(Boolean))];

  const local = buildLocalScript({ title, text: cleanText, images: imageList, url });

  if (!key) {
    return {
      ...local,
      warning: 'Gemini API 키가 설정되지 않아 규칙 기반 기본 대본을 만들었습니다. 설정에서 API 키를 입력하면 AI가 더 자연스러운 대본을 만듭니다.',
    };
  }

  const prompt = buildPrompt({ title, text: cleanText, images: imageList, url });
  const errors = [];
  for (const m of models) {
    try {
      const data = await callGeminiModel({ model: m, apiKey: key, prompt });
      let scenes = normalizeScenes(data.scenes || data.scene || data.shots, {
        images: imageList.map((im) => ({ url: im.url })),
        title,
        text: cleanText,
      });
      if (scenes.length < 3) throw new Error('AI 가 만든 씬이 너무 적습니다.');
      if (scenes.length > 6) scenes = scenes.slice(0, 6);
      // 씬 길이 총합을 30~45초로 다듬는다
      const total = scenes.reduce((a, s) => a + s.durationSec, 0);
      if (total > 48) {
        const ratio = 45 / total;
        scenes = scenes.map((s) => ({ ...s, durationSec: Math.round(Math.max(2.8, s.durationSec * ratio) * 10) / 10 }));
      }
      const metadata = buildMetadata({
        title: data.title || title,
        text: cleanText,
        scenes,
        rawMeta: data.metadata || {},
        url,
      });
      return {
        ok: true,
        provider: 'gemini',
        model: m,
        title: tidy(data.title || title) || local.title,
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

export { buildMetadata, normalizeScenes, makeSubtitle, splitTitleLines, estimateDuration };
