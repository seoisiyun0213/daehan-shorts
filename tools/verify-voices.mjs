#!/usr/bin/env node
// 등록된 ⚡ 기본 무료 한국어 성우(EDGE_VOICES) 전수 검증 스크립트
// 모든 EDGE_VOICES 를 msedge-tts 로 실제 합성해 MP3(>1KB) 파일이 만들어지는지 확인한다.
// (✨ Gemini AI 성우는 서버 GEMINI_API_KEY 가 있어야 하므로 라이브 검증에서 확인한다.)
// 실행: node tools/verify-voices.mjs   (실패가 하나라도 있으면 exit 1)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EDGE_VOICES, PREVIEW_TEXT, synthesizeSpeech, resolveAudio } from '../server/lib/tts.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(__dirname, 'out', 'voices');
fs.mkdirSync(OUT_DIR, { recursive: true });

const results = [];
let failed = 0;
console.log(`등록 기본 무료 성우 ${EDGE_VOICES.length}명 전수 검증 — 샘플: "${PREVIEW_TEXT}"\n`);
for (const v of EDGE_VOICES) {
  const started = Date.now();
  try {
    const r = await synthesizeSpeech({ text: PREVIEW_TEXT, voice: v.id });
    const audio = resolveAudio(r.audioId);
    let bytes = 0;
    if (audio?.filePath && fs.existsSync(audio.filePath)) {
      bytes = fs.statSync(audio.filePath).size;
      fs.copyFileSync(audio.filePath, path.join(OUT_DIR, `${v.id}.mp3`));
    }
    const ok = r.provider === 'msedge-tts' && bytes > 1024 && r.durationSec > 1;
    if (!ok) failed += 1;
    console.log(
      `${ok ? '✅' : '❌'} ${v.name.padEnd(4)} ${v.id.padEnd(36)} ${v.gender} · ${v.tone || v.desc}  →  ${r.provider} ${bytes}B ${r.durationSec}s (${Date.now() - started}ms)`,
    );
    results.push({ id: v.id, name: v.name, gender: v.gender, ok, provider: r.provider, bytes, durationSec: r.durationSec });
  } catch (err) {
    failed += 1;
    console.log(`❌ ${v.name.padEnd(4)} ${v.id.padEnd(36)} 오류: ${err?.message || err}`);
    results.push({ id: v.id, name: v.name, ok: false, error: String(err?.message || err) });
  }
}
fs.writeFileSync(path.join(OUT_DIR, 'verify-voices-result.json'), JSON.stringify(results, null, 2));
console.log(`\n────────── 통과 ${EDGE_VOICES.length - failed} / ${EDGE_VOICES.length} (실패 ${failed}) ──────────`);
process.exit(failed ? 1 : 0);
