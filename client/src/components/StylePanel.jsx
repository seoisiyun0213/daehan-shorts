import { formatSec } from '../api.js';

const FALLBACK_TEMPLATES = [
  { id: 'modern-shorts', name: '모던 쇼츠형', emoji: '✨', desc: '상단 그라데이션 훅 배너 + 반투명 글래스 자막 박스 + 모션 줌' },
  { id: 'news-info', name: '뉴스/정보형', emoji: '📰', desc: '상단 속보 컬러 바 + 깔끔한 고대비 하단 자막 바' },
  { id: 'variety-pop', name: '예능/리액션형', emoji: '🎉', desc: '상단 컬러 뱃지 + 말풍선 팝 컬러 보조자막 + 통통 튀는 강조' },
  { id: 'clean-card', name: '깔끔 카드형', emoji: '🃏', desc: '둥근 카드 프레임 여백 레이아웃 + 미니멀 자막' },
];
const FALLBACK_PLATFORMS = [
  { id: 'youtube', name: '유튜브 쇼츠', emoji: '▶️', recommendedSec: 60, recommendedLabel: '~60초 권장', safe: { top: 0.08, bottom: 0.22, right: 0.12, left: 0.04 } },
  { id: 'instagram', name: '인스타 릴스', emoji: '📸', recommendedSec: 45, recommendedLabel: '~45초 권장', safe: { top: 0.12, bottom: 0.3, right: 0.15, left: 0.04 } },
  { id: 'naver', name: '네이버 클립', emoji: '🟢', recommendedSec: 60, recommendedLabel: '~60초 권장', safe: { top: 0.09, bottom: 0.2, right: 0.1, left: 0.04 } },
];
const FALLBACK_ASPECT_MODES = [
  { id: 'auto', name: '자동 맞춤 (추천)', desc: '비율이 9:16과 조금이라도 다르면 잘림 없는 블러 배경 피팅' },
  { id: 'blur-fit', name: '블러 맞춤 (안 잘림)', desc: '어둡게 블러 처리한 9:16 배경 위에 원본 사진을 비율 유지로 배치' },
  { id: 'cover-zoom', name: '꽉 채움 (Ken Burns)', desc: '9:16 화면을 가득 채우며 줌·팬 모션' },
];

export default function StylePanel({
  templates,
  platforms,
  aspectModes,
  outroPhrase,
  templateId,
  setTemplateId,
  targetPlatform,
  setTargetPlatform,
  aspectMode,
  setAspectMode,
  includeOutro,
  setIncludeOutro,
  showSafeZone,
  setShowSafeZone,
  totalDuration,
  scenesCount,
  recommendedBgm,
}) {
  const tplList = templates?.length ? templates : FALLBACK_TEMPLATES;
  const platList = platforms?.length ? platforms : FALLBACK_PLATFORMS;
  const aspectList = aspectModes?.length ? aspectModes : FALLBACK_ASPECT_MODES;
  const plat = platList.find((p) => p.id === targetPlatform) || platList[0];
  const over = scenesCount > 0 && Number(totalDuration) > plat.recommendedSec;
  const pct = (v) => Math.round((v || 0) * 100);

  return (
    <section className="card style-panel">
      <div className="card-head">
        <div className="step-badge step-badge-preview">🎨</div>
        <div className="grow">
          <h2>연출 스타일 · 플랫폼 최적화</h2>
          <p>템플릿과 플랫폼을 고르면 미리보기와 MP4 자막·배너·보조자막이 같은 세이프존 좌표로 자동 조정돼요.</p>
        </div>
      </div>

      <div className="style-block">
        <span className="field-label">
          🎨 비주얼 템플릿 <em>4종 · 미리보기와 MP4 렌더링에 동일하게 반영</em>
        </span>
        <div className="template-grid">
          {tplList.map((t) => (
            <button
              key={t.id}
              type="button"
              data-template={t.id}
              aria-pressed={templateId === t.id}
              className={`template-card ${templateId === t.id ? 'active' : ''}`}
              onClick={() => setTemplateId(t.id)}
            >
              <div className={`tpl-swatch tpl-swatch-${t.id}`} aria-hidden="true">
                <i className="sw-banner" />
                <i className="sw-aux" />
                <i className="sw-sub" />
                <i className="sw-card" />
              </div>
              <div className="template-info">
                <strong>
                  {t.emoji} {t.name}
                </strong>
                <span>{t.desc}</span>
              </div>
              {templateId === t.id && <span className="tpl-check">✓</span>}
            </button>
          ))}
        </div>
      </div>

      <div className="style-block">
        <span className="field-label">
          📱 타깃 플랫폼 <em>좋아요·댓글·제목 UI를 피하는 세이프존 자동 적용</em>
        </span>
        <div className="platform-row">
          {platList.map((p) => (
            <button
              key={p.id}
              type="button"
              data-platform={p.id}
              aria-pressed={targetPlatform === p.id}
              className={`platform-btn ${targetPlatform === p.id ? 'active' : ''}`}
              onClick={() => setTargetPlatform(p.id)}
            >
              <strong>
                {p.emoji} {p.name}
              </strong>
              <span>{p.recommendedLabel}</span>
            </button>
          ))}
        </div>
        <div className={`platform-note ${over ? 'platform-note-warn' : ''}`} data-platform-note>
          {scenesCount > 0 ? (
            over ? (
              <>
                ⚠️ 현재 {formatSec(totalDuration)} · {plat.name}은 {plat.recommendedLabel} — 약 {Math.ceil(totalDuration - plat.recommendedSec)}초 줄여 보세요.
              </>
            ) : (
              <>
                ✅ 현재 {formatSec(totalDuration)} · {plat.name} 권장({plat.recommendedLabel})에 딱 맞아요.
              </>
            )
          ) : (
            <>
              {plat.name}은 {plat.recommendedLabel} · 세이프존: 상단 {pct(plat.safe.top)}% · 하단 {pct(plat.safe.bottom)}% · 우측 {pct(plat.safe.right)}%
            </>
          )}
        </div>
      </div>

      <div className="style-options-row">
        <label className="mini-field grow">
          <span>
            🖼 사진 자동 비율 맞춤 <em>9:16과 비율이 다르면 잘리지 않게 블러 배경으로 피팅</em>
          </span>
          <select className="input input-sm" value={aspectMode} onChange={(e) => setAspectMode(e.target.value)} data-aspect-mode>
            {aspectList.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <div className="style-toggles">
          <label className="toggle-chip">
            <input type="checkbox" checked={includeOutro} onChange={(e) => setIncludeOutro(e.target.checked)} data-outro-toggle />
            <span>🎬 아웃트로 고정 문구 포함</span>
          </label>
          <label className="toggle-chip">
            <input type="checkbox" checked={showSafeZone} onChange={(e) => setShowSafeZone(e.target.checked)} data-safezone-toggle />
            <span>📐 세이프존 가이드 표시</span>
          </label>
        </div>
      </div>
      <div className="hint">
        💡 아웃트로 문구: “{outroPhrase || '자세한 정보는 고정댓글이나 블로그에서 확인해 보세요!'}” — AI 대본 생성 시 마지막 장면에 자동으로 들어가고, 장면 편집에서 자유롭게 고칠 수 있어요. 장면별 사진 맞춤은 장면 편집의 ‘사진 맞춤’에서도 바꿀 수 있어요.
      </div>
      {recommendedBgm && (
        <div className="style-bgm-note">
          🎵 AI 추천 BGM: <strong>{recommendedBgm.label}</strong> ·{' '}
          {({ none: '없음', calm: '잔잔한 감성', bright: '밝고 경쾌한', cinematic: '시네마틱' }[recommendedBgm.bgmId] || recommendedBgm.bgmId)} (볼륨{' '}
          {Math.round((Number(recommendedBgm.bgmVolume) || 0.12) * 100)}%) — {recommendedBgm.reason}
        </div>
      )}
    </section>
  );
}
