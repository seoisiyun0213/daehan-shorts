import { useRef, useState } from 'react';
import { formatBytes, formatSec } from '../api.js';

const TEMPLATE_NAMES = { 'modern-shorts': '모던 쇼츠형', 'news-info': '뉴스/정보형', 'variety-pop': '예능/리액션형', 'clean-card': '깔끔 카드형' };
const PLATFORM_NAMES = { youtube: '유튜브 쇼츠', instagram: '인스타 릴스', naver: '네이버 클립' };
const ASPECT_NAMES = { auto: '자동 비율', 'blur-fit': '블러 맞춤', 'cover-zoom': '꽉 채움' };
const BGM_NAMES = { none: '배경음악 없음', calm: '잔잔한 감성', bright: '밝고 경쾌한', cinematic: '시네마틱' };

export default function RenderPanel({
  scenes,
  totalDuration,
  bgm,
  setBgm,
  bgmVolume,
  setBgmVolume,
  bgmTracks,
  rendering,
  renderJob,
  renderError,
  onRender,
  recommendedBgm,
  templateId,
  targetPlatform,
  aspectMode,
}) {
  const previewRef = useRef(null);
  const [bgmPreviewing, setBgmPreviewing] = useState(false);

  const tracks = bgmTracks && bgmTracks.length ? bgmTracks : [
    { id: 'none', name: '배경음악 없음' },
    { id: 'calm', name: '잔잔한 감성' },
    { id: 'bright', name: '밝고 경쾌한' },
    { id: 'cinematic', name: '신뢰감 있는 시네마틱' },
  ];

  const toggleBgmPreview = () => {
    if (!bgm || bgm === 'none') return;
    if (!previewRef.current) {
      previewRef.current = new Audio(`/api/bgm/${bgm}`);
      previewRef.current.loop = true;
      previewRef.current.volume = Math.min(1, Math.max(0.05, bgmVolume));
      previewRef.current.onended = () => setBgmPreviewing(false);
    }
    if (bgmPreviewing) {
      previewRef.current.pause();
      setBgmPreviewing(false);
    } else {
      previewRef.current.src = `/api/bgm/${bgm}`;
      previewRef.current.volume = Math.min(1, Math.max(0.05, bgmVolume));
      previewRef.current
        .play()
        .then(() => setBgmPreviewing(true))
        .catch(() => setBgmPreviewing(false));
    }
  };

  const status = renderJob?.status;
  const done = status === 'done' && renderJob?.downloadUrl;
  const progress = Number(renderJob?.progress) || 0;

  return (
    <section className="card">
      <div className="card-head">
        <div className="step-badge step-badge-4">4</div>
        <div className="grow">
          <h2>MP4 영상 렌더링</h2>
          <p>720×1280 세로(9:16) · 30fps · H.264 + AAC — 성우 음성·한글 자막·사진 움직임·BGM 을 실제 영상 파일로 만들어요.</p>
        </div>
      </div>

      {(templateId || targetPlatform || aspectMode) && (
        <div className="render-style-summary">
          {templateId && <span className="meta-chip">🎨 {TEMPLATE_NAMES[templateId] || templateId}</span>}
          {targetPlatform && <span className="meta-chip">📱 {PLATFORM_NAMES[targetPlatform] || targetPlatform} 세이프존</span>}
          {aspectMode && <span className="meta-chip">🖼 {ASPECT_NAMES[aspectMode] || aspectMode}</span>}
          {Array.isArray(renderJob?.aspects) && renderJob.aspects.some((a) => a.mode === 'blur-fit') && (
            <span className="meta-chip meta-chip-ok">✨ 블러 배경 피팅 적용</span>
          )}
        </div>
      )}

      <div className="render-options">
        <label className="mini-field grow">
          <span>🎵 배경음악 (BGM)</span>
          <div className="row gap-sm">
            <select
              className="input input-sm grow"
              value={bgm}
              onChange={(e) => {
                setBgm(e.target.value);
                if (previewRef.current) {
                  previewRef.current.pause();
                  setBgmPreviewing(false);
                  previewRef.current = null;
                }
              }}
            >
              {tracks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <button type="button" className="btn btn-ghost btn-sm" onClick={toggleBgmPreview} disabled={bgm === 'none'}>
              {bgmPreviewing ? '⏹ 정지' : '🔊 듣기'}
            </button>
          </div>
          {recommendedBgm && (
            <span className="ai-bgm-hint" title={recommendedBgm.reason}>
              ✨ AI 추천: <strong>{BGM_NAMES[recommendedBgm.bgmId] || recommendedBgm.bgmId}</strong> · {recommendedBgm.label} ({Math.round((Number(recommendedBgm.bgmVolume) || 0.12) * 100)}%)
              {bgm !== recommendedBgm.bgmId && (
                <button type="button" className="link-btn" onClick={() => setBgm(recommendedBgm.bgmId)}>
                  적용
                </button>
              )}
            </span>
          )}
        </label>
        <label className="mini-field mini-field-vol">
          <span>
            BGM 볼륨 <em>{Math.round(bgmVolume * 100)}%</em>
          </span>
          <input
            type="range"
            min="0.02"
            max="0.4"
            step="0.01"
            value={bgmVolume}
            disabled={bgm === 'none'}
            onChange={(e) => {
              const v = Number(e.target.value);
              setBgmVolume(v);
              if (previewRef.current) previewRef.current.volume = v;
            }}
          />
        </label>
      </div>

      <div className="render-cta">
        <button type="button" className="btn btn-gradient btn-lg btn-block" onClick={onRender} disabled={rendering || !scenes.length}>
          {rendering ? (
            <>
              <span className="spinner" /> 영상 만드는 중… {progress > 0 ? `${progress}%` : ''}
            </>
          ) : (
            <>🎬 {scenes.length ? 'MP4 쇼츠 영상 만들기' : '먼저 대본을 만들어 주세요'}</>
          )}
        </button>
        <div className="hint center">
          {scenes.length ? `${scenes.length}개 장면 · 약 ${formatSec(totalDuration)} · 보통 20~60초면 완성돼요` : '블로그 불러오기 → AI 대본 생성 후 렌더링할 수 있어요'}
        </div>
      </div>

      {renderError && <div className="alert alert-error">⚠️ {renderError}</div>}

      {renderJob && (rendering || status === 'done' || status === 'error' || status === 'queued') && (
        <div className="render-status">
          <div className="progress-row">
            <div className="progress-bar">
              <div
                className={`progress-fill ${status === 'error' ? 'progress-fill-error' : ''}`}
                style={{ width: `${status === 'done' ? 100 : progress}%` }}
              />
            </div>
            <span className="progress-pct">{status === 'done' ? '100%' : `${progress}%`}</span>
          </div>
          <div className="progress-step">
            {status === 'done' ? '✅ 완성!' : status === 'error' ? `❌ ${renderJob.error || '실패'}` : `⏳ ${renderJob.step || '준비 중…'}`}
          </div>
          {Array.isArray(renderJob.warnings) && renderJob.warnings.length > 0 && (
            <ul className="warn-list">
              {renderJob.warnings.map((w, i) => (
                <li key={i}>💡 {w}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {done && (
        <div className="render-result">
          <div className="result-meta">
            <span className="pill pill-ok">🎉 MP4 완성</span>
            <span className="meta-chip">⏱ {formatSec(renderJob.durationSec)}</span>
            <span className="meta-chip">📦 {formatBytes(renderJob.sizeBytes)}</span>
            <span className="meta-chip">
              📱 {renderJob.width}×{renderJob.height}
            </span>
            <span className="meta-chip">🎞 {renderJob.sceneCount}씬</span>
          </div>
          <div className="result-video-wrap">
            <video
              key={`${renderJob.jobId}-${renderJob.stamp || renderJob.completedAt || ''}`}
              className="result-video"
              src={`${renderJob.streamUrl}&t=${renderJob.stamp || renderJob.completedAt || Date.now()}`}
              controls
              playsInline
              preload="metadata"
            />
          </div>
          <div className="row gap-sm wrap">
            <a className="btn btn-primary" href={renderJob.downloadUrl} download>
              ⬇️ MP4 다운로드 ({formatBytes(renderJob.sizeBytes)})
            </a>
            <a className="btn btn-soft" href={`${renderJob.streamUrl}`} target="_blank" rel="noreferrer">
              ▶ 새 창에서 재생
            </a>
          </div>
          <div className="hint">완성 파일은 서버에 약 6시간 보관돼요. 마음에 들면 바로 다운로드해 두세요!</div>
        </div>
      )}
    </section>
  );
}
