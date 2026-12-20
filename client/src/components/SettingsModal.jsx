import { useState } from 'react';

export default function SettingsModal({
  geminiKey,
  setGeminiKey,
  geminiModel,
  setGeminiModel,
  serverGeminiConfigured,
  voice,
  setVoice,
  voices,
  onClose,
  showToast,
}) {
  const [keyDraft, setKeyDraft] = useState(geminiKey || '');
  const [modelDraft, setModelDraft] = useState(geminiModel || '');
  const [showKey, setShowKey] = useState(false);

  const save = () => {
    setGeminiKey(keyDraft.trim());
    setGeminiModel(modelDraft.trim());
    showToast(keyDraft.trim() ? 'Gemini API 키를 이 브라우저에 저장했어요.' : '저장된 Gemini API 키를 지웠어요.', 'success');
    onClose();
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>⚙️ 설정</h2>
          <button type="button" className="icon-btn" onClick={onClose} title="닫기">
            ✕
          </button>
        </div>
        <div className="modal-body">
          <div className="field">
            <span className="field-label">
              Gemini API 키 <em>{serverGeminiConfigured ? '서버에 GEMINI_API_KEY 설정됨' : '브라우저에만 저장돼요'}</em>
            </span>
            <div className="row gap-sm">
              <input
                type={showKey ? 'text' : 'password'}
                className="input grow"
                placeholder="AIza... (비워두면 서버 키 또는 기본 대본 사용)"
                value={keyDraft}
                onChange={(e) => setKeyDraft(e.target.value)}
                autoComplete="off"
              />
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowKey((s) => !s)}>
                {showKey ? '숨기기' : '보기'}
              </button>
            </div>
            <div className="hint">
              무료 키 발급:{' '}
              <a href="https://aistudio.google.com/app/apikey" target="_blank" rel="noreferrer">
                Google AI Studio ↗
              </a>{' '}
              · 키는 이 브라우저(localStorage)에만 저장되고 요청할 때 서버로 전달돼요.
            </div>
          </div>

          <label className="field">
            <span className="field-label">
              Gemini 모델 <em>비워두면 최고 모델 우선 자동 폴백</em>
            </span>
            <input
              type="text"
              className="input"
              placeholder="예: gemini-4-hydrogen (비우면 최신 최상위 모델부터 자동 시도)"
              value={modelDraft}
              onChange={(e) => setModelDraft(e.target.value)}
            />
            <div className="hint">
              비워두면 <strong>gemini-4-hydrogen → gemini-4-helium → gemini-helium → gemini-4-neon → gemini-4-carbon → gemini-3.8-flash → gemini-3.6-flash → gemini-3.5-flash-lite → gemini-3.1-flash → gemini-3.1-flash-lite → gemini-3.0-flash → gemini-2.5-flash → gemini-2.5-flash-lite → gemini-2.0-flash</strong> 순서로, 미지원(404)·할당량 초과(429)·오류 시 다음 모델로 자동으로 내려가며 다시 시도해요. 모델을 하나 지정해도 실패하면 같은 순서로 자동 폴백돼요.
            </div>
          </label>

          <label className="field">
            <span className="field-label">
              기본 성우 목소리 <em>{voices.length}명 · 미리듣기는 2단계 목소리 목록에서</em>
            </span>
            <select className="input" value={voice} onChange={(e) => setVoice(e.target.value)}>
              {voices.some((v) => (v.provider || (v.id.startsWith('gemini-') ? 'gemini' : 'msedge-tts')) === 'gemini') && (
                <optgroup label="✨ Gemini AI 성우 (자연스러운 스튜디오 톤)">
                  {voices
                    .filter((v) => (v.provider || (v.id.startsWith('gemini-') ? 'gemini' : 'msedge-tts')) === 'gemini')
                    .map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} ({v.gender}) — {v.desc}
                      </option>
                    ))}
                </optgroup>
              )}
              <optgroup label="⚡ 기본 무료 성우 (키 없이 바로 사용)">
                {voices
                  .filter((v) => (v.provider || (v.id.startsWith('gemini-') ? 'gemini' : 'msedge-tts')) !== 'gemini')
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} ({v.gender}) — {v.desc}
                    </option>
                  ))}
              </optgroup>
            </select>
          </label>

          <div className="info-box">
            <p>
              <strong>YouTube 자동 업로드(선택)</strong> — Render 환경변수에 <code>GOOGLE_CLIENT_ID</code>, <code>GOOGLE_CLIENT_SECRET</code>,{' '}
              <code>YOUTUBE_REDIRECT_URI</code>를 넣으면 플랫폼 내보내기 패널에서 계정 연결 후 비공개·예약·공개 업로드를 할 수 있어요.
            </p>
            <p>
              <strong>서버 Gemini 키</strong> — <code>GEMINI_API_KEY</code>를 Render 환경변수에 넣으면 방문자 모두가 키 입력 없이 AI 대본과 ✨ Gemini AI 성우를 바로 쓸 수 있어요. (키가 없거나 한도 초과 시 기본 무료 성우로 자동 대체)
            </p>
          </div>
        </div>
        <div className="modal-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            취소
          </button>
          <button type="button" className="btn btn-primary" onClick={save}>
            저장
          </button>
        </div>
      </div>
    </div>
  );
}
