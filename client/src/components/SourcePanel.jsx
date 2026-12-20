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
  geminiActive,
  onOpenSettings,
}) {
  const fileRef = useRef(null);
  const hasSource = Boolean(source.text || source.title || source.images.length);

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
          <p>30~45초 세로 쇼츠용 5~6개 장면(훅 → 상황 → 해결 → 결과 → 안내)과 유튜브·인스타·네이버용 제목·해시태그를 한 번에 만들어요.</p>
        </div>
      </div>

      <div className="voice-row">
        <div className="field grow">
          <span className="field-label">성우 목소리</span>
          <div className="voice-pills">
            {voices.map((v) => (
              <button
                key={v.id}
                type="button"
                className={`voice-pill ${voice === v.id ? 'active' : ''}`}
                onClick={() => setVoice(v.id)}
                title={v.desc}
              >
                <span className="voice-emoji">{v.gender === '여성' ? '👩‍🎤' : '👨‍🎤'}</span>
                <span>
                  <strong>{v.name}</strong>
                  <em>
                    {v.gender} · {v.id.includes('SunHi') ? '선희' : v.id.includes('InJoon') ? '인준' : '현수'}
                  </em>
                </span>
                {v.badge && <i className="voice-badge">{v.badge}</i>}
              </button>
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
            <>✨ AI 쇼츠 대본·장면·해시태그 생성</>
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
