import { useEffect, useMemo, useRef, useState } from 'react';
import { displayImageUrl, formatSec } from '../api.js';

const MOTION_LABEL = {
  'zoom-in': '줌인',
  'zoom-out': '줌아웃',
  pan: '패닝',
};

const TPL_FALLBACK = {
  'modern-shorts': { highlightColor: '#FFD54A', name: '모던 쇼츠형', accent: '#7C5CFF', accent2: '#FF4D8D' },
  'news-info': { highlightColor: '#34E6C0', name: '뉴스/정보형', accent: '#E5383B', accent2: '#0E1A2B' },
  'variety-pop': { highlightColor: '#FF4D8D', name: '예능/리액션형', accent: '#FF4D8D', accent2: '#FFE600' },
  'clean-card': { highlightColor: '#3DE8C5', name: '깔끔 카드형', accent: '#0E1220', accent2: '#FFFFFF' },
};
const PLAT_NAMES = { youtube: '유튜브 쇼츠', instagram: '인스타 릴스', naver: '네이버 클립' };
const SUB_CLASS = { 'modern-shorts': 'sub-modern', 'news-info': 'sub-news', 'variety-pop': 'sub-pop', 'clean-card': 'sub-minimal' };
// config 를 아직 못 불러온 첫 순간에만 쓰는 기본 레이아웃 (모던 쇼츠형 · 유튜브)
const FALLBACK_LAYOUT = {
  safe: { top: 102, bottom: 282, left: 29, right: 86 },
  marginL: 43,
  marginR: 100,
  bannerTop: 122,
  banner: { x: 0, y: 122, w: 720, h: 150 },
  aux: { top: 326, h: 70, fontPx: 34 },
  subtitle: { marginV: 330, fontPx: 58, maxChars: 14 },
  card: { x: 24, y: 118, w: 672, h: 860, r: 40 },
  highlightColor: '#FFD54A',
};

// 서버(style.js) subtitleFontSize 와 같은 규칙
function subtitleFontSize(templateId, maxLen) {
  const n = Math.max(1, Number(maxLen) || 1);
  if (templateId === 'news-info') return n <= 10 ? 58 : n <= 12 ? 52 : n <= 14 ? 46 : n <= 16 ? 40 : 36;
  if (templateId === 'variety-pop') return n <= 8 ? 68 : n <= 10 ? 62 : n <= 12 ? 56 : n <= 14 ? 48 : n <= 16 ? 42 : 38;
  if (templateId === 'clean-card') return n <= 10 ? 52 : n <= 12 ? 46 : n <= 14 ? 42 : n <= 16 ? 38 : 34;
  return n <= 8 ? 62 : n <= 10 ? 58 : n <= 12 ? 52 : n <= 14 ? 46 : n <= 16 ? 40 : 36;
}

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renderHighlighted(text, words, color) {
  const list = (Array.isArray(words) ? words : []).map((w) => String(w || '').trim()).filter(Boolean);
  if (!list.length) return text;
  const sorted = [...list].sort((a, b) => [...b].length - [...a].length);
  const re = new RegExp(sorted.map(escapeRegExp).join('|'), 'gi');
  const parts = [];
  let last = 0;
  let m;
  let i = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    parts.push(
      <mark key={`hl-${i}`} className="sub-hl" style={{ color }}>
        {m[0]}
      </mark>,
    );
    i += 1;
    last = m.index + m[0].length;
    if (m.index === re.lastIndex) re.lastIndex += 1;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

function truncateChars(s, max) {
  const chars = [...String(s || '').replace(/\s+/g, ' ').trim()];
  if (chars.length <= max) return chars.join('');
  return `${chars.slice(0, max - 1).join('')}…`;
}

export default function PreviewPlayer({
  scenes,
  currentScene,
  onSceneChange,
  playing,
  onPlayingChange,
  bgm,
  bgmVolume,
  totalDuration,
  projectTitle,
  templateId = 'modern-shorts',
  targetPlatform = 'youtube',
  aspectMode = 'auto',
  showSafeZone = false,
  layouts = null,
  templates = [],
  platforms = [],
}) {
  const audioRef = useRef(null);
  const bgmRef = useRef(null);
  const [replayKey, setReplayKey] = useState(0);
  const [imgDim, setImgDim] = useState(null);
  const scene = scenes[currentScene] || null;
  const sceneId = scene?.id;
  const sceneAudioUrl = scene?.audioUrl || null;
  const sceneDuration = Number(scene?.durationSec) || 5;

  const tid = templateId || 'modern-shorts';
  const tplMeta = templates.find((t) => t.id === tid) || TPL_FALLBACK[tid] || TPL_FALLBACK['modern-shorts'];
  const platMeta = platforms.find((p) => p.id === targetPlatform) || null;
  const layout = layouts?.[tid]?.[targetPlatform] || FALLBACK_LAYOUT;
  const safe = layout.safe || FALLBACK_LAYOUT.safe;
  const highlightColor = tplMeta.highlightColor || layout.highlightColor || '#FFD54A';

  // 장면 사진이 바뀌면 원본 비율을 다시 잰다
  useEffect(() => {
    setImgDim(null);
  }, [scene?.imageUrl]);

  // 배경음악 미리듣기
  useEffect(() => {
    const a = bgmRef.current;
    if (!a) return;
    if (bgm && bgm !== 'none') {
      const src = `/api/bgm/${bgm}`;
      if (!a.getAttribute('src') || !a.getAttribute('src').includes(src)) a.src = src;
      a.loop = true;
      a.volume = Math.max(0, Math.min(1, Number(bgmVolume) || 0.12));
      if (playing) a.play().catch(() => {});
      else a.pause();
    } else {
      a.pause();
    }
  }, [bgm, bgmVolume, playing]);

  // 장면 재생 (성우 음성 + 길이 타이머)
  useEffect(() => {
    const audio = audioRef.current;
    if (!playing || !scene) {
      if (audio) audio.pause();
      return undefined;
    }
    let cancelled = false;
    let timer = null;
    const advance = () => {
      if (cancelled) return;
      cancelled = true;
      if (currentScene < scenes.length - 1) onSceneChange(currentScene + 1);
      else onPlayingChange(false);
    };
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
    }
    if (sceneAudioUrl && audio) {
      audio.src = sceneAudioUrl;
      try {
        audio.currentTime = 0;
      } catch {
        /* ignore */
      }
      const onEnded = () => {
        if (cancelled) return;
        const remainMs = Math.max(0, (sceneDuration - (audio.duration || sceneDuration)) * 1000);
        clearTimeout(timer);
        timer = setTimeout(advance, remainMs);
      };
      audio.addEventListener('ended', onEnded);
      audio.play().catch(() => {});
      timer = setTimeout(advance, sceneDuration * 1000);
      return () => {
        cancelled = true;
        clearTimeout(timer);
        audio.removeEventListener('ended', onEnded);
        audio.pause();
      };
    }
    timer = setTimeout(advance, sceneDuration * 1000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, currentScene, replayKey, sceneId, sceneAudioUrl, sceneDuration, scenes.length]);

  const togglePlay = () => {
    if (!scenes.length) return;
    if (playing) {
      onPlayingChange(false);
    } else {
      if (currentScene >= scenes.length) onSceneChange(0);
      setReplayKey((k) => k + 1);
      onPlayingChange(true);
    }
  };

  const goScene = (idx) => {
    if (idx < 0 || idx >= scenes.length) return;
    onSceneChange(idx);
    setReplayKey((k) => k + 1);
  };

  const restart = () => {
    if (!scenes.length) return;
    onSceneChange(0);
    setReplayKey((k) => k + 1);
    onPlayingChange(true);
  };

  const animStyle = {
    animationDuration: `${sceneDuration}s`,
    animationPlayState: playing ? 'running' : 'paused',
  };
  const subtleStyle = {
    animationDuration: `${sceneDuration}s`,
    animationPlayState: playing ? 'running' : 'paused',
  };

  // 사진 비율 맞춤: 씬별 지정 → 없으면 프로젝트 설정 → auto 는 9:16에 가까울 때만 꽉 채움
  const sceneFit = scene?.fitMode && scene.fitMode !== 'auto' ? scene.fitMode : aspectMode;
  const resolvedAspect = useMemo(() => {
    if (sceneFit === 'blur-fit' || sceneFit === 'cover-zoom') return sceneFit;
    if (!imgDim) return 'cover-zoom';
    const ratio = imgDim.w / imgDim.h;
    return ratio >= 0.51 && ratio <= 0.63 ? 'cover-zoom' : 'blur-fit';
  }, [sceneFit, imgDim]);

  const onImgLoad = (e) => {
    const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
    if (w && h) setImgDim((d) => d || { w, h });
  };

  // 자막 줄·폰트 크기 (ASS 와 동일 규칙)
  const subLines = String(scene?.subtitle || '')
    .replace(/\\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 2);
  const maxLen = Math.max(1, ...subLines.map((l) => [...l].length));
  const fontPx = subtitleFontSize(tid, maxLen);
  const hlWords = Array.isArray(scene?.highlightWords) ? scene.highlightWords : [];

  const bannerText = truncateChars(projectTitle || '대한승강기', tid === 'news-info' ? 16 : 18);
  const auxText = scene && scene.auxEnabled !== false ? String(scene.auxSubtitle || '').trim() : '';

  const pctH = (px) => `${((px / 1280) * 100).toFixed(3)}%`;
  const pctW = (px) => `${((px / 720) * 100).toFixed(3)}%`;
  const cqw = (px) => `${((px * 100) / 720).toFixed(3)}cqw`;

  const subtitleFontSizePreview = (() => {
    const lines = String(scene?.subtitle || '')
      .split('\n')
      .map((l) => [...l.trim()].length);
    const longest = Math.max(1, ...lines);
    return subtitleFontSize(tid, longest);
  })();
  void fontPx;

  const renderMedia = () => {
    if (!scene) return null;
    if (!scene.imageUrl) {
      return (
        <div className={`phone-placeholder motion-${scene.motion || 'zoom-in'}`} style={animStyle}>
          <span className="placeholder-kicker">대한승강기</span>
          <strong>{scene.title || `장면 ${currentScene + 1}`}</strong>
        </div>
      );
    }
    const src = displayImageUrl(scene.imageUrl);
    if (tid === 'clean-card') {
      return (
        <div
          className="phone-card"
          style={{
            left: pctW(layout.card.x),
            top: pctH(layout.card.y),
            width: pctW(layout.card.w),
            height: pctH(layout.card.h),
            borderRadius: cqw(layout.card.r),
          }}
        >
          {resolvedAspect === 'blur-fit' ? (
            <>
              <img className="phone-bg-img card-bg-img" src={src} alt="" aria-hidden="true" draggable={false} />
              <img
                key={`${scene.id}-cfg-${replayKey}`}
                className={`phone-fg-img card-fg-img motion-${scene.motion || 'zoom-in'}`}
                style={subtleStyle}
                src={src}
                alt={`장면 ${currentScene + 1}`}
                onLoad={onImgLoad}
                draggable={false}
              />
            </>
          ) : (
            <img
              key={`${scene.id}-cimg-${replayKey}`}
              className={`phone-img motion-${scene.motion || 'zoom-in'}`}
              style={animStyle}
              src={src}
              alt={`장면 ${currentScene + 1}`}
              onLoad={onImgLoad}
              draggable={false}
            />
          )}
          <div className="phone-shade card-shade" />
        </div>
      );
    }
    if (resolvedAspect === 'blur-fit') {
      return (
        <>
          <img className="phone-bg-img" src={src} alt="" aria-hidden="true" draggable={false} />
          <img
            key={`${scene.id}-fg-${replayKey}`}
            className={`phone-fg-img motion-${scene.motion || 'zoom-in'}`}
            style={subtleStyle}
            src={src}
            alt={`장면 ${currentScene + 1}`}
            onLoad={onImgLoad}
            draggable={false}
          />
        </>
      );
    }
    return (
      <img
        key={`${scene.id}-img-${replayKey}`}
        className={`phone-img motion-${scene.motion || 'zoom-in'}`}
        style={animStyle}
        src={src}
        alt={`장면 ${currentScene + 1}`}
        onLoad={onImgLoad}
        draggable={false}
      />
    );
  };

  return (
    <section className="card preview-card">
      <div className="card-head compact">
        <div className="step-badge step-badge-preview">▶</div>
        <div className="grow">
          <h2>9:16 실시간 미리보기</h2>
          <p>
            {scenes.length
              ? `${currentScene + 1} / ${scenes.length} 장면 · ${tplMeta.name} · ${platMeta?.name || PLAT_NAMES[targetPlatform] || targetPlatform}${bgm !== 'none' ? ' · BGM 켜짐' : ''}`
              : '대본을 만들면 여기에 9:16 미리보기가 나타나요'}
          </p>
        </div>
      </div>

      <div className="preview-stage">
        <div className={`phone ${playing ? 'phone-playing' : ''} tpl-${tid}`}>
          <div className="phone-notch" />
          {scene ? (
            <div className="phone-screen">
              <div className="phone-progress">
                <div
                  key={`${scene.id}-${replayKey}`}
                  className="phone-progress-fill"
                  style={{ animationDuration: `${sceneDuration}s`, animationPlayState: playing ? 'running' : 'paused' }}
                />
              </div>
              <div className={`phone-media media-${tid}`} data-template={tid} data-platform={targetPlatform} data-aspect={resolvedAspect}>
                {renderMedia()}
                {tid !== 'clean-card' && <div className="phone-shade" />}

                {/* 상단 훅 배너 / 컬러 바 / 뱃지 / 카드 라벨 */}
                {tid === 'modern-shorts' && (
                  <div className="tpl-banner-modern" style={{ top: pctH(layout.banner.y), height: pctH(layout.banner.h) }}>
                    <span className="tb-kicker" style={{ fontSize: cqw(20) }}>
                      DAEHAN SHORTS · 대한승강기
                    </span>
                    <strong style={{ fontSize: cqw([...bannerText].length > 14 ? 36 : 42) }}>{bannerText}</strong>
                  </div>
                )}
                {tid === 'news-info' && (
                  <div className="tpl-newsbar" style={{ top: pctH(layout.banner.y), height: pctH(layout.banner.h) }}>
                    <span className="news-tag" style={{ width: pctW(layout.banner.tagW), fontSize: cqw(40) }}>
                      속보
                    </span>
                    <span className="news-head" style={{ fontSize: cqw([...bannerText].length > 14 ? 30 : 34) }}>
                      {bannerText}
                    </span>
                  </div>
                )}
                {tid === 'variety-pop' && (
                  <div
                    className="tpl-badge-variety"
                    style={{ top: pctH(layout.banner.y), left: pctW(layout.banner.x), height: pctH(layout.banner.h), fontSize: cqw(34) }}
                  >
                    오늘의 꿀팁
                  </div>
                )}
                {tid === 'clean-card' && (
                  <>
                    <div
                      className="tpl-card-brand"
                      style={{ left: pctW(layout.card.x + 38), top: pctH(layout.card.y + 32), fontSize: cqw(22) }}
                    >
                      DAEHAN SHORTS
                    </div>
                    <div
                      className="tpl-card-index"
                      style={{ left: pctW(layout.card.x + layout.card.w - 38), top: pctH(layout.card.y + 32), fontSize: cqw(22) }}
                    >
                      {String(currentScene + 1).padStart(2, '0')} / {String(scenes.length).padStart(2, '0')}
                    </div>
                  </>
                )}

                {/* 예능 보조자막 */}
                {auxText && tid === 'modern-shorts' && (
                  <div className="aux-pill" style={{ top: pctH(layout.aux.top), height: pctH(layout.aux.h), fontSize: cqw(layout.aux.fontPx), borderColor: highlightColor }}>
                    {auxText}
                  </div>
                )}
                {auxText && tid === 'news-info' && (
                  <div
                    className="aux-news"
                    style={{ top: pctH(layout.aux.top), height: pctH(layout.aux.h), fontSize: cqw(layout.aux.fontPx), background: highlightColor }}
                  >
                    {auxText}
                  </div>
                )}
                {auxText && tid === 'variety-pop' && (
                  <div className="aux-bubble-wrap" style={{ top: pctH(layout.aux.top) }}>
                    <div
                      className="aux-bubble"
                      style={{ height: pctH(layout.aux.h), fontSize: cqw(layout.aux.fontPx), animationPlayState: playing ? 'running' : 'paused' }}
                    >
                      {auxText}
                    </div>
                    <i className="aux-tail" />
                  </div>
                )}
                {auxText && tid === 'clean-card' && (
                  <div
                    className="aux-mini"
                    style={{ top: pctH(layout.aux.top), left: pctW(layout.card.x + 38), fontSize: cqw(layout.aux.fontPx), color: highlightColor }}
                  >
                    <i style={{ background: highlightColor }} />
                    <span>{auxText}</span>
                  </div>
                )}

                {/* 메인 자막 */}
                {subLines.length > 0 && (
                  <div
                    className={`phone-subtitle ${SUB_CLASS[tid] || 'sub-modern'}`}
                    key={`${scene.id}-sub-${replayKey}`}
                    style={{
                      bottom: pctH(layout.subtitle.marginV),
                      left: pctW(layout.marginL),
                      right: pctW(layout.marginR),
                      fontSize: cqw(subtitleFontSizePreview),
                    }}
                  >
                    <div className="sub-inner">
                      {subLines.map((line, li) => (
                        <span className="sub-line" key={li}>
                          {renderHighlighted(line, hlWords, highlightColor)}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="phone-hud">
                  <span className="hud-chip">
                    {currentScene + 1} / {scenes.length}
                  </span>
                  <span className="hud-chip hud-chip-dim">{MOTION_LABEL[scene.motion] || '줌인'}</span>
                  <span className="hud-chip hud-chip-dim">{resolvedAspect === 'blur-fit' ? '블러 맞춤' : '꽉 채움'}</span>
                  {scene.audioUrl && <span className="hud-chip hud-chip-rec">🎙</span>}
                </div>

                {/* 세이프존 가이드 */}
                {showSafeZone && (
                  <div className="safe-zone" aria-hidden="true">
                    <div className="sz-zone sz-top" style={{ height: pctH(safe.top) }}>
                      <span>{platMeta?.name || PLAT_NAMES[targetPlatform] || targetPlatform} 상단 UI</span>
                    </div>
                    <div className="sz-zone sz-bottom" style={{ height: pctH(safe.bottom) }}>
                      <span>하단 UI · 좋아요·댓글·제목 가림</span>
                    </div>
                    <div
                      className="sz-zone sz-right"
                      style={{ width: pctW(safe.right), top: pctH(safe.top), bottom: pctH(safe.bottom) }}
                    />
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="phone-empty">
              <div className="phone-empty-icon">🎬</div>
              <p>
                블로그를 불러오고
                <br /> AI 쇼츠 대본을 만들면
                <br /> 여기에서 미리 볼 수 있어요
              </p>
            </div>
          )}
        </div>

        <div className="player-controls">
          <button type="button" className="ctrl-btn" onClick={() => goScene(currentScene - 1)} disabled={!scenes.length || currentScene === 0} title="이전 장면">
            ⏮
          </button>
          <button type="button" className="ctrl-btn ctrl-main" onClick={togglePlay} disabled={!scenes.length} title={playing ? '일시정지' : '재생'}>
            {playing ? '⏸' : '▶'}
          </button>
          <button
            type="button"
            className="ctrl-btn"
            onClick={() => goScene(currentScene + 1)}
            disabled={!scenes.length || currentScene >= scenes.length - 1}
            title="다음 장면"
          >
            ⏭
          </button>
          <button type="button" className="ctrl-btn ctrl-sub" onClick={restart} disabled={!scenes.length} title="처음부터 다시 재생">
            ↺ 처음부터
          </button>
        </div>

        {scenes.length > 0 && (
          <div className="scene-timeline">
            {scenes.map((sc, i) => (
              <button
                key={sc.id}
                type="button"
                className={`timeline-chip ${i === currentScene ? 'active' : ''} ${sc.audioUrl ? 'has-audio' : ''}`}
                style={{ flexGrow: Math.max(1, Number(sc.durationSec) || 5) }}
                onClick={() => goScene(i)}
                title={`${i + 1}. ${sc.title || ''} (${sc.durationSec}초)`}
              >
                <span className="timeline-num">{i + 1}</span>
                <span className="timeline-dur">{Number(sc.durationSec) || 5}초</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <audio ref={audioRef} preload="auto" />
      <audio ref={bgmRef} preload="none" />
    </section>
  );
}
