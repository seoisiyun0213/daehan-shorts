import { useRef } from 'react';
import { displayImageUrl } from '../api.js';

export default function SourcePanel({
  blogUrl,
  setBlogUrl,
  onScrape,
  scrapeLoading,
  scrapeError,
  source,
  setSource,
  onFiles,
  uploadingImage,
  onRemoveImage,
  onGenerate,
  scriptLoading,
  scriptWarning,
  scriptProvider,
  scriptReady,
  voices,
  voice,
  setVoice,
  targetDuration,
  setTargetDuration,
  onPreviewVoice,
  previewVoiceId,
  previewLoadingId,
  geminiActive,
  onOpenSettings,
}) {
  const durationCopy =
    targetDuration === 30
      ? '30초 세로 쇼츠용 4~5개 장면(훅 → 핵심 → 팁 → 안내)을 빠르고 임팩트 있게 만들어요.'
      : targetDuration === 60
        ? '60초 세로 쇼츠용 7~8개 장면(훅 → 상황 → 원인 → 해결 → 추가 포인트 → 결과 → 안내)으로 사례와 핵심 포인트를 충분히 설명해요.'
        : '45초 세로 쇼츠용 5~6개 장면(훅 → 상황 → 해결 → 결과 → 안내)과 유튜브·인스타·네이버용 제목·해시태그를 한 번에 만들어요.';
  const fileRef = useRef(null);
  const hasSource = Boolean(source.text || source.title || source.images.length);
  const providerOf = (v) => v.provider || (v.id.startsWith('gemini-') ? 'gemini' : 'msedge-tts');
  const voiceGroups = [
    { key: 'gemini', title: '✨ Gemini AI 성우', note: '자연스러운 스튜디오 톤 · 한국어 전용', items: voices.filter((v) => providerOf(v) === 'gemini') },
    { key: 'edge', title: '⚡ 기본 무료 성우', note: '키 없이 바로 사용 · 한국어 전용', items: voices.filter((v) => providerOf(v) !== 'gemini') },
  ].filter((g) => g.items.length);

  return (
    <section className="card">
      <div className="card-head">
        <div className="step-badge">1</div>
        <div>
          <h2>블로그 글 불러오기</h2>
          <p>네이버 블로그 주소를 넣으면 제목·본문·고화질 현장 사진을 자동으로 가져와요.</p>
        </div>
      </div>

      <div className="url-row">
        <input
          type="url"
          className="input input-url"
          placeholder="https://blog.naver.com/elevator119_/224524120507"
          value={blogUrl}
          onChange={(e) => setBlogUrl(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !scrapeLoading) onScrape();
          }}
          aria-label="네이버 블로그 주소"
        />
        <button type="button" className="btn btn-primary" onClick={onScrape} disabled={scrapeLoading}>
          {scrapeLoading ? (
            <>
              <span className="spinner" /> 불러오는 중…
            </>
          ) : (
            <>🔗 블로그 불러오기</>
          )}
        </button>
      </div>
      <p className="hint">
        글 주소 전체를 넣는 게 가장 정확해요. 블로그 대표 주소만 넣으면 최신 글로 자동 이동합니다.
      </p>
      {scrapeError && <div className="alert alert-error">⚠️ {scrapeError}</div>}

      <div className="source-editor">
        <div className="field-row">
          <label className="field grow">
            <span className="field-label">글 제목</span>
            <input
              type="text"
              className="input"
              placeholder="블로그 글을 불러오면 여기에 제목이 채워져요 (직접 입력 가능)"
              value={source.title}
              onChange={(e) => setSource((p) => ({ ...p, title: e.target.value }))}
            />
          </label>
          {source.url && (
            <a className="source-link" href={source.url} target="_blank" rel="noreferrer">
              원문 보기 ↗
            </a>
          )}
        </div>

        <label className="field">
          <span className="field-label">
            본문 텍스트
            <em>
              {source.text.length.toLocaleString()}자
              {source.images.length > 0 ? ` · 사진 ${source.images.length}장` : ''}
            </em>
          </span>
          <textarea
            className="input textarea"
            rows={7}
            placeholder="블로그 불러오기를 누르거나, 만들고 싶은 내용을 직접 붙여넣으세요. (30자 이상)"
            value={source.text}
            onChange={(e) => setSource((p) => ({ ...p, text: e.target.value }))}
          />
        </label>

        <div className="image-strip-head">
          <span className="field-label">소스 사진</span>
          <div className="row gap-sm">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => {
                onFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <button type="button" className="btn btn-soft btn-sm" onClick={() => fileRef.current?.click()} disabled={uploadingImage}>
              {uploadingImage ? '사진 올리는 중…' : '📷 내 사진 추가'}
            </button>
          </div>
        </div>
        {source.images.length > 0 ? (
          <div className="thumb-strip">
            {source.images.map((im, i) => (
              <div className="thumb" key={`${im.url}-${i}`}>
                <img src={displayImageUrl(im.url)} alt={`소스 사진 ${i + 1}`} loading="lazy" />
                <button type="button" className="thumb-x" title="사진 빼기" onClick={() => onRemoveImage(i)}>
                  ✕
                </button>
                <span className="thumb-num">{i + 1}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty-inline">
            {hasSource ? '본문에 사진이 없어요. 내 사진을 추가하면 장면 배경으로 쓸 수 있어요.' : '블로그 사진을 불러오거나 내 사진을 추가해 보세요.'}
          </div>
        )}
      </div>

      <div className="divider" />

      <div className="card-head">
        <div className="step-badge step-badge-2">2</div>
        <div>
          <h2>AI 쇼츠 대본 만들기</h2>
          <p>{durationCopy}</p>
        </div>
      </div>

      <div className="duration-box">
        <div className="duration-head">
          <span className="field-label">⏱ 목표 영상 길이 <em>30~60초</em></span>
          <strong className="duration-value">{targetDuration}초</strong>
        </div>
        <div className="duration-presets" role="group" aria-label="목표 영상 길이 선택">
          {[
            { sec: 30, sub: '4~5장면 · 빠르게' },
            { sec: 45, sub: '5~6장면 · 표준' },
            { sec: 60, sub: '7~8장면 · 충분히' },
          ].map((d) => (
            <button
              key={d.sec}
              type="button"
              className={`duration-btn ${targetDuration === d.sec ? 'active' : ''}`}
              onClick={() => setTargetDuration(d.sec)}
              aria-pressed={targetDuration === d.sec}
              data-duration={d.sec}
            >
              <strong>{d.sec}초</strong>
              <em>{d.sub}</em>
            </button>
          ))}
        </div>
        <input
          type="range"
          className="duration-slider"
          min="30"
          max="60"
          step="1"
          value={targetDuration}
          onChange={(e) => setTargetDuration(Number(e.target.value))}
          aria-label="목표 영상 길이 조절 (30~60초)"
        />
        <div className="duration-scale">
          <span>30초</span>
          <span>45초</span>
          <span>60초</span>
        </div>
        <div className="hint">
          길이에 따라 장면 수와 대사 분량이 자동으로 달라져요 — 30초는 4~5씬(씬당 45~65자), 45초는 5~6씬(60~80자), 60초는 7~8씬(65~90자).
        </div>
      </div>

      <div className="voice-row">
        <div className="field grow">
          <span className="field-label">
            🎙 성우 목소리 <em>{voices.length}명 · 🔊 미리듣기로 들어보고 고르세요</em>
          </span>
          <div className="voice-groups">
            {voiceGroups.map((g) => (
              <div key={g.key} className={`voice-group voice-group-${g.key}`} data-voice-group={g.key}>
                <div className="voice-group-head">
                  <strong>{g.title}</strong>
                  <em>
                    {g.note} · {g.items.length}명
                  </em>
                  {g.key === 'gemini' && !geminiActive && (
                    <span className="voice-group-warn">서버 Gemini 키 미설정 — 지금은 기본 무료 성우로 자동 대체돼요</span>
                  )}
                </div>
                <div className="voice-pills">
                  {g.items.map((v) => {
                    const playing = previewVoiceId === v.id;
                    const loading = previewLoadingId === v.id;
                    return (
                      <div key={v.id} className={`voice-card ${voice === v.id ? 'active' : ''}`}>
                        <button
                          type="button"
                          className={`voice-pill ${voice === v.id ? 'active' : ''}`}
                          onClick={() => setVoice(v.id)}
                          title={v.desc}
                          aria-pressed={voice === v.id}
                          data-voice-id={v.id}
                        >
                          <span className="voice-emoji">{v.gender === '여성' ? '👩‍🎤' : '👨‍🎤'}</span>
                          <span className="voice-text">
                            <strong>
                              {v.name}
                              {v.badge && <i className="voice-badge">{v.badge}</i>}
                            </strong>
                            <em>
                              {v.gender} · {v.desc}
                            </em>
                          </span>
                        </button>
                        <button
                          type="button"
                          className={`voice-preview-btn ${playing ? 'playing' : ''}`}
                          onClick={() => onPreviewVoice(v)}
                          disabled={loading}
                          aria-label={`${v.name} 미리듣기`}
                          title={`${v.name} 목소리 미리듣기`}
                          data-preview-voice={v.id}
                        >
                          {loading ? <span className="spinner" /> : playing ? '⏹ 정지' : '🔊 미리듣기'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="generate-row">
        <button type="button" className="btn btn-gradient btn-lg" onClick={onGenerate} disabled={scriptLoading}>
          {scriptLoading ? (
            <>
              <span className="spinner" /> AI가 대본을 쓰는 중…
            </>
          ) : (
            <>✨ AI 쇼츠 대본 생성 ({targetDuration}초 목표)</>
          )}
        </button>
        {!geminiActive && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={onOpenSettings}>
            ⚙️ Gemini API 키 넣기
          </button>
        )}
      </div>
      {scriptProvider && <div className="hint">생성 엔진: {scriptProvider === 'local-fallback' ? '규칙 기반 기본 대본 (무료)' : scriptProvider}</div>}
      {scriptWarning && <div className="alert alert-warn">💡 {scriptWarning}</div>}
      {!scriptReady && !scriptWarning && (
        <div className="hint">
          Gemini API 키가 없어도 기본 대본으로 바로 영상을 만들 수 있어요. 키를 넣으면 더 자연스러운 대본과 제목·해시태그가 생성됩니다.
        </div>
      )}
    </section>
  );
}
