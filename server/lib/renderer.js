// 9:16 세로 쇼츠 MP4 렌더러 — ffmpeg 로 장면별 줌/팬 모션 + 한글 자막(ASS) + 성우 음성 + BGM 합성
// Render 무료 서버(512MB RAM)를 위해 장면을 하나씩 순서대로 인코딩하고
// -preset ultrafast -threads 2 저메모리 옵션을 쓴다.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ffmpegStatic from 'ffmpeg-static';
import { parseFile } from 'music-metadata';
import { DIRS, getEntry, newId, saveFromPath } from './store.js';
import { fetchImageBuffer, isAllowedImageUrl } from './scraper.js';
import { synthesizeSpeech, resolveAudio, audioDurationFromFile } from './tts.js';
import { HttpError } from './errors.js';
import {
  buildSceneAss,
  resolveLayout,
  resolveAspectMode,
  normalizeTemplateId,
  normalizePlatform,
  normalizeAspectMode,
  normalizeHighlightWords,
} from './style.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..', '..');
export const FONTS_DIR = path.join(ROOT_DIR, 'assets', 'fonts');
export const BGM_DIR = path.join(ROOT_DIR, 'assets', 'bgm');

export const WIDTH = 720;
export const HEIGHT = 1280;
export const FPS = 30;

export const BGM_TRACKS = [
  { id: 'none', name: '배경음악 없음', file: null },
  { id: 'calm', name: '잔잔한 감성 (잔디·피아노)', file: 'bgm-calm.mp3' },
  { id: 'bright', name: '밝고 경쾌한 (업비트)', file: 'bgm-bright.mp3' },
  { id: 'cinematic', name: '신뢰감 있는 시네마틱', file: 'bgm-cinematic.mp3' },
];

const FFMPEG = process.env.FFMPEG_PATH || ffmpegStatic || 'ffmpeg';

/** 실행 중/완료된 렌더링 작업 */
const jobs = new Map();
let queueTail = Promise.resolve();

function setProgress(job, progress, step) {
  job.progress = Math.max(0, Math.min(100, Math.round(progress)));
  job.step = step;
  job.updatedAt = Date.now();
}

function runFfmpeg(args, { timeoutMs = 240000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error', ...args], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env },
    });
    let stderr = '';
    let stdoutBytes = 0;
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        /* ignore */
      }
      reject(new Error('ffmpeg 시간 초과'));
    }, timeoutMs);
    child.stdout.on('data', (d) => {
      stdoutBytes += d.length;
    });
    child.stderr.on('data', (d) => {
      stderr += d.toString();
      if (stderr.length > 6000) stderr = stderr.slice(-4000);
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(new Error(`ffmpeg 실행 실패: ${err.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({ stderr, stdoutBytes });
      else reject(new Error(`ffmpeg 실패(코드 ${code}): ${stderr.trim().split('\n').slice(-3).join(' | ') || '알 수 없는 오류'}`));
    });
  });
}

function escapeFilterPath(p) {
  return String(p).replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'").replace(/,/g, '\\,');
}

// (v1.2 이하 호환) 템플릿·보조자막 없이 자막만 넣는 간단 ASS 빌더
export function buildAss(subtitle, durationSec) {
  return buildSceneAss({ subtitle, durationSec, templateId: 'modern-shorts', platformId: 'youtube' });
}

function writeFontsConf(filePath) {
  const cacheDir = path.join(DIRS.tmp, 'fc-cache');
  fs.mkdirSync(cacheDir, { recursive: true });
  const xml = `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig>
  <dir>${FONTS_DIR.replace(/&/g, '&amp;')}</dir>
  <cachedir>${cacheDir.replace(/&/g, '&amp;')}</cachedir>
  <config></config>
</fontconfig>
`;
  fs.writeFileSync(filePath, xml);
}

function contentTypeToExt(ct, fallbackUrl = '') {
  const c = String(ct || '').toLowerCase();
  if (c.includes('png')) return '.png';
  if (c.includes('webp')) return '.webp';
  if (c.includes('gif')) return '.gif';
  if (c.includes('bmp')) return '.bmp';
  if (c.includes('jpeg') || c.includes('jpg')) return '.jpg';
  if (/\.png(\?|$)/i.test(fallbackUrl)) return '.png';
  if (/\.webp(\?|$)/i.test(fallbackUrl)) return '.webp';
  return '.jpg';
}

async function resolveSceneImage(scene, workDir, index) {
  const src = String(scene.imageUrl || '').trim();
  if (!src) throw new Error('이미지 없음');
  const outBase = path.join(workDir, `img_${index}`);

  // 1) 서버에 업로드된 사진 (/api/files/:id)
  if (src.startsWith('/api/files/')) {
    const id = src.slice('/api/files/'.length).split('?')[0];
    const entry = getEntry(id);
    if (!entry) throw new Error('업로드된 사진이 만료되었습니다.');
    const dest = `${outBase}${entry.ext || '.jpg'}`;
    fs.copyFileSync(entry.filePath, dest);
    return dest;
  }

  // 2) 이미지 프록시 경로 (/api/proxy-image?url=...)
  let realUrl = src;
  if (src.startsWith('/api/proxy-image')) {
    try {
      const u = new URL(src, 'http://local');
      realUrl = u.searchParams.get('url') || '';
    } catch {
      throw new Error('이미지 주소가 올바르지 않습니다.');
    }
  }

  // 3) data URL
  if (realUrl.startsWith('data:image/')) {
    const m = realUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!m) throw new Error('사진 데이터를 읽지 못했습니다.');
    const buf = Buffer.from(m[2], 'base64');
    const dest = `${outBase}${contentTypeToExt(m[1])}`;
    fs.writeFileSync(dest, buf);
    return dest;
  }

  // 4) 외부 http(s) 이미지 — 네이버 이미지가 아니면 일반 URL 도 허용하되 사설 IP 는 막는다
  if (/^https?:\/\//i.test(realUrl)) {
    const { buffer, contentType } = await fetchImageBuffer(realUrl, { allowAny: !isAllowedImageUrl(realUrl) });
    const dest = `${outBase}${contentTypeToExt(contentType, realUrl)}`;
    fs.writeFileSync(dest, buffer);
    return dest;
  }
  throw new Error('지원하지 않는 이미지 주소 형식입니다.');
}

/** 이미지 파일의 가로×세로를 ffmpeg 출력에서 읽어온다 (ffprobe 없는 Render 환경에서도 동작) */
function probeImageSize(filePath) {
  return new Promise((resolve) => {
    let err = '';
    let child;
    try {
      child = spawn(FFMPEG, ['-hide_banner', '-i', filePath], { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env } });
    } catch {
      resolve(null);
      return;
    }
    child.stderr.on('data', (d) => {
      err += d.toString();
      if (err.length > 12000) err = err.slice(-8000);
    });
    child.on('error', () => resolve(null));
    child.on('close', () => {
      const m = err.match(/(\d{2,5})x(\d{2,5})/);
      if (!m) return resolve(null);
      const width = Number(m[1]);
      const height = Number(m[2]);
      if (!width || !height) return resolve(null);
      return resolve({ width, height });
    });
  });
}

function zoompanFor(motion, frames, idx, outW, outH) {
  const zStep = Math.max(0.0004, 0.14 / Math.max(1, frames)).toFixed(6);
  const s = `s=${outW}x${outH}:fps=${FPS}`;
  if (motion === 'zoom-out') {
    return `zoompan=z='if(lte(on,1),1.14,max(zoom-${zStep},1.0))':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:${s}`;
  }
  if (motion === 'pan') {
    const expr = idx % 2 === 0 ? `(iw-iw/zoom)*on/${Math.max(1, frames - 1)}` : `(iw-iw/zoom)*(1-on/${Math.max(1, frames - 1)})`;
    return `zoompan=z='1.12':x='${expr}':y='ih/2-(ih/zoom/2)':d=${frames}:${s}`;
  }
  return `zoompan=z='min(zoom+${zStep},1.14)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:${s}`;
}

async function renderSceneSegment(sc, workDir, { fontsDir, idx, total, templateId, platformId, bannerText, sceneCount }) {
  const assPath = path.join(workDir, `sub_${idx}.ass`);
  fs.writeFileSync(
    assPath,
    buildSceneAss({
      subtitle: sc.subtitle,
      auxSubtitle: sc.auxSubtitle,
      auxEnabled: sc.auxEnabled,
      highlightWords: sc.highlightWords,
      durationSec: sc.dur,
      templateId,
      platformId,
      bannerText,
      sceneIndex: idx,
      sceneCount: sceneCount || total || 1,
      sceneTitle: sc.title || '',
    }),
  );
  const frames = sc.frames;
  const assFilter = `ass=filename=${escapeFilterPath(assPath)}:fontsdir=${escapeFilterPath(fontsDir)}`;
  const encArgs = [
    '-frames:v', String(frames),
    '-r', String(FPS),
    '-c:v', 'libx264',
    '-preset', 'ultrafast',
    '-threads', '2',
    '-crf', '24',
    '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart',
    '-an',
  ];
  const segPath = path.join(workDir, `seg_${idx}.mp4`);
  const layout = resolveLayout(templateId, platformId);
  const motion = sc.motion;
  const aspect = sc.aspect || 'cover-zoom';

  // ── 깔끔 카드형: 어두운 여백 위에 둥근 카드로 사진을 배치 ──
  if (templateId === 'clean-card' && sc.imgPath) {
    const c = layout.card;
    const cw = c.w;
    const ch = c.h;
    const zCard = zoompanFor(motion, frames, idx, cw, ch);
    let cardChain;
    if (aspect === 'blur-fit') {
      cardChain = `[0:v]split=2[a][b];[a]scale=${cw * 2}:${ch * 2}:force_original_aspect_ratio=increase,crop=${cw * 2}:${ch * 2},boxblur=22:2,eq=brightness=-0.24:saturation=0.85[b1];[b]scale=${cw * 2}:${ch * 2}:force_original_aspect_ratio=decrease:flags=lanczos,format=rgba[b2];[b1][b2]overlay=(W-w)/2:(H-h)/2,${zCard},format=yuv420p[card]`;
    } else {
      cardChain = `[0:v]scale=${cw * 2}:${ch * 2}:force_original_aspect_ratio=increase,crop=${cw * 2}:${ch * 2},${zCard},format=yuv420p[card]`;
    }
    const bgDur = Math.min(15, sc.dur + 0.5).toFixed(2);
    const fc = `${cardChain};[1:v]trim=duration=${bgDur},setpts=PTS-STARTPTS[bg];[bg][card]overlay=${c.x}:${c.y}:shortest=1,${assFilter},format=yuv420p[v]`;
    await runFfmpeg([
      '-i', sc.imgPath,
      '-f', 'lavfi', '-i', `color=c=${layoutCleanBg(templateId)}:s=${WIDTH}x${HEIGHT}:r=${FPS}`,
      '-filter_complex', fc,
      '-map', '[v]',
      ...encArgs,
      segPath,
    ]);
    return segPath;
  }

  // ── 블러 배경 피팅 (가로·정사각 사진): 어둡게 블러 처리한 9:16 배경 + 비율 유지 원본 + 부드러운 줌 ──
  if (aspect === 'blur-fit') {
    const zStep = Math.max(0.0002, 0.06 / Math.max(1, frames)).toFixed(6);
    const zSub = `zoompan=z='min(zoom+${zStep},1.06)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${WIDTH}x${HEIGHT}:fps=${FPS}`;
    const bgSrc = sc.imgPath ? `[0:v]split=2[a][b]` : `color=c=0x141a2e:s=${WIDTH * 2}x${HEIGHT * 2},split=2[a][b]`;
    const inputArgs = sc.imgPath ? ['-i', sc.imgPath] : ['-f', 'lavfi', '-i', 'color=c=0x141a2e:s=1440x2560'];
    const fc = `${bgSrc};[a]scale=${WIDTH * 2}:${HEIGHT * 2}:force_original_aspect_ratio=increase,crop=${WIDTH * 2}:${HEIGHT * 2},boxblur=24:2,eq=brightness=-0.24:saturation=0.85[bg];[b]scale=${WIDTH * 2}:${HEIGHT * 2}:force_original_aspect_ratio=decrease:flags=lanczos,format=rgba[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,${zSub},${assFilter},format=yuv420p[v]`;
    void inputArgs;
    const inputs = sc.imgPath ? ['-i', sc.imgPath] : ['-f', 'lavfi', '-i', 'color=c=0x141a2e:s=1440x2560'];
    await runFfmpeg([...inputs, '-filter_complex', fc, '-map', '[v]', ...encArgs, segPath]);
    return segPath;
  }

  // ── 세로 사진 꽉 채우기 (기존 Ken Burns 줌/팬) ──
  const zoompan = zoompanFor(motion, frames, idx, WIDTH, HEIGHT);
  const scale = `scale=${WIDTH * 2}:${HEIGHT * 2}:force_original_aspect_ratio=increase,crop=${WIDTH * 2}:${HEIGHT * 2}`;
  const vf = `${scale},${zoompan},${assFilter},format=yuv420p`;
  const inputArgs = sc.imgPath ? ['-i', sc.imgPath] : ['-f', 'lavfi', '-i', `color=c=0x141a2e:s=${WIDTH * 2}x${HEIGHT * 2}`];
  await runFfmpeg([...inputArgs, '-vf', vf, ...encArgs, segPath]);
  void total;
  return segPath;
}

function layoutCleanBg(templateId) {
  const tpl = templateId === 'clean-card' ? '0x0E1220' : '0x141a2e';
  return tpl;
}

async function buildAudioTrack(prepared, workDir, { bgm, bgmVolume, totalSec, job }) {
  const listLines = [];
  for (let i = 0; i < prepared.length; i += 1) {
    const sc = prepared[i];
    const wavPath = path.join(workDir, `aud_${i}.wav`);
    if (sc.audioPath) {
      await runFfmpeg([
        '-i',
        sc.audioPath,
        '-af',
        `apad=whole_dur=${sc.dur},atrim=0:${sc.dur},aresample=44100`,
        '-ac',
        '2',
        '-ar',
        '44100',
        '-c:a',
        'pcm_s16le',
        wavPath,
      ]);
    } else {
      await runFfmpeg(['-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-t', String(sc.dur), '-c:a', 'pcm_s16le', wavPath]);
    }
    listLines.push(`file '${path.basename(wavPath)}'`);
    if (job) setProgress(job, 70 + (i / prepared.length) * 10, `장면 ${i + 1}/${prepared.length} 음성 정렬 중…`);
  }
  const audioListPath = path.join(workDir, 'audio_list.txt');
  fs.writeFileSync(audioListPath, `${listLines.join('\n')}\n`);
  const narrationPath = path.join(workDir, 'narration.wav');
  await runFfmpeg(['-f', 'concat', '-safe', '0', '-i', audioListPath, '-c:a', 'pcm_s16le', narrationPath]);

  const track = BGM_TRACKS.find((b) => b.id === bgm);
  if (track && track.file) {
    const bgmPath = path.join(BGM_DIR, track.file);
    if (fs.existsSync(bgmPath)) {
      const vol = Math.max(0.02, Math.min(0.6, Number(bgmVolume) || 0.12));
      const fadeStart = Math.max(0, totalSec - 1.4);
      const mixedPath = path.join(workDir, 'mixed.m4a');
      await runFfmpeg([
        '-i',
        narrationPath,
        '-stream_loop',
        '-1',
        '-i',
        bgmPath,
        '-filter_complex',
        `[1:a]volume=${vol}[b];[0:a][b]amix=inputs=2:duration=first:normalize=0,afade=t=out:st=${fadeStart.toFixed(2)}:d=1.4[a]`,
        '-map',
        '[a]',
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        '-ar',
        '44100',
        '-ac',
        '2',
        mixedPath,
      ]);
      return mixedPath;
    }
  }
  return narrationPath;
}

async function runJob(job) {
  job.status = 'rendering';
  job.startedAt = Date.now();
  const workDir = path.join(DIRS.tmp, `job-${job.id}`);
  fs.mkdirSync(workDir, { recursive: true });
  try {
    const { scenes, voice, bgm, bgmVolume, autoTts, templateId, targetPlatform, aspectMode, bannerText } = job.payload;
    const fontsConf = path.join(workDir, 'fonts.conf');
    writeFontsConf(fontsConf);
    process.env.FONTCONFIG_FILE = fontsConf;

    // ── 1) 장면 준비 (이미지 다운로드 + 음성 확보 + 길이 결정)
    const prepared = [];
    for (let i = 0; i < scenes.length; i += 1) {
      const sc = scenes[i] || {};
      setProgress(job, 4 + (i / scenes.length) * 38, `장면 ${i + 1}/${scenes.length} 준비 중…`);
      let imgPath = null;
      try {
        imgPath = await resolveSceneImage(sc, workDir, i);
      } catch (err) {
        job.warnings.push(`장면 ${i + 1} 사진: ${err?.message || err} → 기본 배경으로 대체`);
      }
      let audioPath = null;
      let audioDur = null;
      try {
        if (sc.audioId) {
          const a = resolveAudio(sc.audioId);
          if (a) {
            audioPath = a.filePath;
            audioDur = a.durationSec || (await audioDurationFromFile(a.filePath));
          }
        }
        if (!audioPath && sc.narration && autoTts !== false) {
          setProgress(job, 4 + (i / scenes.length) * 38, `장면 ${i + 1}/${scenes.length} 성우 음성 생성 중…`);
          const t = await synthesizeSpeech({ text: sc.narration, voice: sc.voice || voice });
          const a = resolveAudio(t.audioId);
          if (a) {
            audioPath = a.filePath;
            audioDur = t.durationSec || a.durationSec;
          }
          if (t.warning) job.warnings.push(`장면 ${i + 1}: ${t.warning}`);
        }
      } catch (err) {
        job.warnings.push(`장면 ${i + 1} 음성: ${err?.message || err}`);
      }
      let dur = Number(sc.durationSec);
      if (!Number.isFinite(dur) || dur <= 0) dur = audioDur ? audioDur + 0.4 : 5;
      if (audioDur) dur = Math.max(dur, audioDur + 0.35);
      dur = Math.round(Math.max(1.5, Math.min(15, dur)) * 10) / 10;
      const size = imgPath ? await probeImageSize(imgPath) : null;
      // 씬별 지정(블러 맞춤 / 꽉 채움)이 있으면 우선, 없으면(auto) 프로젝트 설정을 따른다
      const sceneFit = normalizeAspectMode(sc.fitMode || sc.aspectMode || 'auto');
      const requestedFit = sceneFit !== 'auto' ? sceneFit : aspectMode;
      const aspect = resolveAspectMode(requestedFit, size?.width || null, size?.height || null);
      prepared.push({
        index: i,
        title: sc.title || '',
        subtitle: sc.subtitle || sc.narration || '',
        auxSubtitle: typeof sc.auxSubtitle === 'string' ? sc.auxSubtitle : '',
        auxEnabled: sc.auxEnabled !== false,
        highlightWords: normalizeHighlightWords(sc.highlightWords),
        motion: ['zoom-in', 'zoom-out', 'pan'].includes(sc.motion) ? sc.motion : 'zoom-in',
        imgPath,
        imgWidth: size?.width || null,
        imgHeight: size?.height || null,
        aspect,
        audioPath,
        audioDur,
        dur,
        frames: Math.max(2, Math.round(dur * FPS)),
      });
    }
    const totalSec = Math.round(prepared.reduce((a, s) => a + s.dur, 0) * 10) / 10;
    job.scenesPrepared = prepared.length;
    job.totalSec = totalSec;

    // ── 2) 장면별 영상 세그먼트 (순차 인코딩 → 저메모리)
    const segPaths = [];
    for (let i = 0; i < prepared.length; i += 1) {
      setProgress(job, 44 + (i / prepared.length) * 26, `장면 ${i + 1}/${prepared.length} 영상 렌더링 중…`);
      const seg = await renderSceneSegment(prepared[i], workDir, {
        fontsDir: FONTS_DIR,
        idx: i,
        total: prepared.length,
        templateId,
        platformId: targetPlatform,
        bannerText,
        sceneCount: prepared.length,
      });
      segPaths.push(seg);
    }

    // ── 3) 영상 이어붙이기
    setProgress(job, 72, '장면 영상 이어붙이는 중…');
    const videoListPath = path.join(workDir, 'video_list.txt');
    fs.writeFileSync(videoListPath, `${segPaths.map((p) => `file '${path.basename(p)}'`).join('\n')}\n`);
    const silentPath = path.join(workDir, 'silent.mp4');
    await runFfmpeg(['-f', 'concat', '-safe', '0', '-i', videoListPath, '-c', 'copy', silentPath]);

    // ── 4) 성우 음성 + BGM 트랙
    const audioTrack = await buildAudioTrack(prepared, workDir, { bgm, bgmVolume, totalSec, job });

    // ── 5) 최종 합성
    setProgress(job, 88, '영상과 음성 합치는 중…');
    const outPath = path.join(workDir, 'final.mp4');
    const audioArgs = audioTrack.endsWith('.wav') ? ['-c:a', 'aac', '-b:a', '128k'] : ['-c:a', 'copy'];
    await runFfmpeg([
      '-i',
      silentPath,
      '-i',
      audioTrack,
      '-c:v',
      'copy',
      ...audioArgs,
      '-shortest',
      '-movflags',
      '+faststart',
      outPath,
    ]);

    // ── 6) 결과 저장
    setProgress(job, 96, '완성 파일 저장 중…');
    let durationSec = totalSec;
    try {
      const meta = await parseFile(outPath, { duration: true });
      if (Number.isFinite(meta?.format?.duration) && meta.format.duration > 0) {
        durationSec = Math.round(meta.format.duration * 100) / 100;
      }
    } catch {
      /* 계산값 사용 */
    }
    const entry = saveFromPath('videos', outPath, 'video/mp4', {
      id: job.id,
      ext: '.mp4',
      move: true,
      meta: { durationSec, sceneCount: prepared.length },
    });
    job.result = {
      videoId: job.id,
      downloadUrl: `/api/render-video/${job.id}/download`,
      streamUrl: `/api/render-video/${job.id}/download?inline=1`,
      durationSec,
      sizeBytes: entry.size,
      width: WIDTH,
      height: HEIGHT,
      fps: FPS,
      sceneCount: prepared.length,
      templateId,
      targetPlatform,
      aspectMode,
      aspects: prepared.map((p) => ({ index: p.index, mode: p.aspect, width: p.imgWidth, height: p.imgHeight })),
      warnings: job.warnings,
    };
    job.status = 'done';
    job.progress = 100;
    job.step = '완료!';
    job.completedAt = Date.now();
  } catch (err) {
    job.status = 'error';
    job.error = err?.message || String(err);
    job.step = '오류';
    job.completedAt = Date.now();
  } finally {
    try {
      fs.rmSync(workDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}

export function createRenderJob(payload = {}) {
  const scenes = Array.isArray(payload.scenes) ? payload.scenes : [];
  if (scenes.length === 0) throw new HttpError(400, '렌더링할 장면(scenes)이 없습니다.');
  if (scenes.length > 12) throw new HttpError(400, '장면은 최대 12개까지 렌더링할 수 있습니다.');
  let totalHint = 0;
  for (const [i, sc] of scenes.entries()) {
    if (!sc || typeof sc !== 'object') throw new HttpError(400, `${i + 1}번째 장면 데이터가 올바르지 않습니다.`);
    totalHint += Number(sc.durationSec) || 0;
  }
  if (totalHint > 180) throw new HttpError(400, '전체 영상 길이가 너무 깁니다(최대 3분).');

  const job = {
    id: newId('job'),
    status: 'queued',
    progress: 0,
    step: '대기열에 추가됨',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    payload: {
      scenes,
      voice: payload.voice || 'ko-KR-SunHiNeural',
      bgm: payload.bgm || 'none',
      bgmVolume: payload.bgmVolume ?? 0.12,
      autoTts: payload.autoTts !== false,
      templateId: normalizeTemplateId(payload.templateId),
      targetPlatform: normalizePlatform(payload.targetPlatform),
      aspectMode: normalizeAspectMode(payload.aspectMode),
      bannerText: String(payload.bannerText || '').slice(0, 60),
    },
    result: null,
    error: null,
    warnings: [],
  };
  jobs.set(job.id, job);
  queueTail = queueTail.then(() => runJob(job)).catch(() => {});
  return job;
}

export function getRenderJob(id) {
  return jobs.get(String(id)) || null;
}

export function publicJob(job) {
  if (!job) return null;
  return {
    ok: true,
    jobId: job.id,
    status: job.status,
    progress: job.progress,
    step: job.step,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    completedAt: job.completedAt || null,
    error: job.error,
    warnings: job.warnings || [],
    ...(job.result || {}),
  };
}

export function getVideoEntry(jobId) {
  const entry = getEntry(jobId);
  if (entry && entry.kind === 'videos') return entry;
  return null;
}

const cleanupTimer = setInterval(
  () => {
    const now = Date.now();
    for (const [id, job] of jobs) {
      if (job.completedAt && now - job.completedAt > 4 * 60 * 60 * 1000) jobs.delete(id);
    }
  },
  30 * 60 * 1000,
);
if (typeof cleanupTimer.unref === 'function') cleanupTimer.unref();

export function ffmpegInfo() {
  return { ffmpeg: FFMPEG, fontsDir: FONTS_DIR, width: WIDTH, height: HEIGHT, fps: FPS };
}
