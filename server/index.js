import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HttpError, errorBody } from './lib/errors.js';
import { scrapeNaverBlog, fetchImageBuffer, parseBlogUrl, proxyUrlFor, isAllowedImageUrl } from './lib/scraper.js';
import { generateScript, TARGET_DURATIONS, TARGET_DURATION_DEFAULT, TARGET_DURATION_MIN, TARGET_DURATION_MAX, DEFAULT_GEMINI_MODELS } from './lib/gemini.js';
import { synthesizeSpeech, synthesizePreview, publicVoices, defaultVoiceId, PREVIEW_TEXT, resolveAudio, GEMINI_TTS_MODELS, audioDurationFromBuffer } from './lib/tts.js';
import { TEMPLATES, PLATFORMS, ASPECT_MODES, OUTRO_PHRASE, buildAllLayouts, publicTemplates, publicPlatforms } from './lib/style.js';
import { createRenderJob, getRenderJob, publicJob, getVideoEntry, BGM_TRACKS, BGM_DIR, ffmpegInfo } from './lib/renderer.js';
import { saveBuffer, getEntry, storeStats, DATA_DIR } from './lib/store.js';
import { youtubeStatus, buildAuthUrl, handleOAuthCallback, uploadToYouTube, disconnectYouTube, youtubeConfigured } from './lib/youtube.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CLIENT_DIST = path.join(ROOT, 'client', 'dist');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const APP_VERSION = pkg.version;

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(express.json({ limit: '35mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
  next();
});

const startedAt = Date.now();

app.get('/healthz', (req, res) => {
  res.status(200).json({
    ok: true,
    status: 'ok',
    service: 'daehan-shorts',
    version: APP_VERSION,
    uptimeSec: Math.round((Date.now() - startedAt) / 1000),
    time: new Date().toISOString(),
    storage: storeStats(),
    ffmpeg: Boolean(ffmpegInfo().ffmpeg),
  });
});

app.get('/api/config', (req, res) => {
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY);
  res.json({
    ok: true,
    version: APP_VERSION,
    geminiConfigured,
    youtube: youtubeStatus(),
    voices: publicVoices(),
    defaultVoice: defaultVoiceId(geminiConfigured),
    previewText: PREVIEW_TEXT,
    geminiTtsModels: GEMINI_TTS_MODELS,
    targetDurations: TARGET_DURATIONS,
    targetDurationDefault: TARGET_DURATION_DEFAULT,
    targetDurationRange: [TARGET_DURATION_MIN, TARGET_DURATION_MAX],
    geminiModels: DEFAULT_GEMINI_MODELS,
    bgm: BGM_TRACKS.map(({ id, name }) => ({ id, name })),
    render: { width: 720, height: 1280, fps: 30 },
    templates: publicTemplates(),
    platforms: publicPlatforms(),
    aspectModes: ASPECT_MODES,
    outroPhrase: OUTRO_PHRASE,
    layouts: buildAllLayouts(),
  });
});

app.get('/api/voices', (req, res) => {
  const voices = publicVoices();
  res.json({ ok: true, voices, defaultVoice: defaultVoiceId(Boolean(process.env.GEMINI_API_KEY)) });
});

// 한국어 성우 목록 (✨ Gemini AI 성우 8명 + ⚡ 기본 무료 성우 3명 · provider 로 구분)
app.get('/api/tts/voices', (req, res) => {
  const voices = publicVoices();
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY);
  res.json({
    ok: true,
    voices,
    defaultVoice: defaultVoiceId(geminiConfigured),
    previewText: PREVIEW_TEXT,
    geminiConfigured,
    geminiTtsModels: GEMINI_TTS_MODELS,
    count: voices.length,
  });
});

// ── 1. 네이버 블로그 스크래핑 ─────────────────────────────────────────────
app.post('/api/scrape-blog', async (req, res, next) => {
  try {
    const { url } = req.body || {};
    parseBlogUrl(url); // 형식 오류를 먼저 명확히 알려준다
    const result = await scrapeNaverBlog(url);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// 이미지 프록시 (네이버 이미지 Referer/CORS 차단 우회)
app.get('/api/proxy-image', async (req, res, next) => {
  try {
    const url = String(req.query.url || '');
    if (!isAllowedImageUrl(url)) throw new HttpError(400, '허용되지 않은 이미지 주소입니다.');
    const { buffer, contentType } = await fetchImageBuffer(url);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.end(buffer);
  } catch (err) {
    next(err);
  }
});

// 로컬 사진 업로드 (base64 data URL)
function sniffImageMime(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 8 && buf.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  if (buf.length >= 6 && /^GIF8[79]a/.test(buf.subarray(0, 6).toString('ascii'))) return 'image/gif';
  if (buf.length >= 2 && buf[0] === 0x42 && buf[1] === 0x4d) return 'image/bmp';
  return null;
}

app.post('/api/upload-image', (req, res, next) => {
  try {
    const { dataUrl, base64, mime, name } = req.body || {};
    let buf;
    let declaredMime = mime || null;
    if (typeof dataUrl === 'string') {
      const m = dataUrl.match(/^data:([^;,]+)?(;base64)?,(.+)$/s);
      if (!m) throw new HttpError(400, '사진 데이터 형식이 올바르지 않습니다.');
      declaredMime = m[1] || declaredMime;
      buf = Buffer.from(m[3], 'base64');
    } else if (typeof base64 === 'string') {
      buf = Buffer.from(base64, 'base64');
    } else {
      throw new HttpError(400, '업로드할 사진 데이터가 없습니다.');
    }
    if (!buf || !buf.length) throw new HttpError(400, '빈 사진 파일입니다.');
    if (buf.length > 20 * 1024 * 1024) throw new HttpError(413, '사진 한 장은 20MB 이하로 올려 주세요.');
    const realMime = sniffImageMime(buf) || (declaredMime && declaredMime.startsWith('image/') ? declaredMime : null);
    if (!realMime) throw new HttpError(415, 'JPG·PNG·WEBP·GIF·BMP 이미지만 업로드할 수 있습니다.');
    const entry = saveBuffer('files', buf, realMime, { meta: { name: name || null, source: 'upload' } });
    res.json({ ok: true, id: entry.id, url: `/api/files/${entry.id}`, mime: realMime, size: entry.size });
  } catch (err) {
    next(err);
  }
});

// 성우/오디오 MP3·WAV 직접 업로드 (Speechma 등에서 뽑은 파일로 씬 음성 교체 · 길이 자동 측정)
function sniffAudioMime(buf) {
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WAVE') return 'audio/wav';
  if (buf.length >= 3 && buf.subarray(0, 3).toString('ascii') === 'ID3') return 'audio/mpeg';
  if (buf.length >= 2 && buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0 && (buf[1] & 0x06) !== 0) return 'audio/mpeg';
  return null;
}

app.post('/api/upload-audio', async (req, res, next) => {
  try {
    const { dataUrl, base64, mime, name } = req.body || {};
    let buf;
    let declaredMime = mime || null;
    if (typeof dataUrl === 'string') {
      const m = dataUrl.match(/^data:([^;,]+)?(;base64)?,(.+)$/s);
      if (!m) throw new HttpError(400, '오디오 데이터 형식이 올바르지 않습니다.');
      declaredMime = m[1] || declaredMime;
      buf = Buffer.from(m[3], 'base64');
    } else if (typeof base64 === 'string') {
      buf = Buffer.from(base64, 'base64');
    } else {
      throw new HttpError(400, '업로드할 오디오 데이터가 없습니다.');
    }
    if (!buf || !buf.length) throw new HttpError(400, '빈 오디오 파일입니다.');
    if (buf.length > 20 * 1024 * 1024) throw new HttpError(413, '오디오 파일은 20MB 이하로 올려 주세요.');
    const realMime = sniffAudioMime(buf);
    if (!realMime) {
      void declaredMime;
      throw new HttpError(415, 'MP3·WAV 오디오만 업로드할 수 있습니다.');
    }
    const durationSec = await audioDurationFromBuffer(buf, realMime);
    if (!durationSec) throw new HttpError(422, '오디오 길이를 읽지 못했습니다. 일반 MP3·WAV 파일인지 확인해 주세요.');
    const entry = saveBuffer('audio', buf, realMime, {
      ext: realMime === 'audio/wav' ? '.wav' : '.mp3',
      meta: { durationSec, name: name || null, source: 'upload' },
    });
    res.json({ ok: true, audioId: entry.id, audioUrl: `/api/audio/${entry.id}`, durationSec, mime: realMime, size: entry.size, name: name || null });
  } catch (err) {
    next(err);
  }
});

app.get('/api/files/:id', (req, res, next) => {
  try {
    const entry = getEntry(req.params.id);
    if (!entry || entry.kind !== 'files') throw new HttpError(404, '사진을 찾을 수 없거나 만료되었습니다.');
    res.setHeader('Content-Type', entry.mime);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.sendFile(path.resolve(entry.filePath));
  } catch (err) {
    next(err);
  }
});

// ── 2. AI 대본·장면·메타데이터 생성 ─────────────────────────────────────────
app.post('/api/generate-script', async (req, res, next) => {
  try {
    const { text, title, images, url, geminiApiKey, model, targetDurationSec, templateId, targetPlatform, aspectMode, includeOutro, outroText } = req.body || {};
    const result = await generateScript({
      text,
      title,
      images,
      url,
      apiKey: geminiApiKey || req.get('x-gemini-key'),
      model,
      targetDurationSec,
      templateId,
      targetPlatform,
      aspectMode,
      includeOutro,
      outroText,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// ── 3. 한국어 AI 성우 TTS ────────────────────────────────────────────────
app.post('/api/tts', async (req, res, next) => {
  try {
    const { text, voice, rate, pitch } = req.body || {};
    const result = await synthesizeSpeech({ text, voice, rate, pitch });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// 성우 미리듣기 — 선택한 목소리로 짧은 샘플 대사를 바로 합성해 재생한다
app.post('/api/tts/preview', async (req, res, next) => {
  try {
    const { voice, rate, pitch } = req.body || {};
    const result = await synthesizePreview({ voice, rate, pitch });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.get('/api/audio/:id', (req, res, next) => {
  try {
    const entry = getEntry(req.params.id);
    if (!entry || entry.kind !== 'audio') throw new HttpError(404, '음성을 찾을 수 없거나 만료되었습니다. 다시 녹음해 주세요.');
    res.setHeader('Content-Type', entry.mime || 'audio/mpeg');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.sendFile(path.resolve(entry.filePath));
  } catch (err) {
    next(err);
  }
});

// ── 4. MP4 렌더링 ────────────────────────────────────────────────────────
app.post('/api/render-video', async (req, res, next) => {
  try {
    const job = createRenderJob(req.body || {});
    if (req.query.wait === '1') {
      const started = Date.now();
      while (['queued', 'rendering'].includes(job.status) && Date.now() - started < 240000) {
        await new Promise((r) => setTimeout(r, 500));
      }
      if (job.status === 'error') throw new HttpError(500, job.error || '영상 렌더링에 실패했습니다.');
      res.json(publicJob(job));
    } else {
      res.status(202).json(publicJob(job));
    }
  } catch (err) {
    next(err);
  }
});

app.get('/api/render-video/:jobId', (req, res, next) => {
  try {
    const job = getRenderJob(req.params.jobId);
    if (!job) throw new HttpError(404, '렌더링 작업을 찾을 수 없습니다.');
    res.json(publicJob(job));
  } catch (err) {
    next(err);
  }
});

app.get('/api/render-video/:jobId/download', (req, res, next) => {
  try {
    const entry = getVideoEntry(req.params.jobId);
    if (!entry) throw new HttpError(404, '완성된 영상을 찾을 수 없거나 만료되었습니다.');
    const inline = req.query.inline === '1';
    const filename = `daehan-shorts-${String(req.params.jobId).slice(-6)}.mp4`;
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${filename}"`);
    res.setHeader('Cache-Control', 'private, max-age=1800');
    res.sendFile(path.resolve(entry.filePath));
  } catch (err) {
    next(err);
  }
});

// 내장 BGM 미리듣기
app.get('/api/bgm/:id', (req, res, next) => {
  try {
    const track = BGM_TRACKS.find((b) => b.id === req.params.id && b.file);
    if (!track) throw new HttpError(404, 'BGM 을 찾을 수 없습니다.');
    const file = path.join(BGM_DIR, track.file);
    if (!fs.existsSync(file)) throw new HttpError(404, 'BGM 파일이 없습니다.');
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(path.resolve(file));
  } catch (err) {
    next(err);
  }
});

// ── 5. 유튜브 OAuth · 업로드 ─────────────────────────────────────────────
app.get('/api/youtube/status', (req, res) => {
  res.json(youtubeStatus());
});

app.get('/api/youtube/auth-url', (req, res, next) => {
  try {
    res.json(buildAuthUrl());
  } catch (err) {
    next(err);
  }
});

app.get('/api/youtube/callback', async (req, res) => {
  try {
    await handleOAuthCallback({ code: req.query.code, state: req.query.state, error: req.query.error });
    res.redirect('/?youtube=connected');
  } catch (err) {
    const msg = encodeURIComponent(err?.message || 'YouTube 연결 실패');
    res.redirect(`/?youtube=error&message=${msg}`);
  }
});

app.post('/api/youtube/upload', async (req, res, next) => {
  try {
    const result = await uploadToYouTube(req.body || {});
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.post('/api/youtube/disconnect', (req, res) => {
  res.json(disconnectYouTube());
});

// ── 정적 프론트엔드 ──────────────────────────────────────────────────────
if (fs.existsSync(CLIENT_DIST)) {
  app.use(express.static(CLIENT_DIST, { index: false, maxAge: '1h' }));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path === '/healthz') return next();
    res.sendFile(path.join(CLIENT_DIST, 'index.html'));
  });
} else {
  app.get('/', (req, res) => {
    res.status(200).send('daehan-shorts API 서버 실행 중입니다. 프론트엔드는 `npm run build` 후 표시됩니다.');
  });
}

// 404 / 오류 처리
app.use((req, res, next) => {
  if (req.path.startsWith('/api/')) return next(new HttpError(404, '요청한 API 경로를 찾을 수 없습니다.'));
  return next(new HttpError(404, '페이지를 찾을 수 없습니다.'));
});

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err?.type === 'entity.too.large') {
    return res.status(413).json(errorBody(new HttpError(413, '요청 데이터가 너무 큽니다. 사진은 20MB 이하로 올려 주세요.')));
  }
  const status = Number(err?.status) >= 400 && Number(err?.status) < 600 ? Number(err.status) : 500;
  if (status >= 500) console.error('[daehan-shorts]', err);
  res.status(status).json(errorBody(err));
});

const PORT = Number(process.env.PORT || 3000);
const isMainModule = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMainModule) {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[daehan-shorts] listening on http://0.0.0.0:${PORT} (v${APP_VERSION})`);
  });
}

export default app;
export { app };
