#!/usr/bin/env node
// 대한쇼츠 스튜디오 백엔드 통합 테스트
// 실행: npm test  (또는 node tests/run-all.mjs)
import { spawn, execFileSync } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { buildSceneAss, resolveLayout, resolveAspectMode, TEMPLATES, PLATFORMS } from '../server/lib/style.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(__dirname, 'out');
fs.mkdirSync(OUT_DIR, { recursive: true });

const results = [];
let currentSection = '';
function section(name) {
  currentSection = name;
  console.log(`\n== ${name} ==`);
}
async function test(name, fn) {
  const started = Date.now();
  try {
    await fn();
    const ms = Date.now() - started;
    results.push({ section: currentSection, name, ok: true, ms });
    console.log(`  ✅ ${name} (${ms}ms)`);
  } catch (err) {
    const ms = Date.now() - started;
    results.push({ section: currentSection, name, ok: false, ms, error: err?.stack || String(err) });
    console.error(`  ❌ ${name} (${ms}ms)\n     ${err?.message || err}`);
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function startMockGemini() {
  const baseScenes = [
    { title: '훅', narration: '빌라 엘리베이터가 검사에서 지적받았다면 주목하세요.', subtitle: '검사 지적 받은\n빌라 엘리베이터', highlightWords: ['빌라 엘리베이터', '검사 지적'], auxSubtitle: '💡 핵심 포인트!', imageIndex: 0, motion: 'zoom-in', durationSec: 4 },
    { title: '상황', narration: '노후 비상통화장치는 비상벨을 눌러도 연결되지 않는 경우가 많습니다.', subtitle: '눌러도 연결 안 되는\n비상통화장치', highlightWords: ['비상통화장치'], auxSubtitle: '⚠️ 이거 놓치면 손해', imageIndex: 1, motion: 'zoom-out', durationSec: 5 },
    { title: '해결', narration: 'KC 인증 국산 신품으로 교체하고 배선을 깔끔하게 정리했습니다.', subtitle: 'KC 인증 신품 교체\n배선 정리까지', highlightWords: ['KC 인증 신품'], auxSubtitle: '🔥 실제 해결 사례', imageIndex: 2, motion: 'pan', durationSec: 5 },
    { title: '결과', narration: '실제 통화와 비상벨 연동 테스트까지 마쳐 안전하게 작동합니다.', subtitle: '통화·비상벨 테스트\n완료', highlightWords: ['비상벨 테스트'], auxSubtitle: '📌 꼭 체크하세요', imageIndex: 3, motion: 'zoom-in', durationSec: 4 },
    { title: 'CTA', narration: '자세한 현장 사진과 상담은 대한승강기 블로그에서 확인하세요.', subtitle: '자세한 내용은\n블로그에서 확인', highlightWords: ['블로그'], auxSubtitle: '✅ 이렇게 해결!', imageIndex: 4, motion: 'zoom-out', durationSec: 4 },
  ];
  const metadata = {
    recommendedBgm: { bgmId: 'calm', bgmVolume: 0.11, reason: '모의 추천: 잔잔한 꿀팁 톤' },
    youtube: {
      title: '강서구 빌라 엘리베이터 비상통화장치 교체 후기 #Shorts',
      description: '검사 지적을 해결한 비상통화장치 교체 현장입니다.\n\n대한승강기 상담 환영합니다.',
      tags: ['대한승강기', '엘리베이터', '비상통화장치', '승강기수리'],
      hashtags: ['#대한승강기', '#엘리베이터', '#쇼츠'],
    },
    instagram: { caption: '빌라 엘리베이터 비상통화장치 교체 현장!', hashtags: ['#대한승강기', '#엘리베이터', '#릴스'] },
    naver: { title: '비상통화장치 교체 현장', description: '검사 지적 해결 사례입니다.', hashtags: ['#대한승강기', '#엘리베이터', '#승강기', '#비상통화장치', '#강서구', '#여섯번째'] },
  };
  const requests = [];

  const server = http.createServer((req, res) => {
    const m = String(req.url || '').match(/\/models\/([^/:]+):generateContent/);
    const model = m ? decodeURIComponent(m[1]) : '';
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      let prompt = '';
      try {
        prompt = JSON.parse(body)?.contents?.[0]?.parts?.[0]?.text || '';
      } catch {
        /* ignore */
      }
      requests.push({ model, prompt });
      if (model === 'gemini-2.5-flash') {
        res.writeHead(429, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 429, message: 'Quota exceeded for test' } }));
        return;
      }
      if (model === 'gemini-2.5-flash-lite') {
        // 프롬프트의 목표 씬 수(권장 N개)에 맞춰 응답 씬 수를 조절한다
        const wantMatch = prompt.match(/씬\(scenes\)은\s*\d+~\d+개\(권장\s*(\d+)개\)/);
        const wanted = wantMatch ? Math.max(3, Math.min(8, Number(wantMatch[1]))) : 5;
        const scenes = [];
        for (let i = 0; i < wanted; i += 1) {
          const last = i === wanted - 1;
          const base = baseScenes[last ? baseScenes.length - 1 : i % (baseScenes.length - 1)];
          scenes.push({ ...base, title: i === 0 ? '훅' : last ? 'CTA' : base.title });
        }
        const payload = { scenes, metadata };
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }] }));
        return;
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 404, message: `model ${model} not found` } }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  return { server, base: `http://127.0.0.1:${port}`, requests };
}

// 모의 Gemini TTS 서버 — WAV(3.8 Flash) / raw L16 PCM(3.8 Flash-Lite·3.1·2.5) 응답과 429·500 오류를 재현한다.
function makeToneAudio(seconds = 1.2, freq = 440) {
  const sampleRate = 24000;
  const n = Math.floor(sampleRate * seconds);
  const pcm = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i += 1) pcm.writeInt16LE(Math.round(Math.sin((2 * Math.PI * freq * i) / sampleRate) * 5000), i * 2);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return { wav: Buffer.concat([header, pcm]), pcm, sampleRate };
}

async function startMockGeminiTts() {
  const tone = makeToneAudio(1.2, 440);
  const state = { mode: 'ok', interactions: [], generate: [], failModels: new Set() };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      let parsed = {};
      try {
        parsed = JSON.parse(body || '{}');
      } catch {
        /* ignore */
      }
      const url = String(req.url || '');
      const sendJson = (status, obj) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(obj));
      };
      if (state.mode === 'fail') {
        sendJson(500, { error: { code: 500, message: 'mock gemini tts failure' } });
        return;
      }
      if (url.startsWith('/v1beta/interactions')) {
        const model = parsed.model || '';
        const voice = parsed?.generation_config?.speech_config?.[0]?.voice || '';
        const content = parsed?.input?.[0]?.content?.[0] || {};
        const style = content?.annotations?.[0]?.style || '';
        const text = content?.text || '';
        state.interactions.push({ model, voice, style, text });
        const quotaHit = state.failModels.has(model) || (state.mode === 'first429' && state.interactions.length === 1);
        if (quotaHit) {
          sendJson(429, { error: { code: 429, message: 'Quota exceeded for mock' } });
          return;
        }
        if (model.includes('lite')) {
          sendJson(200, {
            id: 'mock',
            status: 'completed',
            steps: [{ type: 'model_output', content: [{ type: 'audio', mime_type: 'audio/l16; rate=24000; channels=1', data: tone.pcm.toString('base64') }] }],
          });
        } else {
          sendJson(200, {
            id: 'mock',
            status: 'completed',
            steps: [{ type: 'model_output', content: [{ type: 'audio', mime_type: 'audio/wav', data: tone.wav.toString('base64') }] }],
          });
        }
        return;
      }
      const m = url.match(/\/v1beta\/models\/([^/:]+):generateContent/);
      if (m) {
        const model = decodeURIComponent(m[1]);
        const voice = parsed?.generationConfig?.speechConfig?.voiceConfig?.prebuiltVoiceConfig?.voiceName || '';
        const text = parsed?.contents?.[0]?.parts?.[0]?.text || '';
        state.generate.push({ model, voice, text });
        if (state.failModels.has(model)) {
          sendJson(429, { error: { code: 429, message: 'Quota exceeded for mock' } });
          return;
        }
        sendJson(200, {
          candidates: [
            {
              content: { parts: [{ inlineData: { mimeType: 'audio/l16; rate=24000; channels=1', data: tone.pcm.toString('base64') } }] },
              finishReason: 'STOP',
            },
          ],
        });
        return;
      }
      sendJson(404, { error: { code: 404, message: `mock: not found ${url}` } });
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, base: `http://127.0.0.1:${server.address().port}`, state };
}

async function startServer(env) {
  const port = 3400 + Math.floor(Math.random() * 500);
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  child.stdout.on('data', (d) => (logs += d));
  child.stderr.on('data', (d) => (logs += d));
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 60; i += 1) {
    try {
      const r = await fetch(`${base}/healthz`);
      if (r.ok) return { child, base, getLogs: () => logs };
    } catch {
      /* not yet */
    }
    await sleep(250);
  }
  child.kill();
  throw new Error(`server did not start: ${logs}`);
}

async function jfetch(url, opts = {}) {
  const res = await fetch(url, {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { res, data, text };
}

function ffprobeJson(file) {
  const out = execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], { encoding: 'utf8' });
  return JSON.parse(out);
}

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

async function main() {
  const mock = await startMockGemini();
  const server = await startServer({ GEMINI_API_BASE: mock.base, GEMINI_API_KEY: '' });
  const { base } = server;
  console.log(`test server: ${base}`);

  try {
    section('0. 헬스·설정');
    await test('GET /healthz → 200 ok', async () => {
      const { res, data } = await jfetch(`${base}/healthz`);
      assert.equal(res.status, 200);
      assert.equal(data.ok, true);
      assert.equal(data.service, 'daehan-shorts');
    });
    await test('GET /api/config → 성우 11명(✨ Gemini 8 + ⚡ 기본 3)·BGM 4종·렌더 규격', async () => {
      const { res, data } = await jfetch(`${base}/api/config`);
      assert.equal(res.status, 200);
      assert.equal(data.voices.length, 11, `voices ${data.voices.length}`);
      assert.equal(data.voices.filter((v) => v.provider === 'gemini').length, 8);
      assert.equal(data.voices.filter((v) => v.provider === 'msedge-tts').length, 3);
      assert.ok(data.voices.some((v) => v.id === 'ko-KR-SunHiNeural'));
      assert.ok(data.voices.some((v) => v.id === 'ko-KR-InJoonNeural'));
      assert.ok(data.voices.some((v) => v.id === 'ko-KR-HyunsuMultilingualNeural'));
      assert.ok(!data.voices.some((v) => /^en-/i.test(v.id)), '영어 멀티링구얼 성우는 목록에서 제외');
      assert.equal(data.geminiConfigured, false);
      assert.equal(data.defaultVoice, 'ko-KR-SunHiNeural');
      assert.deepEqual(data.geminiTtsModels, ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts', 'gemini-3.1-flash-tts-preview', 'gemini-2.5-flash-preview-tts']);
      assert.ok(data.bgm.length >= 3);
      assert.equal(data.render.width, 720);
      assert.equal(data.render.height, 1280);
    });
    await test('프론트엔드 정적 페이지(GET /) 서빙', async () => {
      const r = await fetch(`${base}/`);
      const html = await r.text();
      assert.equal(r.status, 200);
      assert.match(html, /대한쇼츠 스튜디오/);
    });
    await test('Gemini 모델 우선순위: 최고 모델(gemini-4-hydrogen) 1순위 + 최신→안정 폴백 순서', async () => {
      const { res, data } = await jfetch(`${base}/api/config`);
      assert.equal(res.status, 200);
      assert.ok(Array.isArray(data.geminiModels));
      assert.equal(data.geminiModels[0], 'gemini-4-hydrogen');
      const order = ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash'];
      let prev = -1;
      for (const m of order) {
        const idx = data.geminiModels.indexOf(m);
        assert.ok(idx > prev, `model order ${m} idx ${idx}`);
        prev = idx;
      }
      assert.deepEqual(data.targetDurations, [30, 45, 60]);
    });

    section('0-2. v1.3.0 연출 설정');
    await test('GET /api/config → 템플릿 4종·플랫폼 3종 세이프존·자동 비율·아웃트로 문구·레이아웃', async () => {
      const { res, data } = await jfetch(`${base}/api/config`);
      assert.equal(res.status, 200);
      assert.equal(data.version, '1.3.0');
      assert.equal(data.templates.length, 4);
      assert.deepEqual(
        data.templates.map((t) => t.id).sort(),
        ['clean-card', 'modern-shorts', 'news-info', 'variety-pop'].sort(),
      );
      assert.ok(data.templates.every((t) => t.name && t.desc && /^#[0-9A-F]{6}$/i.test(t.highlightColor)));
      assert.equal(new Set(data.templates.map((t) => t.highlightColor)).size, 4, '템플릿별 포인트 컬러 구분');
      assert.equal(data.platforms.length, 3);
      assert.deepEqual(data.platforms.map((p) => p.id).sort(), ['instagram', 'naver', 'youtube'].sort());
      const yt = data.platforms.find((p) => p.id === 'youtube');
      const ig = data.platforms.find((p) => p.id === 'instagram');
      const nv = data.platforms.find((p) => p.id === 'naver');
      assert.equal(yt.recommendedSec, 60);
      assert.equal(ig.recommendedSec, 45);
      assert.equal(nv.recommendedSec, 60);
      assert.ok(ig.safe.bottom > yt.safe.bottom, '인스타 하단 세이프존이 유튜브보다 큼');
      assert.ok(ig.safe.right > yt.safe.right, '인스타 우측 세이프존(좋아요·댓글)이 더 큼');
      assert.equal(data.outroPhrase, '자세한 정보는 고정댓글이나 블로그에서 확인해 보세요!');
      assert.deepEqual(data.aspectModes.map((m) => m.id), ['auto', 'blur-fit', 'cover-zoom']);
      assert.equal(Object.keys(data.layouts).length, 4);
      for (const t of data.templates) {
        for (const p of data.platforms) {
          const l = data.layouts[t.id][p.id];
          assert.ok(l.subtitle.marginV >= l.safe.bottom, `${t.id}/${p.id} subtitle marginV(${l.subtitle.marginV}) >= safe.bottom(${l.safe.bottom})`);
          assert.ok(l.bannerTop > l.safe.top, `${t.id}/${p.id} bannerTop below top safe zone`);
          assert.ok(l.aux.top > l.bannerTop, `${t.id}/${p.id} aux below banner`);
        }
      }
      const ytM = data.layouts['modern-shorts'].youtube.subtitle.marginV;
      const igM = data.layouts['modern-shorts'].instagram.subtitle.marginV;
      const nvM = data.layouts['modern-shorts'].naver.subtitle.marginV;
      assert.ok(igM > ytM && igM > nvM, `플랫폼별 자막 Y좌표 자동 조정: ig${igM} yt${ytM} nv${nvM}`);
      for (const t of TEMPLATES) assert.ok(data.templates.some((x) => x.id === t.id));
      for (const p of PLATFORMS) assert.ok(data.platforms.some((x) => x.id === p.id));
    });

    section('1. 네이버 블로그 스크래핑');
    let scraped = null;
    await test('실제 네이버 블로그(m.blog.naver.com/elevator119_) → 최신 글 제목·본문·사진 추출', async () => {
      const { res, data } = await jfetch(`${base}/api/scrape-blog`, { body: { url: 'https://m.blog.naver.com/elevator119_' } });
      assert.equal(res.status, 200, JSON.stringify(data));
      assert.ok(data.title && data.title.length > 3, 'title');
      assert.ok(data.text && data.text.length > 150, `text length ${data.text?.length}`);
      assert.ok(data.images.length >= 3, `images ${data.images.length}`);
      assert.match(data.url, /^https:\/\/blog\.naver\.com\/elevator119_\//);
      assert.ok(data.images[0].proxyUrl.startsWith('/api/proxy-image?url='));
      scraped = data;
    });
    await test('이미지 프록시(/api/proxy-image) → 200 image/* (Referer 차단 우회)', async () => {
      assert.ok(scraped, 'scrape 먼저 성공해야 함');
      const imgUrl = scraped.images[0].proxyUrl;
      const r = await fetch(`${base}${imgUrl}`);
      assert.equal(r.status, 200);
      assert.match(r.headers.get('content-type') || '', /^image\//);
      const buf = Buffer.from(await r.arrayBuffer());
      assert.ok(buf.length > 2000, `image bytes ${buf.length}`);
      fs.writeFileSync(path.join(OUT_DIR, 'proxy-image-sample.jpg'), buf);
    });
    await test('개별 글 URL(blog.naver.com/elevator119_/글번호)도 같은 글로 파싱', async () => {
      assert.ok(scraped, 'scrape 먼저 성공해야 함');
      const { res, data } = await jfetch(`${base}/api/scrape-blog`, { body: { url: scraped.url } });
      assert.equal(res.status, 200);
      assert.equal(String(data.logNo), String(scraped.logNo));
      assert.equal(data.title, scraped.title);
    });
    await test('잘못된 주소(카페) → 400 한국어 오류', async () => {
      const { res, data } = await jfetch(`${base}/api/scrape-blog`, { body: { url: 'https://cafe.naver.com/elcafe' } });
      assert.equal(res.status, 400);
      assert.equal(data.ok, false);
      assert.match(data.error, /네이버 블로그/);
    });
    await test('화이트리스트 밖 이미지 프록시 요청 → 400', async () => {
      const r = await fetch(`${base}/api/proxy-image?url=${encodeURIComponent('https://example.com/a.jpg')}`);
      assert.equal(r.status, 400);
    });

    section('1-2. 로컬 사진 업로드');
    let uploaded = null;
    await test('PNG data URL 업로드 → /api/files/:id 로 조회', async () => {
      const { res, data } = await jfetch(`${base}/api/upload-image`, {
        body: { dataUrl: `data:image/png;base64,${TINY_PNG.toString('base64')}`, name: 'test.png' },
      });
      assert.equal(res.status, 200, JSON.stringify(data));
      assert.ok(data.url.startsWith('/api/files/'));
      uploaded = data;
      const r2 = await fetch(`${base}${data.url}`);
      assert.equal(r2.status, 200);
      assert.equal(r2.headers.get('content-type'), 'image/png');
    });
    await test('이미지가 아닌 데이터 업로드 → 415', async () => {
      const { res } = await jfetch(`${base}/api/upload-image`, { body: { base64: Buffer.from('not an image').toString('base64') } });
      assert.equal(res.status, 415);
    });

    section('2. AI 대본 생성');
    let localScript = null;
    await test('API 키 없이 로컬 규칙 기반 대본(5~6씬 + 메타데이터) 생성', async () => {
      assert.ok(scraped, 'scrape 먼저 성공해야 함');
      const { res, data } = await jfetch(`${base}/api/generate-script`, {
        body: { text: scraped.text, title: scraped.title, images: scraped.images.slice(0, 6).map((i) => i.url), url: scraped.url },
      });
      assert.equal(res.status, 200, JSON.stringify(data));
      assert.equal(data.provider, 'local-fallback');
      assert.ok(data.scenes.length >= 5 && data.scenes.length <= 6, `scenes ${data.scenes.length}`);
      for (const sc of data.scenes) {
        assert.ok(sc.title && sc.narration && sc.subtitle, 'scene fields');
        assert.ok(['zoom-in', 'zoom-out', 'pan'].includes(sc.motion));
        assert.ok(sc.durationSec >= 2.5 && sc.durationSec <= 12);
        assert.ok(/^https?:\/\//.test(sc.imageUrl), 'imageUrl');
        assert.ok(sc.subtitle.split('\n').length <= 2, 'subtitle max 2 lines');
      }
      const total = data.scenes.reduce((a, s) => a + s.durationSec, 0);
      assert.ok(total >= 15 && total <= 60, `total duration ${total}`);
      assert.match(data.metadata.youtube.title, /#Shorts/);
      assert.ok(Array.isArray(data.metadata.youtube.tags) && data.metadata.youtube.tags.length > 0);
      assert.ok(data.metadata.instagram.caption.length > 5);
      assert.ok(data.metadata.naver.hashtags.length <= 5);
      localScript = data;
    });
    await test('본문이 너무 짧으면 400', async () => {
      const { res, data } = await jfetch(`${base}/api/generate-script`, { body: { text: '짧음' } });
      assert.equal(res.status, 400);
      assert.equal(data.ok, false);
    });
    await test('Gemini 모델 폴백: 2.5-flash 429 → 2.5-flash-lite 성공(JSON 파싱·정규화)', async () => {
      assert.ok(scraped, 'scrape 먼저 성공해야 함');
      const { res, data } = await jfetch(`${base}/api/generate-script`, {
        body: {
          text: scraped.text,
          title: scraped.title,
          images: scraped.images.slice(0, 6).map((i) => i.url),
          geminiApiKey: 'test-mock-key',
        },
      });
      assert.equal(res.status, 200, JSON.stringify(data));
      assert.equal(data.provider, 'gemini');
      assert.equal(data.model, 'gemini-2.5-flash-lite');
      assert.equal(data.scenes.length, 5);
      assert.equal(data.scenes[0].title, '훅');
      assert.ok(data.scenes[0].imageUrl.startsWith('https://'));
      assert.equal(data.metadata.youtube.title, '강서구 빌라 엘리베이터 비상통화장치 교체 후기 #Shorts');
      assert.ok(data.metadata.naver.hashtags.length <= 5);
    });

    section('2-2. 목표 영상 길이(30~60초)별 구어체 대본');
    const assertColloquial = (scenes, [minLen, maxLen]) => {
      for (const sc of scenes) {
        const len = [...sc.narration].length;
        assert.ok(len >= minLen && len <= maxLen, `narration ${len}자 (${minLen}~${maxLen}): ${sc.narration}`);
        assert.ok(!/(합니다|습니다|했습니다|입니다)[.?]?$/.test(sc.narration.trim()), `문어체 종결: ${sc.narration}`);
        assert.ok(!/[#\p{Extended_Pictographic}]/u.test(sc.narration), `해시태그·이모지: ${sc.narration}`);
        const lines = sc.subtitle.split('\n');
        assert.ok(lines.length >= 1 && lines.length <= 2, `subtitle lines ${lines.length}`);
        for (const line of lines) assert.ok([...line].length <= 14, `subtitle line too long: ${line}`);
        assert.notEqual(sc.subtitle.replace(/\s/g, ''), sc.narration.replace(/\s/g, ''), '자막=대사 동일');
      }
    };
    let script30 = null;
    let script60 = null;
    await test('30초 타깃: 로컬 대본 4~5씬 · 씬당 45~65자 · 구어체', async () => {
      assert.ok(scraped, 'scrape 먼저 성공해야 함');
      const { res, data } = await jfetch(`${base}/api/generate-script`, {
        body: { text: scraped.text, title: scraped.title, images: scraped.images.slice(0, 6).map((i) => i.url), url: scraped.url, targetDurationSec: 30 },
      });
      assert.equal(res.status, 200, JSON.stringify(data));
      assert.equal(data.provider, 'local-fallback');
      assert.equal(data.targetDurationSec, 30);
      assert.equal(data.durationProfile.key, 'short');
      assert.ok(data.scenes.length >= 4 && data.scenes.length <= 5, `scenes ${data.scenes.length}`);
      assertColloquial(data.scenes, [45, 65]);
      script30 = data;
    });
    await test('45초(기본): 로컬 대본 5~6씬 · 씬당 60~80자 · 구어체', async () => {
      assert.ok(scraped, 'scrape 먼저 성공해야 함');
      const { res, data } = await jfetch(`${base}/api/generate-script`, {
        body: { text: scraped.text, title: scraped.title, images: scraped.images.slice(0, 6).map((i) => i.url), url: scraped.url },
      });
      assert.equal(res.status, 200, JSON.stringify(data));
      assert.equal(data.targetDurationSec, 45);
      assert.ok(data.scenes.length >= 5 && data.scenes.length <= 6, `scenes ${data.scenes.length}`);
      assertColloquial(data.scenes, [60, 80]);
    });
    await test('60초 타깃: 로컬 대본 7~8씬 · 씬당 65~90자 · 구어체', async () => {
      assert.ok(scraped, 'scrape 먼저 성공해야 함');
      const { res, data } = await jfetch(`${base}/api/generate-script`, {
        body: { text: scraped.text, title: scraped.title, images: scraped.images.slice(0, 6).map((i) => i.url), url: scraped.url, targetDurationSec: 60 },
      });
      assert.equal(res.status, 200, JSON.stringify(data));
      assert.equal(data.targetDurationSec, 60);
      assert.equal(data.durationProfile.key, 'long');
      assert.ok(data.scenes.length >= 7 && data.scenes.length <= 8, `scenes ${data.scenes.length}`);
      assertColloquial(data.scenes, [65, 90]);
      script60 = data;
    });
    await test('targetDurationSec 범위 보정 (10 → 30, 120 → 60)', async () => {
      assert.ok(scraped, 'scrape 먼저 성공해야 함');
      const low = await jfetch(`${base}/api/generate-script`, {
        body: { text: scraped.text, title: scraped.title, targetDurationSec: 10 },
      });
      assert.equal(low.res.status, 200);
      assert.equal(low.data.targetDurationSec, 30);
      assert.ok(low.data.scenes.length <= 5);
      const high = await jfetch(`${base}/api/generate-script`, {
        body: { text: scraped.text, title: scraped.title, targetDurationSec: 120 },
      });
      assert.equal(high.res.status, 200);
      assert.equal(high.data.targetDurationSec, 60);
      assert.ok(high.data.scenes.length >= 7);
    });
    await test('Gemini: 최고 모델부터 시도(404·429 폴백) + 60초 지침·7~8씬 그대로 유지', async () => {
      assert.ok(scraped, 'scrape 먼저 성공해야 함');
      const before = mock.requests.length;
      const { res, data } = await jfetch(`${base}/api/generate-script`, {
        body: {
          text: scraped.text,
          title: scraped.title,
          images: scraped.images.slice(0, 6).map((i) => i.url),
          url: scraped.url,
          geminiApiKey: 'test-mock-key',
          targetDurationSec: 60,
        },
      });
      assert.equal(res.status, 200, JSON.stringify(data));
      assert.equal(data.provider, 'gemini');
      assert.equal(data.model, 'gemini-2.5-flash-lite');
      assert.equal(data.targetDurationSec, 60);
      assert.ok(data.scenes.length >= 7 && data.scenes.length <= 8, `scenes ${data.scenes.length}`);
      const tried = mock.requests.slice(before).map((r) => r.model);
      assert.equal(tried[0], 'gemini-4-hydrogen', `first model ${tried[0]}`);
      assert.ok(tried.includes('gemini-3.8-flash') && tried.includes('gemini-2.5-flash') && tried.includes('gemini-2.5-flash-lite'), tried.join(','));
      const prompt = mock.requests.slice(before).map((r) => r.prompt).pop() || '';
      assert.match(prompt, /60초/);
      assert.match(prompt, /7~8개/);
      assert.match(prompt, /구어체/);
      assert.match(prompt, /~합니다/);
      assert.match(prompt, /subtitle/);
      assert.match(prompt, /65~90자/);
    });

    section('2-3. v1.3.0 대본·자막 연출: 강조 단어·보조자막·아웃트로·자동 BGM·Gemini 프롬프트');
    await test('로컬 대본: 씬별 highlightWords(1~3, 자막 내 존재) · 예능 보조자막 · fitMode auto', async () => {
      for (const script of [localScript, script30, script60]) {
        assert.ok(script, 'script 필요');
        for (const sc of script.scenes) {
          assert.ok(Array.isArray(sc.highlightWords) && sc.highlightWords.length >= 1 && sc.highlightWords.length <= 3, `highlightWords ${JSON.stringify(sc.highlightWords)}`);
          for (const w of sc.highlightWords) assert.ok(sc.subtitle.includes(w), `강조 단어 "${w}" 가 자막(${JSON.stringify(sc.subtitle)})에 없음`);
          assert.ok(sc.auxSubtitle && /[\p{Extended_Pictographic}]/u.test(sc.auxSubtitle), `auxSubtitle ${sc.auxSubtitle}`);
          assert.equal(sc.auxEnabled, true);
          assert.equal(sc.fitMode, 'auto');
        }
      }
    });
    await test('쇼츠 카피 자막: 2줄 균형 · 문장 잘라내기 아님 · 1초에 꽂히는 짧은 카피', async () => {
      assert.ok(localScript, 'localScript 필요');
      for (const sc of localScript.scenes) {
        const lines = sc.subtitle.split('\n');
        assert.ok(lines.length === 1 || lines.length === 2, `lines ${lines.length}`);
        for (const line of lines) {
          assert.ok([...line].length <= 14, `줄 길이 ${[...line].length}: ${line}`);
          assert.ok(!/[.。]$/.test(line) || /[!?]$/.test(line), `카피에 마침표: ${line}`);
        }
        assert.ok(sc.subtitle.includes('!') || sc.subtitle.includes('?') || sc.subtitle.includes(','), `카피 리듬: ${sc.subtitle}`);
        assert.notEqual(sc.subtitle.replace(/\s/g, ''), sc.narration.replace(/\s/g, ''));
      }
      assert.ok(localScript.scenes[0].subtitle.includes('1순위') && localScript.scenes[0].subtitle.includes('비상통화장치'), `훅 카피: ${localScript.scenes[0].subtitle}`);
    });
    await test('아웃트로 고정 문구: 마지막 씬 대본·자막에 기본 포함, includeOutro:false 면 제외', async () => {
      assert.ok(localScript && script60, 'script 필요');
      const phrase = '자세한 정보는 고정댓글이나 블로그에서 확인해 보세요!';
      for (const script of [localScript, script30, script60]) {
        const last = script.scenes[script.scenes.length - 1];
        assert.ok(last.narration.includes(phrase), `아웃트로 대사: ${last.narration}`);
        assert.ok(/고정댓글/.test(last.subtitle) && /블로그/.test(last.subtitle), `아웃트로 자막: ${last.subtitle}`);
        assert.ok(script.outro.included === true && script.outro.phrase === phrase);
      }
      const { res, data } = await jfetch(`${base}/api/generate-script`, {
        body: { text: scraped.text, title: scraped.title, targetDurationSec: 45, includeOutro: false },
      });
      assert.equal(res.status, 200);
      const last = data.scenes[data.scenes.length - 1];
      assert.ok(!last.narration.includes(phrase), `아웃트로 제외 대사: ${last.narration}`);
      assert.ok(!/고정댓글이나/.test(last.subtitle), `아웃트로 제외 자막: ${last.subtitle}`);
      assert.equal(data.outro.included, false);
      // 커스텀 문구
      const custom = await jfetch(`${base}/api/generate-script`, {
        body: { text: scraped.text, title: scraped.title, targetDurationSec: 45, outroText: '자세한 내용은 고정댓글과 블로그에서 확인하세요!' },
      });
      assert.ok(custom.data.scenes[custom.data.scenes.length - 1].narration.includes('고정댓글과 블로그에서 확인하세요!'));
    });
    await test('자동 BGM 매칭: 긴급·수리정보(bright) / 일상·꿀팁(calm) / 신뢰·홍보(cinematic)', async () => {
      assert.ok(localScript, 'localScript 필요');
      assert.equal(localScript.recommendedBgm.bgmId, 'bright');
      assert.equal(localScript.recommendedBgm.tone, 'urgent');
      assert.ok(localScript.recommendedBgm.bgmVolume >= 0.06 && localScript.recommendedBgm.bgmVolume <= 0.2);
      assert.ok(localScript.recommendedBgm.reason.length > 4);
      const tip = await jfetch(`${base}/api/generate-script`, {
        body: { text: '엘리베이터를 오래 쓰는 평소 생활 꿀팁! 작은 습관만 바꾸면 쉽게 간단하게 관리할 수 있어요. 알아두면 좋은 방법을 알려드릴게요. 체크해 보세요.', title: '평소에 알면 좋은 엘리베이터 생활 꿀팁 방법' },
      });
      assert.equal(tip.res.status, 200, JSON.stringify(tip.data));
      assert.equal(tip.data.recommendedBgm.bgmId, 'calm');
      const trust = await jfetch(`${base}/api/generate-script`, {
        body: { text: '대한승강기는 전문 기술력과 정직한 시공으로 고객의 신뢰를 지켜 왔습니다. 상담과 견적 문의, 시공 실적과 후기에 늘 감사드리며 책임과 약속을 다합니다.', title: '대한승강기 전문 상담·시공 후기' },
      });
      assert.equal(trust.res.status, 200, JSON.stringify(trust.data));
      assert.equal(trust.data.recommendedBgm.bgmId, 'cinematic');
    });
    let geminiV13 = null;
    await test('Gemini 프롬프트 v1.3: 자연스러운 구어 대본·1초 쇼츠 카피·highlightWords·auxSubtitle·아웃트로·BGM·템플릿/플랫폼 지침', async () => {
      const before = mock.requests.length;
      const { res, data } = await jfetch(`${base}/api/generate-script`, {
        body: {
          text: scraped.text,
          title: scraped.title,
          images: scraped.images.slice(0, 6).map((i) => i.url),
          url: scraped.url,
          geminiApiKey: 'test-mock-key',
          targetDurationSec: 45,
          templateId: 'variety-pop',
          targetPlatform: 'instagram',
        },
      });
      assert.equal(res.status, 200, JSON.stringify(data));
      assert.equal(data.provider, 'gemini');
      assert.equal(data.templateId, 'variety-pop');
      assert.equal(data.targetPlatform, 'instagram');
      assert.equal(data.platformInfo.recommendedSec, 45);
      const prompt = mock.requests.slice(before).map((r) => r.prompt).pop() || '';
      assert.match(prompt, /예능\/리액션형/);
      assert.match(prompt, /인스타 릴스/);
      assert.match(prompt, /~45초 권장/);
      assert.match(prompt, /소리 끄고 봐도 1초 만에 꽂히는 쇼츠 카피/);
      assert.match(prompt, /점검 1순위, 비상통화장치!/);
      assert.match(prompt, /highlightWords/);
      assert.match(prompt, /auxSubtitle/);
      assert.match(prompt, /예능 보조자막/);
      assert.match(prompt, /자세한 정보는 고정댓글이나 블로그에서 확인해 보세요!/);
      assert.match(prompt, /recommendedBgm/);
      assert.match(prompt, /포인트가 있어요/);
      assert.match(prompt, /구어체/);
      geminiV13 = data;
    });
    await test('Gemini 응답 정규화: AI 강조단어·보조자막 유지 · 아웃트로 강제 반영 · AI 추천 BGM 채택', async () => {
      assert.ok(geminiV13, 'geminiV13 필요');
      const s0 = geminiV13.scenes[0];
      assert.deepEqual(s0.highlightWords, ['빌라 엘리베이터', '검사 지적']);
      assert.equal(s0.auxSubtitle, '💡 핵심 포인트!');
      assert.equal(s0.auxEnabled, true);
      assert.ok(geminiV13.scenes.every((sc) => sc.highlightWords.length >= 1));
      assert.equal(geminiV13.recommendedBgm.bgmId, 'calm');
      assert.equal(geminiV13.recommendedBgm.bgmVolume, 0.11);
      assert.equal(geminiV13.recommendedBgm.reason, '모의 추천: 잔잔한 꿀팁 톤');
      const last = geminiV13.scenes[geminiV13.scenes.length - 1];
      assert.ok(last.narration.includes('자세한 정보는 고정댓글이나 블로그에서 확인해 보세요!'), `아웃트로 대사 강제 반영: ${last.narration}`);
      assert.ok(/고정댓글/.test(last.subtitle) && /블로그/.test(last.subtitle), `아웃트로 자막 강제 반영: ${last.subtitle}`);
      assert.ok(last.subtitle.split('\n').every((l) => [...l].length <= 14));
    });

    section('3. 한국어 AI 성우 TTS');
    const ttsList = [];
    await test('여성 성우(선희) 한국어 TTS → MP3 + 실제 길이 측정', async () => {
      const text = '안녕하세요. 대한승강기입니다. 오늘은 빌라 엘리베이터 비상통화장치 교체 현장을 소개합니다.';
      const { res, data } = await jfetch(`${base}/api/tts`, { body: { text, voice: 'ko-KR-SunHiNeural' } });
      assert.equal(res.status, 200, JSON.stringify(data));
      assert.ok(data.audioId && data.audioUrl);
      assert.ok(data.durationSec > 2 && data.durationSec < 15, `duration ${data.durationSec}`);
      const r2 = await fetch(`${base}${data.audioUrl}`);
      assert.equal(r2.status, 200);
      assert.match(r2.headers.get('content-type') || '', /audio\/mpeg/);
      const buf = Buffer.from(await r2.arrayBuffer());
      assert.ok(buf.length > 8000, `mp3 bytes ${buf.length}`);
      const tmp = path.join(OUT_DIR, 'tts-sample.mp3');
      fs.writeFileSync(tmp, buf);
      const probe = ffprobeJson(tmp);
      const real = Number(probe.format.duration);
      assert.ok(Math.abs(real - data.durationSec) < 0.4, `duration mismatch: api=${data.durationSec} ffprobe=${real}`);
      ttsList.push(data);
    });
    await test('남성 성우(인준) TTS 도 동작', async () => {
      const { res, data } = await jfetch(`${base}/api/tts`, { body: { text: 'KC 인증 국산 신품으로 교체하고 배선을 깔끔하게 정리했습니다.', voice: 'ko-KR-InJoonNeural' } });
      assert.equal(res.status, 200, JSON.stringify(data));
      assert.equal(data.voice, 'ko-KR-InJoonNeural');
      assert.ok(data.durationSec > 1);
      ttsList.push(data);
    });
    await test('빈 대사 TTS → 400', async () => {
      const { res } = await jfetch(`${base}/api/tts`, { body: { text: '   ' } });
      assert.equal(res.status, 400);
    });

    section('3-2. 성우 목록(✨ Gemini 8 + ⚡ 기본 3) + 미리듣기 API');
    await test('GET /api/tts/voices → Gemini·무료 성우 구분 + 한국어 이름·성별·톤 설명', async () => {
      const { res, data } = await jfetch(`${base}/api/tts/voices`);
      assert.equal(res.status, 200);
      assert.equal(data.count, 11);
      assert.ok(Array.isArray(data.voices) && data.voices.length === 11, `voices ${data.voices?.length}`);
      for (const v of data.voices) {
        assert.ok(v.id && v.name && v.gender && v.desc && v.tone, `voice fields: ${JSON.stringify(v)}`);
        assert.ok(['여성', '남성'].includes(v.gender));
        assert.ok(v.desc.length >= 8);
        assert.ok(['gemini', 'msedge-tts'].includes(v.provider), `provider ${v.provider}`);
      }
      const geminiVoices = data.voices.filter((v) => v.provider === 'gemini');
      const edgeVoices = data.voices.filter((v) => v.provider === 'msedge-tts');
      assert.equal(geminiVoices.length, 8);
      assert.ok(geminiVoices.length >= 6 && geminiVoices.length <= 8);
      assert.ok(geminiVoices.some((v) => v.gender === '여성') && geminiVoices.some((v) => v.gender === '남성'));
      assert.deepEqual(edgeVoices.map((v) => v.id).sort(), ['ko-KR-HyunsuMultilingualNeural', 'ko-KR-InJoonNeural', 'ko-KR-SunHiNeural'].sort());
      assert.ok(edgeVoices.every((v) => v.provider === 'msedge-tts'));
      assert.ok(!data.voices.some((v) => /^en-/i.test(v.id)), '영어 멀티링구얼 5명은 목록에서 제거');
      assert.equal(data.defaultVoice, 'ko-KR-SunHiNeural');
      assert.equal(data.geminiConfigured, false);
      assert.equal(data.previewText, '안녕하세요, 오늘 꼭 알아두셔야 할 핵심 포인트만 쏙쏙 정리해 드릴게요!');
    });
    await test('POST /api/tts/preview → 기본 성우(선희) 미리듣기 MP3 (>1KB) + 캐시', async () => {
      const { res, data } = await jfetch(`${base}/api/tts/preview`, { body: { voice: 'ko-KR-SunHiNeural' } });
      assert.equal(res.status, 200, JSON.stringify(data));
      assert.equal(data.voice, 'ko-KR-SunHiNeural');
      assert.equal(data.voiceName, '선희');
      assert.equal(data.provider, 'msedge-tts');
      assert.equal(data.previewText, '안녕하세요, 오늘 꼭 알아두셔야 할 핵심 포인트만 쏙쏙 정리해 드릴게요!');
      assert.ok(data.audioUrl.startsWith('/api/audio/'));
      assert.ok(data.durationSec > 2 && data.durationSec < 12, `dur ${data.durationSec}`);
      const r2 = await fetch(`${base}${data.audioUrl}`);
      assert.equal(r2.status, 200);
      assert.match(r2.headers.get('content-type') || '', /audio\/mpeg/);
      const buf = Buffer.from(await r2.arrayBuffer());
      assert.ok(buf.length > 1024, `bytes ${buf.length}`);
      const again = await jfetch(`${base}/api/tts/preview`, { body: { voice: 'ko-KR-SunHiNeural' } });
      assert.equal(again.res.status, 200);
      assert.equal(again.data.audioId, data.audioId);
      assert.equal(again.data.cached, true);
    });
    await test('키 미설정 시 Gemini 성우 미리듣기 → 같은 성별 기본 무료 성우(선희/인준)로 자동 폴백', async () => {
      const female = await jfetch(`${base}/api/tts/preview`, { body: { voice: 'gemini-ko-kr-commercial-12' } });
      assert.equal(female.res.status, 200, JSON.stringify(female.data));
      assert.equal(female.data.requestedVoice, 'gemini-ko-kr-commercial-12');
      assert.equal(female.data.voice, 'ko-KR-SunHiNeural');
      assert.equal(female.data.provider, 'msedge-tts');
      assert.equal(female.data.fallback, true);
      assert.match(female.data.warning, /GEMINI_API_KEY/);
      assert.ok(female.data.durationSec > 1.5);
      const male = await jfetch(`${base}/api/tts/preview`, { body: { voice: 'gemini-ko-kr-storyteller-8' } });
      assert.equal(male.res.status, 200, JSON.stringify(male.data));
      assert.equal(male.data.voice, 'ko-KR-InJoonNeural');
      assert.equal(male.data.fallback, true);
    });
    await test('등록된 모든 성우 전수 미리듣기 → 전부 MP3(>1KB) 생성 (키 없으면 Gemini 성우는 기본 성우로 폴백)', async () => {
      const { data: list } = await jfetch(`${base}/api/tts/voices`);
      for (const v of list.voices) {
        // eslint-disable-next-line no-await-in-loop
        const { res, data } = await jfetch(`${base}/api/tts/preview`, { body: { voice: v.id } });
        assert.equal(res.status, 200, `${v.id}: ${JSON.stringify(data)}`);
        assert.equal(data.requestedVoice, v.id);
        assert.equal(data.voiceName, v.name);
        if (v.provider === 'gemini') {
          assert.equal(data.fallback, true, `${v.id} fallback`);
          assert.equal(data.voice, v.gender === '여성' ? 'ko-KR-SunHiNeural' : 'ko-KR-InJoonNeural', `${v.id} fallback voice ${data.voice}`);
        } else {
          assert.equal(data.voice, v.id);
          assert.equal(data.provider, 'msedge-tts', `${v.id} provider ${data.provider}`);
          assert.equal(data.fallback, false);
        }
        assert.ok(data.durationSec > 1.5, `${v.id} dur ${data.durationSec}`);
        // eslint-disable-next-line no-await-in-loop
        const r = await fetch(`${base}${data.audioUrl}`);
        assert.equal(r.status, 200, v.id);
        // eslint-disable-next-line no-await-in-loop
        const buf = Buffer.from(await r.arrayBuffer());
        assert.ok(buf.length > 1024, `${v.id} bytes ${buf.length}`);
      }
      assert.equal(list.voices.length, 11);
    });
    await test('POST /api/tts/preview 알 수 없는 성우 → 기본 성우(선희)로 대체', async () => {
      const { res, data } = await jfetch(`${base}/api/tts/preview`, { body: { voice: 'no-such-voice' } });
      assert.equal(res.status, 200, JSON.stringify(data));
      assert.equal(data.voice, 'ko-KR-SunHiNeural');
      assert.ok(data.audioUrl);
    });
    await test('제거된 멀티링구얼 성우(아바) 요청 → 한국어 전용 선희로 연결', async () => {
      const { res, data } = await jfetch(`${base}/api/tts/preview`, { body: { voice: 'en-US-AvaMultilingualNeural' } });
      assert.equal(res.status, 200, JSON.stringify(data));
      assert.equal(data.requestedVoice, 'ko-KR-SunHiNeural');
      assert.equal(data.voice, 'ko-KR-SunHiNeural');
    });

    section('3-3. ✨ Gemini TTS (모의 Gemini · WAV/PCM→MP3 · 모델·성우 자동 폴백)');
    const mockTts = await startMockGeminiTts();
    const geminiServer = await startServer({
      GEMINI_API_BASE: mockTts.base,
      GEMINI_API_KEY: 'test-gemini-key',
      GEMINI_TTS_MODELS: 'gemini-3.8-flash-tts,gemini-3.8-flash-lite-tts',
    });
    const gemini31Server = await startServer({
      GEMINI_API_BASE: mockTts.base,
      GEMINI_API_KEY: 'test-gemini-key',
      GEMINI_TTS_MODELS: 'gemini-3.1-flash-tts-preview',
    });
    const geminiFailServer = await startServer({
      GEMINI_API_BASE: mockTts.base,
      GEMINI_API_KEY: 'test-gemini-key',
      GEMINI_TTS_MODELS: 'gemini-3.8-flash-tts',
    });
    try {
      await test('Gemini 키 연결 시 /api/config·/api/tts/voices → geminiConfigured true, 기본 성우가 Gemini AI 성우', async () => {
        const { res, data } = await jfetch(`${geminiServer.base}/api/config`);
        assert.equal(res.status, 200);
        assert.equal(data.geminiConfigured, true);
        assert.equal(data.defaultVoice, 'gemini-ko-kr-commercial-12');
        assert.equal(data.voices.filter((v) => v.provider === 'gemini').length, 8);
        const list = await jfetch(`${geminiServer.base}/api/tts/voices`);
        assert.equal(list.data.geminiConfigured, true);
        assert.equal(list.data.defaultVoice, 'gemini-ko-kr-commercial-12');
        assert.equal(list.data.count, 11);
      });
      await test('3.8 Flash TTS 429 → 3.8 Flash-Lite(raw L16 PCM) 자동 폴백 + PCM→MP3(24kHz·모노·128k)', async () => {
        mockTts.state.mode = 'first429';
        mockTts.state.interactions.length = 0;
        const text = '엘리베이터 비상통화장치 교체 현장, 핵심만 빠르게 알려드릴게요.';
        const { res, data } = await jfetch(`${geminiServer.base}/api/tts`, { body: { text, voice: 'gemini-ko-kr-commercial-12' } });
        assert.equal(res.status, 200, JSON.stringify(data));
        assert.equal(data.provider, 'gemini');
        assert.equal(data.model, 'gemini-3.8-flash-lite-tts');
        assert.equal(data.requestedVoice, 'gemini-ko-kr-commercial-12');
        assert.equal(data.voice, 'gemini-ko-kr-commercial-12');
        assert.equal(data.voiceName, '하은');
        assert.equal(data.fallback, false);
        assert.ok(!data.warning, `warning ${data.warning}`);
        // 1차 3.8 Flash(429) → 2차 3.8 Flash-Lite(성공): 둘 다 한국어 라이브러리 음성 + 쇼츠 스타일 지시를 보냈다
        assert.equal(mockTts.state.interactions.length, 2, JSON.stringify(mockTts.state.interactions));
        assert.equal(mockTts.state.interactions[0].model, 'gemini-3.8-flash-tts');
        assert.equal(mockTts.state.interactions[1].model, 'gemini-3.8-flash-lite-tts');
        for (const req of mockTts.state.interactions) {
          assert.equal(req.voice, 'ko-kr-commercial-12');
          assert.equal(req.text, text);
          assert.match(req.style, /쇼츠/);
          assert.match(req.style, /밝고 또렷/);
        }
        const r2 = await fetch(`${geminiServer.base}${data.audioUrl}`);
        assert.equal(r2.status, 200);
        assert.match(r2.headers.get('content-type') || '', /audio\/mpeg/);
        const buf = Buffer.from(await r2.arrayBuffer());
        assert.ok(buf.length > 4000, `mp3 bytes ${buf.length}`);
        const tmp = path.join(OUT_DIR, 'gemini-tts-sample.mp3');
        fs.writeFileSync(tmp, buf);
        const probe = ffprobeJson(tmp);
        const a = probe.streams.find((s) => s.codec_type === 'audio');
        assert.equal(a.codec_name, 'mp3');
        assert.equal(Number(a.sample_rate), 24000);
        assert.equal(Number(a.channels), 1);
        assert.ok(Math.abs(Number(probe.format.bit_rate) - 128000) < 8000, `bitrate ${probe.format.bit_rate}`);
        const real = Number(probe.format.duration);
        assert.ok(real > 0.8 && real < 1.6, `duration ${real}`);
        assert.ok(Math.abs(real - data.durationSec) < 0.35, `duration api=${data.durationSec} probe=${real}`);
        // 성공한 Gemini 결과는 캐시된다
        const again = await jfetch(`${geminiServer.base}/api/tts`, { body: { text, voice: 'gemini-ko-kr-commercial-12' } });
        assert.equal(again.res.status, 200);
        assert.equal(again.data.cached, true);
        assert.equal(again.data.audioId, data.audioId);
      });
      await test('3.8 Flash TTS(WAV 응답) 미리듣기 → 스타일 지시(speech_metadata) + MP3', async () => {
        mockTts.state.mode = 'ok';
        mockTts.state.interactions.length = 0;
        const { res, data } = await jfetch(`${geminiServer.base}/api/tts/preview`, { body: { voice: 'gemini-ko-kr-storyteller-8' } });
        assert.equal(res.status, 200, JSON.stringify(data));
        assert.equal(data.preview, true);
        assert.equal(data.provider, 'gemini');
        assert.equal(data.model, 'gemini-3.8-flash-tts');
        assert.equal(data.voiceName, '민준');
        assert.equal(mockTts.state.interactions.length, 1);
        assert.equal(mockTts.state.interactions[0].model, 'gemini-3.8-flash-tts');
        assert.equal(mockTts.state.interactions[0].voice, 'ko-kr-storyteller-8');
        assert.match(mockTts.state.interactions[0].style, /쇼츠/);
        assert.ok(data.durationSec > 0.8 && data.durationSec < 2, `dur ${data.durationSec}`);
      });
      await test('구형 TTS(gemini-3.1-flash-tts-preview · generateContent) → 라이브러리 음성을 prebuilt(Kore/Puck)로 매핑 + raw L16→MP3', async () => {
        mockTts.state.generate.length = 0;
        const f = await jfetch(`${gemini31Server.base}/api/tts`, { body: { text: '여성 성우 테스트 대사입니다.', voice: 'gemini-ko-kr-commercial-12' } });
        assert.equal(f.res.status, 200, JSON.stringify(f.data));
        assert.equal(f.data.provider, 'gemini');
        assert.equal(f.data.model, 'gemini-3.1-flash-tts-preview');
        assert.equal(f.data.voiceName, '하은');
        assert.equal(mockTts.state.generate[0].model, 'gemini-3.1-flash-tts-preview');
        assert.equal(mockTts.state.generate[0].voice, 'Kore');
        const m = await jfetch(`${gemini31Server.base}/api/tts`, { body: { text: '남성 성우 테스트 대사입니다.', voice: 'gemini-ko-kr-storyteller-8' } });
        assert.equal(m.res.status, 200, JSON.stringify(m.data));
        assert.equal(m.data.provider, 'gemini');
        assert.equal(mockTts.state.generate[1].voice, 'Puck');
        const r = await fetch(`${gemini31Server.base}${m.data.audioUrl}`);
        assert.equal(r.status, 200);
        const buf = Buffer.from(await r.arrayBuffer());
        const tmp31 = path.join(OUT_DIR, 'gemini-31-tts-sample.mp3');
        fs.writeFileSync(tmp31, buf);
        const probe = ffprobeJson(tmp31);
        const a = probe.streams.find((s) => s.codec_type === 'audio');
        assert.equal(a.codec_name, 'mp3');
        assert.equal(Number(a.sample_rate), 24000);
        assert.equal(Number(a.channels), 1);
      });
      await test('Gemini TTS 전체 실패(500) → 자동 Edge TTS 폴백(여성=선희 · 남성=인준) + 안내 문구', async () => {
        mockTts.state.mode = 'fail';
        const f = await jfetch(`${geminiFailServer.base}/api/tts`, { body: { text: '폴백 여성 테스트입니다.', voice: 'gemini-ko-kr-commercial-12' } });
        assert.equal(f.res.status, 200, JSON.stringify(f.data));
        assert.equal(f.data.requestedVoice, 'gemini-ko-kr-commercial-12');
        assert.equal(f.data.voice, 'ko-KR-SunHiNeural');
        assert.equal(f.data.provider, 'msedge-tts');
        assert.equal(f.data.fallback, true);
        assert.match(f.data.warning, /Gemini/);
        assert.equal(f.data.voiceName, '하은');
        assert.ok(f.data.durationSec > 0.5);
        const m = await jfetch(`${geminiFailServer.base}/api/tts`, { body: { text: '폴백 남성 테스트입니다.', voice: 'gemini-ko-kr-storyteller-8' } });
        assert.equal(m.res.status, 200, JSON.stringify(m.data));
        assert.equal(m.data.voice, 'ko-KR-InJoonNeural');
        assert.equal(m.data.provider, 'msedge-tts');
        assert.equal(m.data.fallback, true);
        mockTts.state.mode = 'ok';
      });
    } finally {
      geminiServer.child.kill('SIGTERM');
      gemini31Server.child.kill('SIGTERM');
      geminiFailServer.child.kill('SIGTERM');
      mockTts.server.close();
    }

    section('3-4. MP3/WAV 성우·오디오 직접 업로드 (POST /api/upload-audio)');
    let uploadedWav = null;
    let uploadedMp3 = null;
    await test('WAV 업로드 → 씬 길이 자동 측정(1.6초) + /api/audio/:id 스트림', async () => {
      const wav = makeToneAudio(1.6, 330).wav;
      const { res, data } = await jfetch(`${base}/api/upload-audio`, {
        body: { dataUrl: `data:audio/wav;base64,${wav.toString('base64')}`, name: 'speechma-voice.wav' },
      });
      assert.equal(res.status, 200, JSON.stringify(data));
      assert.ok(data.ok && data.audioId && data.audioUrl === `/api/audio/${data.audioId}`);
      assert.ok(Math.abs(data.durationSec - 1.6) < 0.15, `durationSec ${data.durationSec}`);
      assert.equal(data.mime, 'audio/wav');
      assert.equal(data.name, 'speechma-voice.wav');
      const r2 = await fetch(`${base}${data.audioUrl}`);
      assert.equal(r2.status, 200);
      assert.match(r2.headers.get('content-type') || '', /audio\/(wav|wave|x-wav)/);
      const buf = Buffer.from(await r2.arrayBuffer());
      assert.ok(buf.length > 10000, `bytes ${buf.length}`);
      uploadedWav = data;
    });
    await test('MP3 업로드(tts-sample.mp3) → 실제 길이 측정 + audio/mpeg 스트림', async () => {
      const mp3Path = path.join(OUT_DIR, 'tts-sample.mp3');
      assert.ok(fs.existsSync(mp3Path), 'tts-sample.mp3 필요');
      const mp3 = fs.readFileSync(mp3Path);
      const probe = ffprobeJson(mp3Path);
      const realDur = Number(probe.format.duration);
      const { res, data } = await jfetch(`${base}/api/upload-audio`, {
        body: { dataUrl: `data:audio/mpeg;base64,${mp3.toString('base64')}`, name: 'speechma.mp3' },
      });
      assert.equal(res.status, 200, JSON.stringify(data));
      assert.equal(data.mime, 'audio/mpeg');
      assert.ok(Math.abs(data.durationSec - realDur) < 0.3, `api=${data.durationSec} ffprobe=${realDur}`);
      const r2 = await fetch(`${base}${data.audioUrl}`);
      assert.equal(r2.status, 200);
      assert.match(r2.headers.get('content-type') || '', /audio\/mpeg/);
      uploadedMp3 = data;
    });
    await test('오디오가 아닌 데이터 415 · 빈 데이터 400 · 잘못된 dataUrl 400', async () => {
      const bad = await jfetch(`${base}/api/upload-audio`, { body: { base64: Buffer.from('not an audio file').toString('base64') } });
      assert.equal(bad.res.status, 415);
      assert.match(bad.data.error, /MP3|WAV/);
      const empty = await jfetch(`${base}/api/upload-audio`, { body: {} });
      assert.equal(empty.res.status, 400);
      const badUrl = await jfetch(`${base}/api/upload-audio`, { body: { dataUrl: 'not-a-data-url' } });
      assert.equal(badUrl.res.status, 400);
    });

    section('4. 9:16 MP4 렌더링 (720×1280 · 성우 · 자막 · 모션 · BGM)');
    let renderJobId = null;
    let renderResult = null;
    await test('장면별 TTS 음성 준비 (대본 5개 씬)', async () => {
      assert.ok(localScript, 'localScript 필요');
      for (const sc of localScript.scenes) {
        // eslint-disable-next-line no-await-in-loop
        const { res, data } = await jfetch(`${base}/api/tts`, { body: { text: sc.narration, voice: 'ko-KR-SunHiNeural' } });
        assert.equal(res.status, 200, JSON.stringify(data));
        sc.audioId = data.audioId;
        sc.audioUrl = data.audioUrl;
        sc.audioDuration = data.durationSec;
        sc.durationSec = Math.round(Math.max(sc.durationSec, data.durationSec + 0.45) * 10) / 10;
      }
    });
    await test('POST /api/render-video → 작업 생성 → 완료까지 폴링', async () => {
      assert.ok(localScript, 'localScript 필요');
      const payload = {
        scenes: localScript.scenes.map((sc) => ({
          title: sc.title,
          narration: sc.narration,
          subtitle: sc.subtitle,
          imageUrl: sc.imageUrl,
          motion: sc.motion,
          durationSec: sc.durationSec,
          audioId: sc.audioId,
        })),
        voice: 'ko-KR-SunHiNeural',
        bgm: 'calm',
        bgmVolume: 0.1,
      };
      const { res, data } = await jfetch(`${base}/api/render-video`, { body: payload });
      assert.equal(res.status, 202, JSON.stringify(data));
      assert.equal(data.status, 'queued');
      renderJobId = data.jobId;
      let last = data;
      const deadline = Date.now() + 220000;
      while (Date.now() < deadline) {
        // eslint-disable-next-line no-await-in-loop
        await sleep(2000);
        // eslint-disable-next-line no-await-in-loop
        const p = await jfetch(`${base}/api/render-video/${renderJobId}`);
        assert.equal(p.res.status, 200);
        last = p.data;
        if (last.status === 'done' || last.status === 'error') break;
      }
      assert.equal(last.status, 'done', `job failed: ${last.error || last.step}`);
      assert.ok(last.downloadUrl.includes('/api/render-video/'));
      assert.equal(last.width, 720);
      assert.equal(last.height, 1280);
      assert.ok(last.sizeBytes > 500 * 1024, `size ${last.sizeBytes}`);
      renderResult = last;
      console.log(`     → job ${renderJobId}: ${last.durationSec}s, ${(last.sizeBytes / 1024 / 1024).toFixed(2)}MB, warnings=${JSON.stringify(last.warnings)}`);
    });
    await test('MP4 다운로드 + ffprobe 검증 (h264 720×1280 + aac, 길이 일치)', async () => {
      assert.ok(renderResult, '렌더 결과 필요');
      const r = await fetch(`${base}${renderResult.downloadUrl}`);
      assert.equal(r.status, 200);
      assert.match(r.headers.get('content-type') || '', /video\/mp4/);
      assert.match(r.headers.get('content-disposition') || '', /attachment/);
      const buf = Buffer.from(await r.arrayBuffer());
      const mp4 = path.join(OUT_DIR, 'test-shorts.mp4');
      fs.writeFileSync(mp4, buf);
      const probe = ffprobeJson(mp4);
      const v = probe.streams.find((s) => s.codec_type === 'video');
      const a = probe.streams.find((s) => s.codec_type === 'audio');
      assert.ok(v, 'video stream');
      assert.ok(a, 'audio stream');
      assert.equal(v.codec_name, 'h264');
      assert.equal(Number(v.width), 720);
      assert.equal(Number(v.height), 1280);
      assert.equal(a.codec_name, 'aac');
      const dur = Number(probe.format.duration);
      assert.ok(Math.abs(dur - renderResult.durationSec) < 0.6, `duration api=${renderResult.durationSec} probe=${dur}`);
      const expectedTotal = localScript.scenes.reduce((s, sc) => s + sc.durationSec, 0);
      assert.ok(Math.abs(dur - expectedTotal) < 1.2, `expected ${expectedTotal} got ${dur}`);
      assert.ok(dur >= 15 && dur <= 70, `duration ${dur}`);
      console.log(`     → ffprobe: ${v.codec_name} ${v.width}x${v.height} @${v.r_frame_rate}, audio ${a.codec_name}, ${dur.toFixed(2)}s, ${(buf.length / 1024 / 1024).toFixed(2)}MB`);
      // 검수용 대표 프레임 추출
      execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-ss', '1', '-i', mp4, '-frames:v', '1', path.join(OUT_DIR, 'test-shorts-frame1.jpg')]);
    });
    await test('렌더 API 오류 처리: 빈 요청 400, 없는 작업 404', async () => {
      const bad = await jfetch(`${base}/api/render-video`, { body: { scenes: [] } });
      assert.equal(bad.res.status, 400);
      const nf = await jfetch(`${base}/api/render-video/does-not-exist`);
      assert.equal(nf.res.status, 404);
      const nd = await fetch(`${base}/api/render-video/does-not-exist/download`);
      assert.equal(nd.status, 404);
    });

    section('4-2. v1.3.0 슈퍼쇼츠 연출: 템플릿·강조·보조자막·자동 비율(blur-fit)·세이프존·clean-card');
    await test('resolveAspectMode(auto): 가로·정사각·3:4 → blur-fit, 9:16 근사만 cover-zoom', async () => {
      assert.equal(resolveAspectMode('auto', 1280, 720), 'blur-fit');
      assert.equal(resolveAspectMode('auto', 800, 800), 'blur-fit');
      assert.equal(resolveAspectMode('auto', 720, 960), 'blur-fit', '3:4 세로도 잘리지 않게 blur-fit');
      assert.equal(resolveAspectMode('auto', 720, 1280), 'cover-zoom');
      assert.equal(resolveAspectMode('auto', 1080, 1920), 'cover-zoom');
      assert.equal(resolveAspectMode('cover-zoom', 1280, 720), 'cover-zoom');
      assert.equal(resolveAspectMode('blur-fit', 720, 1280), 'blur-fit');
    });
    await test('buildSceneAss: 4개 템플릿 강조 색상·보조자막·배너·세이프존 좌표 반영 + 보조자막 OFF/특수문자 안전', async () => {
      const hexToBgr = (hex) => {
        const h = hex.replace('#', '');
        const r = h.slice(0, 2);
        const gg = h.slice(2, 4);
        const b = h.slice(4, 6);
        return `&H${b}${gg}${r}&`.toUpperCase();
      };
      const tpls = [
        ['modern-shorts', '#FFD54A'],
        ['news-info', '#34E6C0'],
        ['variety-pop', '#FF4D8D'],
        ['clean-card', '#3DE8C5'],
      ];
      for (const [tid, color] of tpls) {
        const ass = buildSceneAss({
          subtitle: '점검 1순위,\n비상통화장치!',
          auxSubtitle: '💡 핵심 포인트!',
          auxEnabled: true,
          highlightWords: ['1순위', '비상통화장치'],
          durationSec: 4,
          templateId: tid,
          platformId: 'instagram',
          bannerText: '강서구 빌라 비상통화장치 교체',
          sceneIndex: 0,
          sceneCount: 5,
        });
        assert.ok(ass.includes('PlayResX: 720') && ass.includes('PlayResY: 1280'), tid);
        assert.ok(ass.includes(hexToBgr(color)), `${tid} 강조 색상 ${hexToBgr(color)}`);
        assert.ok(ass.includes('핵심 포인트!'), `${tid} 보조자막`);
        const plainAss = ass.replace(/\{[^}]*\}/g, '');
        assert.ok(plainAss.includes('점검 1순위,') && plainAss.includes('비상통화장치!'), `${tid} 자막: ${plainAss.includes('비상통화장치')}`);
        assert.ok(ass.includes('Noto Sans KR'), `${tid} 한글 폰트`);
        const layout = resolveLayout(tid, 'instagram');
        assert.ok(ass.includes(`,${layout.marginL},${layout.marginR},${layout.subtitle.marginV},1`), `${tid} ASS 자막 좌표 = 레이아웃`);
      }
      // 템플릿 고유 요소
      assert.ok(buildSceneAss({ subtitle: '테스트', templateId: 'modern-shorts', platformId: 'youtube', bannerText: '훅 배너' }).includes('DAEHAN SHORTS'));
      assert.ok(buildSceneAss({ subtitle: '테스트', templateId: 'news-info', platformId: 'youtube', bannerText: '속보 제목' }).includes('속보'));
      assert.ok(buildSceneAss({ subtitle: '테스트', templateId: 'variety-pop', platformId: 'youtube' }).includes('오늘의 꿀팁'));
      assert.ok(buildSceneAss({ subtitle: '테스트', templateId: 'clean-card', platformId: 'youtube' }).includes('DAEHAN SHORTS'));
      // 세이프존: 인스타가 유튜브보다 자막이 위(큰 MarginV)
      const ig = resolveLayout('modern-shorts', 'instagram');
      const yt = resolveLayout('modern-shorts', 'youtube');
      assert.ok(ig.subtitle.marginV > yt.subtitle.marginV);
      // 보조자막 OFF
      const off = buildSceneAss({ subtitle: '테스트', auxSubtitle: '💡 핵심 포인트!', auxEnabled: false, durationSec: 3, templateId: 'modern-shorts', platformId: 'youtube' });
      assert.ok(!off.includes('핵심 포인트!'), 'auxEnabled:false 면 보조자막 미렌더링');
      // 특수문자·중괄호 안전 처리 (ASS 태그 주입 차단)
      const tricky = buildSceneAss({ subtitle: '{위험} 자막', auxSubtitle: '⚠️ {이거} 놓치면 <손해>', durationSec: 3, templateId: 'variety-pop', platformId: 'naver' });
      assert.ok(!tricky.includes('{이거}'), '중괄호 이스케이프');
      assert.ok(tricky.includes('(이거)'), '안전한 괄호 치환');
    });
    await test('가로·3:4·세로 사진 혼합 + 템플릿·보조자막·강조·업로드 오디오 MP4 렌더링 (자동 blur-fit)', async () => {
      const land = path.join(OUT_DIR, 'v13-landscape.png');
      const port = path.join(OUT_DIR, 'v13-portrait.png');
      const p34 = path.join(OUT_DIR, 'v13-portrait34.png');
      execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'gradients=s=1280x720:c0=0x3b5bdb:c1=0xf08c00:x0=0:y0=0:x1=1280:y1=720', '-frames:v', '1', land]);
      execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'gradients=s=720x1280:c0=0x2b8a3e:c1=0x74c0fc:x0=0:y0=0:x1=720:y1=1280', '-frames:v', '1', port]);
      execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'gradients=s=720x960:c0=0x8a2be2:c1=0x20c997:x0=0:y0=0:x1=720:y1=960', '-frames:v', '1', p34]);
      const upload = async (file, name) => {
        const b64 = fs.readFileSync(file).toString('base64');
        const { res, data } = await jfetch(`${base}/api/upload-image`, { body: { base64: b64, mime: 'image/png', name } });
        assert.equal(res.status, 200, JSON.stringify(data));
        return data.url;
      };
      const landUrl = await upload(land, 'landscape.png');
      const portUrl = await upload(port, 'portrait.png');
      const p34Url = await upload(p34, 'portrait34.png');
      assert.ok(uploadedWav, '업로드 WAV 오디오 필요');
      const payload = {
        templateId: 'modern-shorts',
        targetPlatform: 'instagram',
        aspectMode: 'auto',
        bannerText: '강서구 빌라 비상통화장치 교체',
        bgm: 'none',
        scenes: [
          { title: '가로 사진', subtitle: '점검 1순위,\n비상통화장치!', highlightWords: ['1순위', '비상통화장치'], auxSubtitle: '💡 핵심 포인트!', auxEnabled: true, imageUrl: landUrl, motion: 'zoom-in', durationSec: 2.4, audioId: uploadedWav.audioId },
          { title: '세로 사진', subtitle: 'KC인증 신품으로\n통화 테스트까지!', highlightWords: ['KC인증 신품', '통화 테스트'], auxSubtitle: '⚠️ 이거 놓치면 손해', auxEnabled: true, imageUrl: portUrl, motion: 'pan', durationSec: 2 },
          { title: '3:4 사진', subtitle: '자세한 정보는 고정댓글이나\n블로그에서 확인해 보세요!', highlightWords: ['고정댓글', '블로그'], auxSubtitle: '📌 꼭 체크하세요', auxEnabled: true, fitMode: 'auto', imageUrl: p34Url, motion: 'zoom-out', durationSec: 2 },
        ],
      };
      const { res, data } = await jfetch(`${base}/api/render-video?wait=1`, { body: payload });
      assert.equal(res.status, 200, JSON.stringify(data));
      assert.equal(data.status, 'done', `job failed: ${data.error || data.step}`);
      assert.equal(data.templateId, 'modern-shorts');
      assert.equal(data.targetPlatform, 'instagram');
      assert.equal(data.aspectMode, 'auto');
      assert.deepEqual(data.aspects.map((a) => a.mode), ['blur-fit', 'cover-zoom', 'blur-fit'], `aspects ${JSON.stringify(data.aspects)}`);
      const r = await fetch(`${base}${data.downloadUrl}`);
      assert.equal(r.status, 200);
      const buf = Buffer.from(await r.arrayBuffer());
      const mp4 = path.join(OUT_DIR, 'v13-blurfit.mp4');
      fs.writeFileSync(mp4, buf);
      const probe = ffprobeJson(mp4);
      const v = probe.streams.find((st) => st.codec_type === 'video');
      const a = probe.streams.find((st) => st.codec_type === 'audio');
      assert.equal(v.codec_name, 'h264');
      assert.equal(Number(v.width), 720);
      assert.equal(Number(v.height), 1280);
      assert.equal(a.codec_name, 'aac');
      assert.ok(Math.abs(Number(probe.format.duration) - data.durationSec) < 0.8, `dur api=${data.durationSec} probe=${probe.format.duration}`);
      console.log(`     → v13 job: ${data.durationSec}s, ${(buf.length / 1024 / 1024).toFixed(2)}MB, aspects=${JSON.stringify(data.aspects.map((x) => x.mode))}`);
      const frame = path.join(OUT_DIR, 'v13-blurfit-frame1.jpg');
      execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-ss', '1', '-i', mp4, '-frames:v', '1', frame]);
      assert.ok(fs.statSync(frame).size > 5000);
    });
    await test('clean-card 템플릿(여백·둥근 카드) + 세로 사진 MP4 렌더링', async () => {
      const portUrl = (await jfetch(`${base}/api/upload-image`, { body: { base64: fs.readFileSync(path.join(OUT_DIR, 'v13-portrait.png')).toString('base64'), mime: 'image/png' } })).data.url;
      const payload = {
        templateId: 'clean-card',
        targetPlatform: 'naver',
        aspectMode: 'auto',
        bannerText: '깔끔한 카드형 쇼츠',
        bgm: 'none',
        scenes: [
          { title: '카드 1', subtitle: '깔끔한 카드형\n미니멀 자막!', highlightWords: ['카드형'], auxSubtitle: '💡 핵심 포인트!', auxEnabled: true, imageUrl: portUrl, motion: 'zoom-in', durationSec: 2 },
          { title: '카드 2', subtitle: '자세한 정보는 고정댓글이나\n블로그에서 확인해 보세요!', highlightWords: ['고정댓글', '블로그'], auxSubtitle: '📌 꼭 체크하세요', auxEnabled: true, imageUrl: portUrl, motion: 'zoom-out', durationSec: 2 },
        ],
      };
      const { res, data } = await jfetch(`${base}/api/render-video?wait=1`, { body: payload });
      assert.equal(res.status, 200, JSON.stringify(data));
      assert.equal(data.status, 'done', `job failed: ${data.error || data.step}`);
      assert.equal(data.templateId, 'clean-card');
      const r = await fetch(`${base}${data.downloadUrl}`);
      const buf = Buffer.from(await r.arrayBuffer());
      const mp4 = path.join(OUT_DIR, 'v13-clean-card.mp4');
      fs.writeFileSync(mp4, buf);
      const probe = ffprobeJson(mp4);
      const v = probe.streams.find((st) => st.codec_type === 'video');
      assert.equal(Number(v.width), 720);
      assert.equal(Number(v.height), 1280);
      execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-ss', '1', '-i', mp4, '-frames:v', '1', path.join(OUT_DIR, 'v13-clean-card-frame.jpg')]);
      console.log(`     → clean-card job: ${data.durationSec}s, ${(buf.length / 1024 / 1024).toFixed(2)}MB`);
    });

    section('5. 유튜브·인스타·네이버 연동');
    await test('YouTube OAuth 미설정 상태에서 상태·안내 오류 정상', async () => {
      const s = await jfetch(`${base}/api/youtube/status`);
      assert.equal(s.res.status, 200);
      assert.equal(s.data.configured, false);
      const up = await jfetch(`${base}/api/youtube/upload`, { body: { jobId: renderJobId, title: 'test' } });
      assert.equal(up.res.status, 400);
      assert.match(up.data.error, /OAuth|YouTube/);
      const au = await jfetch(`${base}/api/youtube/auth-url`);
      assert.equal(au.res.status, 400);
    });
    await test('내장 BGM 미리듣기 스트림 200 audio/mpeg', async () => {
      const r = await fetch(`${base}/api/bgm/calm`);
      assert.equal(r.status, 200);
      assert.match(r.headers.get('content-type') || '', /audio\/mpeg/);
    });
  } finally {
    server.child.kill('SIGTERM');
    mock.server.close();
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n──────────────────────────────────────────────`);
  console.log(`총 ${results.length}개 테스트 · 통과 ${results.length - failed.length} · 실패 ${failed.length}`);
  if (failed.length) {
    for (const f of failed) console.error(`\n✗ [${f.section}] ${f.name}\n${f.error}`);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
