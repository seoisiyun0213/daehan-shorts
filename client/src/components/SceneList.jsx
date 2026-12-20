import { displayImageUrl, formatSec } from '../api.js';

const MOTIONS = [
  { id: 'zoom-in', label: '🔍 줌인 (천천히 확대)' },
  { id: 'zoom-out', label: '🔎 줌아웃 (천천히 축소)' },
  { id: 'pan', label: '↔️ 패닝 (좌우 이동)' },
];

const FIT_MODES = [
  { id: 'auto', label: '자동 (추천)' },
  { id: 'blur-fit', label: '블러 맞춤 (안 잘림)' },
  { id: 'cover-zoom', label: '꽉 채움' },
];

export default function SceneList({
  scenes,
  currentScene,
  onSelectScene,
  onUpdate,
  onMove,
  onRemove,
  onDuplicate,
  onAdd,
  onSceneImage,
  onSceneAudio,
  onTts,
  onTtsAll,
  ttsBusy,
  ttsAllProgress,
  totalDuration,
  voice,
  voices,
}) {
  const voiceName = voices.find((v) => v.id === voice)?.name || '성우';

  return (
    <section className="card">
      <div className="card-head">
        <div className="step-badge step-badge-3">3</div>
        <div className="grow">
          <h2>장면 편집</h2>
          <p>
            {scenes.length}개 장면 · 총 {formatSec(totalDuration)} — 대사·자막·강조 단어·보조자막·사진·목소리·움직임을 자유롭게 고치세요.
          </p>
        </div>
        <div className="row gap-sm wrap">
          <button type="button" className="btn btn-soft btn-sm" onClick={onTtsAll} disabled={Boolean(ttsAllProgress)}>
            {ttsAllProgress ? `🎙 ${ttsAllProgress}` : `🎙 전체 녹음 (${voiceName})`}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onAdd}>
            ＋ 장면 추가
          </button>
        </div>
      </div>

      <div className="scene-list">
        {scenes.map((sc, i) => {
          const busy = Boolean(ttsBusy[sc.id]);
          const hlText = (Array.isArray(sc.highlightWords) ? sc.highlightWords : []).join(', ');
          return (
            <article key={sc.id} className={`scene-card ${currentScene === i ? 'scene-card-active' : ''}`} onClick={() => onSelectScene(i)} data-scene-index={i}>
              <div className="scene-left">
                <label className="scene-thumb" title="클릭해서 사진 바꾸기" onClick={(e) => e.stopPropagation()}>
                  {sc.imageUrl ? (
                    <img src={displayImageUrl(sc.imageUrl)} alt={`장면 ${i + 1} 사진`} loading="lazy" />
                  ) : (
                    <div className="scene-thumb-empty">사진 없음</div>
                  )}
                  <input
                    type="file"
                    accept="image/*"
                    hidden
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) onSceneImage(i, f);
                      e.target.value = '';
                    }}
                  />
                  <span className="scene-thumb-overlay">🖼 사진 변경</span>
                </label>
                <div className="scene-index">{i + 1}</div>
              </div>

              <div className="scene-body" onClick={(e) => e.stopPropagation()}>
                <div className="scene-title-row">
                  <span className="scene-chip">SCENE {String(i + 1).padStart(2, '0')}</span>
                  <input
                    type="text"
                    className="input input-title"
                    value={sc.title}
                    placeholder="장면 제목"
                    onChange={(e) => onUpdate(sc.id, { title: e.target.value })}
                  />
                  <div className="scene-actions">
                    <button type="button" className="icon-btn" title="위로" onClick={() => onMove(i, -1)} disabled={i === 0}>
                      ↑
                    </button>
                    <button type="button" className="icon-btn" title="아래로" onClick={() => onMove(i, 1)} disabled={i === scenes.length - 1}>
                      ↓
                    </button>
                    <button type="button" className="icon-btn" title="복제" onClick={() => onDuplicate(i)}>
                      ⧉
                    </button>
                    <button type="button" className="icon-btn icon-btn-danger" title="삭제" onClick={() => onRemove(i)}>
                      🗑
                    </button>
                  </div>
                </div>

                <div className="scene-grid">
                  <label className="field">
                    <span className="field-label">🎤 성우 대사 (나레이션)</span>
                    <textarea
                      className="input textarea textarea-sm"
                      rows={2}
                      value={sc.narration}
                      placeholder="성우가 읽을 대사를 입력하세요"
                      onChange={(e) => onUpdate(sc.id, { narration: e.target.value })}
                      onFocus={() => onSelectScene(i)}
                    />
                  </label>
                  <label className="field">
                    <span className="field-label">
                      💬 화면 자막 <em>2줄까지 · 1초 만에 꽂히는 짧은 카피</em>
                    </span>
                    <textarea
                      className="input textarea textarea-sm"
                      rows={2}
                      value={sc.subtitle}
                      placeholder={'첫째 줄 자막\n둘째 줄 자막'}
                      onChange={(e) => onUpdate(sc.id, { subtitle: e.target.value })}
                      onFocus={() => onSelectScene(i)}
                    />
                  </label>
                </div>

                <div className="scene-extras">
                  <label className="mini-check" title="예능/리액션 포인트 보조자막 ON·OFF">
                    <input
                      type="checkbox"
                      checked={sc.auxEnabled !== false}
                      onChange={(e) => onUpdate(sc.id, { auxEnabled: e.target.checked })}
                      data-aux-toggle
                    />
                    <span>💬 보조자막</span>
                  </label>
                  <input
                    type="text"
                    className="input input-sm grow aux-input"
                    value={sc.auxSubtitle || ''}
                    placeholder="예: 💡 핵심 포인트! · ⚠️ 이거 놓치면 손해"
                    disabled={sc.auxEnabled === false}
                    onChange={(e) => onUpdate(sc.id, { auxSubtitle: e.target.value })}
                    onFocus={() => onSelectScene(i)}
                    data-aux-input
                  />
                </div>

                <div className="scene-extras">
                  <span className="mini-label">🎯 강조 단어</span>
                  <input
                    type="text"
                    className="input input-sm grow hl-input"
                    value={hlText}
                    placeholder="쉼표로 구분 · 예: 비상통화장치, 1순위"
                    onChange={(e) =>
                      onUpdate(sc.id, {
                        highlightWords: e.target.value
                          .split(/[,，]/)
                          .map((t) => t.trim())
                          .filter(Boolean)
                          .slice(0, 3),
                      })
                    }
                    onFocus={() => onSelectScene(i)}
                    data-hl-input
                  />
                  <span className="mini-hint">자막에 든 단어가 템플릿 포인트 컬러로 강조돼요</span>
                </div>

                <div className="scene-controls">
                  <label className="mini-field">
                    <span>움직임</span>
                    <select className="input input-sm" value={sc.motion} onChange={(e) => onUpdate(sc.id, { motion: e.target.value })}>
                      {MOTIONS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="mini-field">
                    <span>사진 맞춤</span>
                    <select
                      className="input input-sm"
                      value={sc.fitMode || 'auto'}
                      onChange={(e) => onUpdate(sc.id, { fitMode: e.target.value })}
                      data-fit-mode
                      title="가로·정사각·3:4 사진은 자동으로 잘리지 않는 블러 배경 피팅이 돼요"
                    >
                      {FIT_MODES.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="mini-field mini-field-dur">
                    <span>길이</span>
                    <span className="dur-input">
                      <input
                        type="number"
                        className="input input-sm"
                        min="1.5"
                        max="15"
                        step="0.5"
                        value={sc.durationSec}
                        onChange={(e) => onUpdate(sc.id, { durationSec: Math.max(1.5, Math.min(15, Number(e.target.value) || 1.5)) })}
                      />
                      <i>초</i>
                    </span>
                  </label>
                  <button
                    type="button"
                    className={`btn btn-sm ${sc.audioUrl ? 'btn-soft' : 'btn-primary'}`}
                    onClick={() => onTts(sc.id)}
                    disabled={busy}
                  >
                    {busy ? (
                      <>
                        <span className="spinner" /> 녹음 중…
                      </>
                    ) : sc.audioUrl ? (
                      <>🎙 다시 녹음</>
                    ) : (
                      <>🎙 성우 녹음</>
                    )}
                  </button>
                  <label className="btn btn-sm btn-ghost audio-upload-btn" title="Speechma 등에서 직접 뽑은 MP3·WAV 파일로 이 장면 음성을 교체합니다 (길이 자동 측정)">
                    🎧 MP3 업로드
                    <input
                      type="file"
                      accept=".mp3,.wav,audio/mpeg,audio/wav,audio/*"
                      hidden
                      data-audio-upload
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) onSceneAudio(i, f);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  {sc.audioUrl && (
                    <div className="audio-box">
                      <span className="audio-badge">
                        {sc.audioName ? `🎧 ${sc.audioName}` : '🔊'} {sc.audioDuration ? `${sc.audioDuration}초` : '음성 준비됨'}
                      </span>
                      <audio src={sc.audioUrl} controls preload="none" />
                    </div>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
      <div className="hint">
        💡 장면 카드를 누르면 오른쪽 9:16 미리보기가 그 장면으로 이동해요. 성우 녹음이나 MP3 업로드를 하면 실제 음성 길이에 맞춰 장면 길이가 자동으로 맞춰집니다.
        사진이 9:16과 비율이 다르면 ‘자동’은 잘리지 않는 블러 배경 피팅으로 보여 주고, 장면별로 ‘꽉 채움’도 고를 수 있어요.
      </div>
    </section>
  );
}
