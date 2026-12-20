// 네이버 블로그 글 스크래퍼 — 모바일 포스트뷰(PostView.naver) HTML 을 파싱해
// 제목·본문 텍스트·고화질 이미지 URL 목록을 추출한다.
import * as cheerio from 'cheerio';
import { HttpError } from './errors.js';

const UA_MOBILE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const UA_DESKTOP =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

export function parseBlogUrl(input) {
  let raw = String(input || '').trim();
  if (!raw) throw new HttpError(400, '네이버 블로그 주소를 입력해 주세요.');
  if (!/^https?:\/\//i.test(raw)) raw = `https://${raw}`;
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new HttpError(400, '올바른 주소 형식이 아닙니다. 예: https://blog.naver.com/elevator119_/224524120507');
  }
  const host = u.hostname.toLowerCase();
  if (!/(^|\.)blog\.naver\.com$/.test(host)) {
    throw new HttpError(400, '네이버 블로그(blog.naver.com / m.blog.naver.com) 주소만 지원합니다.');
  }

  const qBlogId = u.searchParams.get('blogId');
  const qLogNo = u.searchParams.get('logNo') || u.searchParams.get('logNo') || u.searchParams.get('postNo');
  const segs = u.pathname.split('/').filter(Boolean);
  let blogId = qBlogId || '';
  let logNo = qLogNo || '';

  if (!blogId) {
    if (segs[0] === 'PostView.naver' || segs[0] === 'PostView.nhn') {
      blogId = u.searchParams.get('blogId') || '';
    } else {
      blogId = segs[0] || '';
      logNo = logNo || segs[1] || '';
    }
  }
  blogId = decodeURIComponent(blogId || '').trim();
  logNo = String(logNo || '').replace(/[^0-9]/g, '');

  if (!blogId || !/^[A-Za-z0-9_.-]+$/.test(blogId)) {
    throw new HttpError(400, '주소에서 블로그 아이디를 찾지 못했습니다. 예: https://blog.naver.com/elevator119_/글번호');
  }
  return { blogId, logNo: logNo || null };
}

async function fetchHtml(url, { mobile = true, timeoutMs = 20000 } = {}) {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': mobile ? UA_MOBILE : UA_DESKTOP,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'ko-KR,ko;q=0.9,en;q=0.5',
        Referer: 'https://blog.naver.com/',
      },
    });
    const text = await res.text();
    return { ok: res.ok, status: res.status, url: res.url, text };
  } catch (err) {
    if (err?.name === 'AbortError') throw new HttpError(504, '네이버 블로그 응답이 너무 늦습니다. 잠시 후 다시 시도해 주세요.');
    throw new HttpError(502, `네이버 블로그를 불러오지 못했습니다: ${err?.message || err}`);
  } finally {
    clearTimeout(t);
  }
}

async function resolveLatestLogNo(blogId) {
  // 1) RSS 에서 최신 글 링크 찾기
  try {
    const rss = await fetchHtml(`https://rss.blog.naver.com/${encodeURIComponent(blogId)}.xml`, { mobile: false, timeoutMs: 15000 });
    if (rss.ok) {
      const m = rss.text.match(/<link><!\[CDATA\[https?:\/\/blog\.naver\.com\/[^/\]]+\/(\d+)/);
      if (m) return m[1];
      const m2 = rss.text.match(/blog\.naver\.com\/[^/\s<]+\/(\d+)/);
      if (m2) return m2[1];
    }
  } catch {
    /* 다음 방법 시도 */
  }
  // 2) 모바일 블로그 첫 페이지 HTML 에서 logNo 찾기
  try {
    const page = await fetchHtml(`https://m.blog.naver.com/${encodeURIComponent(blogId)}`, { mobile: true, timeoutMs: 15000 });
    const m = page.text.match(/logNo=(\d{6,})/);
    if (m) return m[1];
  } catch {
    /* 무시 */
  }
  throw new HttpError(404, `'${blogId}' 블로그에서 글을 찾지 못했습니다. 글 주소 전체(…/글번호)를 넣어 주세요.`);
}

/** 네이버 이미지 URL 을 고화질(최대 966px)로 올린다 */
export function upgradeNaverImage(rawUrl) {
  let url = String(rawUrl || '').trim();
  if (!url) return '';
  if (url.startsWith('//')) url = `https:${url}`;
  if (!/^https?:\/\//i.test(url)) return '';
  url = url.replace(/^http:\/\//i, 'https://');
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    const isNaverImage = /(^|\.)(pstatic\.net|naver\.net|naver\.com)$/.test(host);
    if (!isNaverImage) return url;
    if (/blogpfthumb|static\.naver\.net|naverstatic|blogimgs|blog\.naver\.com\/common/.test(url)) return '';
    // data-lazy-src 등에 붙은 축소 썸네일 파라미터를 고화질로 바꾼다
    if (u.searchParams.has('type')) u.searchParams.set('type', 'w966');
    else if (/mblogthumb|blogthumb|postfiles/.test(host)) u.searchParams.set('type', 'w966');
    return u.toString();
  } catch {
    return '';
  }
}

export function proxyUrlFor(url) {
  return `/api/proxy-image?url=${encodeURIComponent(url)}`;
}

function cleanText(input) {
  return String(input || '')
    .replace(/\u200b/g, '')
    .replace(/\u00a0/g, ' ')
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter((line) => line.length > 0)
    .join('\n')
    .trim();
}

function extractFromSmartEditor($, $root) {
  const paragraphs = [];
  $root.find('p.se-text-paragraph').each((_, el) => {
    const t = $(el).text().replace(/\u200b/g, '').trim();
    if (t) paragraphs.push(t);
  });
  // 표/인용구 안에 p 가 아닌 텍스트가 있을 수 있어 보완
  if (paragraphs.length === 0) {
    $root.find('div.se-module-text, div.se-quote, table').each((_, el) => {
      const t = $(el).text().replace(/\u200b/g, '').trim();
      if (t) paragraphs.push(t);
    });
  }
  const images = [];
  const seen = new Set();
  $root.find('img').each((_, el) => {
    const $el = $(el);
    const src = $el.attr('data-lazy-src') || $el.attr('data-src') || $el.attr('src') || '';
    if (!src) return;
    if (/type=w80|blur/.test(src) && !$el.attr('data-lazy-src')) {
      /* 아주 작은 미리보기만 있으면 아래에서 걸러진다 */
    }
    const w = parseInt($el.attr('data-width') || '0', 10);
    if (w && w < 120) return;
    if (/emoticon|stickers|blogpfthumb|static\.naver\.net|profile/.test(src)) return;
    const upgraded = upgradeNaverImage(src);
    if (!upgraded) return;
    const key = upgraded.split('?')[0];
    if (seen.has(key)) return;
    seen.add(key);
    images.push({ url: upgraded, width: w || null, height: parseInt($el.attr('data-height') || '0', 10) || null });
  });
  return { text: cleanText(paragraphs.join('\n')), images };
}

function extractFromOldEditor($, $root) {
  const $clone = $root.clone();
  $clone.find('script, style, noscript, iframe').remove();
  const text = cleanText($clone.text());
  const images = [];
  const seen = new Set();
  $root.find('img').each((_, el) => {
    const $el = $(el);
    const src = $el.attr('data-lazy-src') || $el.attr('data-src') || $el.attr('src') || '';
    if (!src) return;
    if (/blogpfthumb|static\.naver\.net|emoticon|profile/.test(src)) return;
    const upgraded = upgradeNaverImage(src);
    if (!upgraded) return;
    const key = upgraded.split('?')[0];
    if (seen.has(key)) return;
    seen.add(key);
    images.push({ url: upgraded, width: null, height: null });
  });
  return { text, images };
}

export function parsePostHtml(html) {
  const $ = cheerio.load(html);
  let title =
    $('meta[property="og:title"]').attr('content') ||
    $('.se-title-text').first().text() ||
    $('.pcol1 .se-title-text').first().text() ||
    $('#title_1').text() ||
    $('title').text() ||
    '';
  title = cleanText(title).replace(/\s*:\s*네이버 블로그\s*$/, '').trim();

  let body = { text: '', images: [] };
  const $smart = $('.se-main-container').first();
  if ($smart.length) {
    body = extractFromSmartEditor($, $smart);
  }
  if (!body.text) {
    for (const sel of ['#postViewArea', '.post-view', '.se_component_wrap', '#post-view', '.post_ct']) {
      const $old = $(sel).first();
      if ($old.length) {
        const parsed = extractFromOldEditor($, $old);
        if (parsed.text) {
          body = parsed;
          break;
        }
      }
      if (!body.text && $old.length && $old.text().trim().length > 20) {
        body.text = cleanText($old.text());
        body.images = body.images || [];
      }
    }
  }
  // 그래도 없다면 본문 전체에서 이미지라도 긁는다
  if (body.images.length === 0) {
    $('img').each((_, el) => {
      const src = $(el).attr('data-lazy-src') || $(el).attr('data-src') || $(el).attr('src') || '';
      if (!src || /blogpfthumb|static\.naver\.net|emoticon|profile/.test(src)) return;
      const upgraded = upgradeNaverImage(src);
      if (!upgraded) return;
      if (!body.images.some((i) => i.url.split('?')[0] === upgraded.split('?')[0])) {
        body.images.push({ url: upgraded, width: null, height: null });
      }
    });
  }
  if (body.text) body.text = body.text.slice(0, 30000);
  body.images = body.images.slice(0, 40);
  return { title, ...body };
}

export async function scrapeNaverBlog(inputUrl) {
  const { blogId, logNo } = parseBlogUrl(inputUrl);
  const finalLogNo = logNo || (await resolveLatestLogNo(blogId));
  const mobileUrl = `https://m.blog.naver.com/PostView.naver?blogId=${encodeURIComponent(blogId)}&logNo=${encodeURIComponent(finalLogNo)}`;
  let page = await fetchHtml(mobileUrl, { mobile: true });
  if (!page.ok || /존재하지 않는|삭제되었|비공개/.test(page.text.slice(0, 5000))) {
    // 데스크톱 포스트뷰로 한 번 더 시도
    const desktopUrl = `https://blog.naver.com/PostView.naver?blogId=${encodeURIComponent(blogId)}&logNo=${encodeURIComponent(finalLogNo)}`;
    const retry = await fetchHtml(desktopUrl, { mobile: false });
    if (retry.ok) page = retry;
  }
  if (!page.ok) {
    throw new HttpError(page.status === 404 ? 404 : 502, `네이버 블로그 글을 불러오지 못했습니다 (HTTP ${page.status}).`);
  }
  const parsed = parsePostHtml(page.text);
  if (!parsed.title && !parsed.text) {
    throw new HttpError(422, '블로그 글 내용을 읽지 못했습니다. 비공개 글이거나 지원하지 않는 형식일 수 있습니다.');
  }
  const images = parsed.images.map((img) => ({ ...img, proxyUrl: proxyUrlFor(img.url) }));
  return {
    ok: true,
    source: 'naver-blog',
    url: `https://blog.naver.com/${blogId}/${finalLogNo}`,
    mobileUrl,
    blogId,
    logNo: finalLogNo,
    title: parsed.title || `네이버 블로그 ${finalLogNo}`,
    text: parsed.text,
    images,
    charCount: parsed.text.length,
    imageCount: images.length,
  };
}

/** 화이트리스트에 맞는 외부 이미지 URL 인지 확인 (SSRF 방지) */
export function isAllowedImageUrl(urlStr) {
  try {
    const u = new URL(urlStr);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    return /(^|\.)(pstatic\.net|naver\.net|naver\.com|pstatic\.net|naverblog\.com|kakaocdn\.net)$/.test(host);
  } catch {
    return false;
  }
}

function isPrivateHost(host) {
  const h = String(host || '').toLowerCase();
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(h)) return true;
  const m = h.match(/^172\.(\d+)\./);
  if (m && Number(m[1]) >= 16 && Number(m[1]) <= 31) return true;
  if (h === '::1' || h === '[::1]') return true;
  return false;
}

export async function fetchImageBuffer(urlStr, { maxBytes = 25 * 1024 * 1024, timeoutMs = 20000, allowAny = false } = {}) {
  if (!isAllowedImageUrl(urlStr)) {
    if (!allowAny) throw new HttpError(400, '허용되지 않은 이미지 주소입니다.');
    try {
      const u = new URL(urlStr);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('bad protocol');
      if (isPrivateHost(u.hostname)) throw new Error('private host');
    } catch {
      throw new HttpError(400, '허용되지 않은 이미지 주소입니다.');
    }
  }
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(urlStr, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': UA_MOBILE,
        Referer: 'https://blog.naver.com/',
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
      },
    });
    if (!res.ok) throw new HttpError(502, `이미지를 불러오지 못했습니다 (HTTP ${res.status}).`);
    const contentType = (res.headers.get('content-type') || 'image/jpeg').split(';')[0].trim().toLowerCase();
    if (!contentType.startsWith('image/')) {
      throw new HttpError(415, `이미지가 아닌 응답입니다 (${contentType}).`);
    }
    const len = Number(res.headers.get('content-length') || 0);
    if (len && len > maxBytes) throw new HttpError(413, '이미지 용량이 너무 큽니다.');
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > maxBytes) throw new HttpError(413, '이미지 용량이 너무 큽니다.');
    return { buffer: buf, contentType };
  } catch (err) {
    if (err instanceof HttpError) throw err;
    if (err?.name === 'AbortError') throw new HttpError(504, '이미지 응답이 너무 늦습니다.');
    throw new HttpError(502, `이미지를 불러오지 못했습니다: ${err?.message || err}`);
  } finally {
    clearTimeout(t);
  }
}
