import { useEffect, useRef, useState } from 'react';
import { displayImageUrl, formatSec } from '../api.js';

const MOTION_LABEL = {
  'zoom-in': '줌인',
  'zoom-out': '줌아웃',
  pan: '패닝',
};

export default function PreviewPlayer({
  scenes,
  currentScene,
  onSceneChange,
  playing,
  onPlayingChange,
  bgm,
  bgmVolume,
  totalDuration,
}) {
  const audioRef = useRef(null);
  const bgmRef = useRef(null);
  const [replayKey, setReplayKey] = useState(0);
  const scene = scenes[currentScene] || null;
  const sceneId = scene?.id;
  const sceneAudioUrl = scene?.audioUrl || null;
  const sceneDuration = Number(scene?.durationSec) || 5;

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

  // 자막 글자 수에 맞춰 미리보기 자막 크기를 자동 조절 (줄바꿈으로 깨지지 않게)
  const subtitleFontSize = (() => {
    const lines = String(scene?.subtitle || '')
      .split('\n')
      .map((l) => [...l.trim()].length);
    const maxLen = Math.max(1, ...lines);
    if (maxLen <= 8) return 27;
    if (maxLen <= 10) return 24;
    if (maxLen <= 12) return 21;
    if (maxLen <= 14) return 18.5;
    return 16.5;
  })();

  return (
    <section className="card preview-card">
      <div className="card-head compact">
        <div className="step-badge step-badge-preview">▶</div>
        <div className="grow">
          <h2>9:16 실시간 미리보기</h2>
          <p>
            {scenes.length
              ? `${currentScene + 1} / ${scenes.length} 장면 · 총 ${formatSec(totalDuration)}${bgm !== 'none' ? ' · BGM 켜짐' : ''}`
              : '대본을 만들면 여기에 9:16 미리보기가 나타나요'}
          </p>
        </div>
      </div>

      <div className="preview-stage">
        <div className={`phone ${playing ? 'phone-playing' : ''}`}>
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
              <div className="phone-media">
                {scene.imageUrl ? (
                  <img
                    key={`${scene.id}-img-${replayKey}`}
                    className={`phone-img motion-${scene.motion || 'zoom-in'}`}
                    style={animStyle}
                    src={displayImageUrl(scene.imageUrl)}
                    alt={`장면 ${currentScene + 1}`}
                    draggable={false}
                  />
                ) : (
                  <div className={`phone-placeholder motion-${scene.motion || 'zoom-in'}`} style={animStyle}>
                    <span className="placeholder-kicker">대한승강기</span>
                    <strong>{scene.title || `장면 ${currentScene + 1}`}</strong>
                  </div>
                )}
                <div className="phone-shade" />
                <div className="phone-hud">
                  <span className="hud-chip">
                    {currentScene + 1} / {scenes.length}
                  </span>
                  <span className="hud-chip hud-chip-dim">{MOTION_LABEL[scene.motion] || '줌인'}</span>
                  {scene.audioUrl && <span className="hud-chip hud-chip-rec">🎙</span>}
                </div>
                {scene.subtitle?.trim() && (
                  <div
                    className="phone-subtitle"
                    key={`${scene.id}-sub-${replayKey}`}
                    style={{ fontSize: `${subtitleFontSize}px` }}
                  >
                    {scene.subtitle}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="phone-empty">
              <div className="phone-empty-icon">🎬</div>
              <p>
                블로그를 불러오고
                <br />
                AI 쇼츠 대본을 만들면
                <br />
                여기에서 미리 볼 수 있어요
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
