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

function assTime(sec) {
  const t = Math.max(0, Number(sec) || 0);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = Math.floor(t % 60);
  const cs = Math.floor((t - Math.floor(t)) * 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function cleanSubtitleLines(subtitle) {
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
  if (lines.length > 2) lines = [lines[0], lines.slice(1).join(' ')];
  return lines;
}

export function buildAss(subtitle, durationSec) {
  const lines = cleanSubtitleLines(subtitle);
  const maxLen = Math.max(...lines.map((l) => [...l].length), 1);
  let fontSize = 62;
  if (maxLen > 10) fontSize = 56;
  if (maxLen > 12) fontSize = 48;
  if (maxLen > 14) fontSize = 42;
  if (maxLen > 16) fontSize = 36;
  const text = lines.join('\\N');
  const end = assTime(durationSec);
  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${WIDTH}
PlayResY: ${HEIGHT}
WrapStyle: 2
ScaledBorderAndShadow: yes
YCbCr Matrix: TV.601

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Noto Sans KR,${fontSize},&H00FFFFFF,&H000000FF,&H00000000,&H99000000,-1,0,0,0,100,100,0,0,1,7,3,2,44,44,340,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:00.00,${end},Default,,0,0,0,,{\\fad(120,120)}${text}
`;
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

async function renderSceneSegment(sc, workDir, { fontsDir, idx, total }) {
  const assPath = path.join(workDir, `sub_${idx}.ass`);
  fs.writeFileSync(assPath, buildAss(sc.subtitle, sc.dur));
  const frames = sc.frames;
  const zStep = Math.max(0.0004, 0.14 / Math.max(1, frames)).toFixed(6);

  let zoompan;
  if (sc.motion === 'zoom-out') {
    zoompan = `zoompan=z='if(lte(on,1),1.14,max(zoom-${zStep},1.0))':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${WIDTH}x${HEIGHT}:fps=${FPS}`;
  } else if (sc.motion === 'pan') {
    const dir = idx % 2 === 0 ? '' : `(1-`;
    const expr = idx % 2 === 0 ? `(iw-iw/zoom)*on/${Math.max(1, frames - 1)}` : `(iw-iw/zoom)*(1-on/${Math.max(1, frames - 1)})`;
    zoompan = `zoompan=z='1.12':x='${expr}':y='ih/2-(ih/zoom/2)':d=${frames}:s=${WIDTH}x${HEIGHT}:fps=${FPS}`;
    void dir;
  } else {
    zoompan = `zoompan=z='min(zoom+${zStep},1.14)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${WIDTH}x${HEIGHT}:fps=${FPS}`;
  }

  const scale = `scale=${WIDTH * 2}:${HEIGHT * 2}:force_original_aspect_ratio=increase,crop=${WIDTH * 2}:${HEIGHT * 2}`;
  const vf = `${scale},${zoompan},ass=filename=${escapeFilterPath(assPath)}:fontsdir=${escapeFilterPath(fontsDir)},format=yuv420p`;
  const inputArgs = sc.imgPath ? ['-i', sc.imgPath] : ['-f', 'lavfi', '-i', `color=c=0x141a2e:s=${WIDTH * 2}x${HEIGHT * 2}`];
  const segPath = path.join(workDir, `seg_${idx}.mp4`);
  await runFfmpeg([
    ...inputArgs,
    '-vf',
    vf,
    '-frames:v',
    String(frames),
    '-r',
    String(FPS),
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-threads',
    '2',
    '-crf',
    '24',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    '-an',
    segPath,
  ]);
  void total;
  return segPath;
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
    const { scenes, voice, bgm, bgmVolume, autoTts } = job.payload;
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
      prepared.push({
        index: i,
        subtitle: sc.subtitle || sc.narration || '',
        motion: ['zoom-in', 'zoom-out', 'pan'].includes(sc.motion) ? sc.motion : 'zoom-in',
        imgPath,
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
      const seg = await renderSceneSegment(prepared[i], workDir, { fontsDir: FONTS_DIR, idx: i, total: prepared.length });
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
