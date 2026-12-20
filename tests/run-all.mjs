#!/usr/bin/env node
// 대한쇼츠 스튜디오 백엔드 통합 테스트
// 실행: npm test  (또는 node tests/run-all.mjs)
import { spawn, execFileSync } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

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
  const payload = {
    scenes: [
      { title: '훅', narration: '빌라 엘리베이터가 검사에서 지적받았다면 주목하세요.', subtitle: '검사 지적 받은\n빌라 엘리베이터', imageIndex: 0, motion: 'zoom-in', durationSec: 4 },
      { title: '상황', narration: '노후 비상통화장치는 비상벨을 눌러도 연결되지 않는 경우가 많습니다.', subtitle: '눌러도 연결 안 되는\n비상통화장치', imageIndex: 1, motion: 'zoom-out', durationSec: 5 },
      { title: '해결', narration: 'KC 인증 국산 신품으로 교체하고 배선을 깔끔하게 정리했습니다.', subtitle: 'KC 인증 신품 교체\n배선 정리까지', imageIndex: 2, motion: 'pan', durationSec: 5 },
      { title: '결과', narration: '실제 통화와 비상벨 연동 테스트까지 마쳐 안전하게 작동합니다.', subtitle: '통화·비상벨 테스트\n완료', imageIndex: 3, motion: 'zoom-in', durationSec: 4 },
      { title: 'CTA', narration: '자세한 현장 사진과 상담은 대한승강기 블로그에서 확인하세요.', subtitle: '자세한 내용은\n블로그에서 확인', imageIndex: 4, motion: 'zoom-out', durationSec: 4 },
    ],
    metadata: {
      youtube: {
        title: '강서구 빌라 엘리베이터 비상통화장치 교체 후기 #Shorts',
        description: '검사 지적을 해결한 비상통화장치 교체 현장입니다.\n\n대한승강기 상담 환영합니다.',
        tags: ['대한승강기', '엘리베이터', '비상통화장치', '승강기수리'],
        hashtags: ['#대한승강기', '#엘리베이터', '#쇼츠'],
      },
      instagram: { caption: '빌라 엘리베이터 비상통화장치 교체 현장!', hashtags: ['#대한승강기', '#엘리베이터', '#릴스'] },
      naver: { title: '비상통화장치 교체 현장', description: '검사 지적 해결 사례입니다.', hashtags: ['#대한승강기', '#엘리베이터', '#승강기', '#비상통화장치', '#강서구', '#여섯번째'] },
    },
  };

  const server = http.createServer((req, res) => {
    const m = String(req.url || '').match(/\/models\/([^/:]+):generateContent/);
    const model = m ? decodeURIComponent(m[1]) : '';
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      if (model === 'gemini-2.5-flash') {
        res.writeHead(429, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 429, message: 'Quota exceeded for test' } }));
        return;
      }
      if (model === 'gemini-2.5-flash-lite') {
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
  return { server, base: `http://127.0.0.1:${port}` };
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
    await test('GET /api/config → 성우 3명·BGM 4종·렌더 규격', async () => {
      const { res, data } = await jfetch(`${base}/api/config`);
      assert.equal(res.status, 200);
      assert.ok(data.voices.length >= 3);
      assert.ok(data.voices.some((v) => v.id === 'ko-KR-SunHiNeural'));
      assert.ok(data.voices.some((v) => v.id === 'ko-KR-InJoonNeural'));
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
