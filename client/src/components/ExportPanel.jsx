import { useEffect, useState } from 'react';
import { api, formatBytes, formatSec } from '../api.js';

const PLATFORM_TABS = [
  { id: 'youtube', label: '▶ YouTube Shorts' },
  { id: 'instagram', label: '📸 Instagram Reels' },
  { id: 'naver', label: '🟢 Naver Clip' },
];

export default function ExportPanel({
  metadata,
  setMetadata,
  projectTitle,
  source,
  renderJob,
  config,
  onCopy,
  onOpenSettings,
  showToast,
}) {
  const [tab, setTab] = useState('youtube');
  const [ytStatus, setYtStatus] = useState(config?.youtube || null);
  const [privacy, setPrivacy] = useState('private');
  const [scheduleAt, setScheduleAt] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadResult, setUploadResult] = useState(null);

  useEffect(() => {
    api('/api/youtube/status')
      .then(setYtStatus)
      .catch(() => {});
  }, []);

  const refreshYtStatus = async () => {
    try {
      const s = await api('/api/youtube/status');
      setYtStatus(s);
      showToast(s.connected ? 'YouTube 계정이 연결되어 있어요.' : 'YouTube 계정이 아직 연결되지 않았어요.', 'info');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const ready = Boolean(renderJob?.downloadUrl && renderJob?.status === 'done');
  const videoReadyHint = ready
    ? `완성 영상: ${formatSec(renderJob.durationSec)} · ${formatBytes(renderJob.sizeBytes)}`
    : '아직 완성된 영상이 없어요. 위에서 "MP4 쇼츠 영상 만들기"를 먼저 눌러 주세요.';

  const meta = metadata || {
    youtube: { title: projectTitle || source?.title || '', description: '', tags: [], hashtags: [] },
    instagram: { caption: '', hashtags: [] },
    naver: { title: projectTitle || source?.title || '', description: '', hashtags: [] },
  };
  const yt = { ...meta.youtube };
  const ig = { ...meta.instagram };
  const nv = { ...meta.naver };

  const patchMeta = (platform, patch) => {
    setMetadata((prev) => ({
      ...(prev || meta),
      [platform]: { ...((prev || meta)[platform] || {}), ...patch },
    }));
  };

  const tagsText = (yt.tags || []).join(', ');
  const ytHashtagsText = (yt.hashtags || []).join(' ');
  const ytFullText = `${yt.title || ''}\n\n${yt.description || ''}\n\n태그: ${tagsText}`;
  const igTagText = (ig.hashtags || []).join(' ');
  const nvTagText = (nv.hashtags || []).slice(0, 5).join(' ');

  const openYouTubeConnect = async () => {
    try {
      const res = await api('/api/youtube/auth-url');
      window.open(res.url, '_blank', 'noopener,noreferrer');
      showToast('새 창에서 Google 로그인으로 YouTube를 연결해 주세요. 끝나면 이 탭으로 돌아오면 돼요.', 'info');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  const handleUpload = async () => {
    if (!ready) {
      showToast('먼저 MP4 영상을 만들어 주세요.', 'error');
      return;
    }
    if (!yt.title?.trim()) {
      showToast('유튜브 제목을 입력해 주세요.', 'error');
      return;
    }
    let publishAt = null;
    if (privacy === 'scheduled') {
      if (!scheduleAt) {
        showToast('예약 공개 시간을 선택해 주세요.', 'error');
        return;
      }
      publishAt = new Date(scheduleAt).toISOString();
    }
    setUploading(true);
    setUploadResult(null);
    try {
      const desc = [yt.description || '', ytHashtagsText].filter(Boolean).join(' ');
      const res = await api('/api/youtube/upload', {
        method: 'POST',
        body: {
          jobId: renderJob.jobId,
          title: yt.title,
          description: desc,
          tags: yt.tags || [],
          privacyStatus: privacy === 'scheduled' ? 'private' : privacy,
          publishAt,
        },
      });
      setUploadResult(res);
      showToast('🚀 YouTube 업로드가 완료됐어요!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setUploading(false);
    }
  };

  const downloadBtn = ready ? (
    <a className="btn btn-primary" href={renderJob.downloadUrl} download>
      ⬇️ MP4 다운로드 ({formatBytes(renderJob.sizeBytes)})
    </a>
  ) : (
    <button type="button" className="btn btn-soft" disabled>
      ⬇️ MP4 다운로드 (영상 먼저 만들기)
    </button>
  );

  return (
    <section className="card">
      <div className="card-head">
        <div className="step-badge step-badge-5">5</div>
        <div className="grow">
          <h2>플랫폼별 내보내기</h2>
          <p>유튜브 쇼츠 · 인스타그램 릴스 · 네이버 클립에 맞춘 제목·설명·해시태그를 복사하거나 바로 업로드하세요.</p>
        </div>
      </div>

      <div className="export-tabs">
        {PLATFORM_TABS.map((t) => (
          <button key={t.id} type="button" className={`export-tab ${tab === t.id ? 'active' : ''}`} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>

      <div className="export-body">
        {tab === 'youtube' && (
          <>
            <div className="export-status-line">
              <span className={`pill ${ready ? 'pill-ok' : 'pill-off'}`}>{videoReadyHint}</span>
            </div>
            <label className="field">
              <span className="field-label">
                유튜브 제목 <em>{[...(yt.title || '')].length}/100</em>
              </span>
              <input type="text" className="input" value={yt.title || ''} onChange={(e) => patchMeta('youtube', { title: e.target.value.slice(0, 100) })} placeholder="예: 강서구 빌라 엘리베이터 비상통화장치 교체 후기 #Shorts" />
            </label>
            <label className="field">
              <span className="field-label">
                설명 <em>{[...(yt.description || '')].length}자</em>
              </span>
              <textarea className="input textarea textarea-sm" rows={5} value={yt.description || ''} onChange={(e) => patchMeta('youtube', { description: e.target.value })} placeholder="영상 설명 + 상담 안내" />
            </label>
            <label className="field">
              <span className="field-label">
                태그 <em>쉼표(,)로 구분</em>
              </span>
              <input
                type="text"
                className="input"
                value={tagsText}
                onChange={(e) => patchMeta('youtube', { tags: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })}
                placeholder="대한승강기, 엘리베이터, 승강기, 비상통화장치"
              />
            </label>

            <div className="copy-grid">
              <button type="button" className="btn btn-soft btn-sm" onClick={() => onCopy(yt.title || '', '제목을 복사했어요')}>
                📋 제목 복사
              </button>
              <button type="button" className="btn btn-soft btn-sm" onClick={() => onCopy(`${yt.description || ''}\n\n${ytHashtagsText}`.trim(), '설명을 복사했어요')}>
                📋 설명 복사
              </button>
              <button type="button" className="btn btn-soft btn-sm" onClick={() => onCopy(tagsText, '태그를 복사했어요')}>
                📋 태그 복사
              </button>
              <button type="button" className="btn btn-soft btn-sm" onClick={() => onCopy(ytFullText, '제목·설명·태그 전체를 복사했어요')}>
                📋 전체 복사
              </button>
            </div>

            <div className="link-row">
              <a className="btn btn-ghost" href="https://www.youtube.com/upload" target="_blank" rel="noreferrer">
                🎬 YouTube Studio 업로드 열기 ↗
              </a>
              {downloadBtn}
            </div>

            <div className="direct-box">
              <div className="direct-head">
                <h3>🚀 앱에서 바로 YouTube 업로드</h3>
                <button type="button" className="btn btn-ghost btn-sm" onClick={refreshYtStatus}>
                  🔄 상태 새로고침
                </button>
              </div>
              {ytStatus?.configured && ytStatus?.connected ? (
                <>
                  <div className="upload-options">
                    <label className="mini-field">
                      <span>공개 설정</span>
                      <select className="input input-sm" value={privacy} onChange={(e) => setPrivacy(e.target.value)}>
                        <option value="private">🔒 비공개</option>
                        <option value="unlisted">🔗 일부공개 (링크만)</option>
                        <option value="public">🌐 공개</option>
                        <option value="scheduled">🕒 예약 공개</option>
                      </select>
                    </label>
                    {privacy === 'scheduled' && (
                      <label className="mini-field">
                        <span>예약 시간</span>
                        <input type="datetime-local" className="input input-sm" value={scheduleAt} onChange={(e) => setScheduleAt(e.target.value)} />
                      </label>
                    )}
                    <button type="button" className="btn btn-primary grow" onClick={handleUpload} disabled={uploading || !ready}>
                      {uploading ? (
                        <>
                          <span className="spinner" /> 업로드 중…
                        </>
                      ) : (
                        <>🚀 YouTube에 업로드</>
                      )}
                    </button>
                  </div>
                  {uploadResult && (
                    <div className="alert alert-ok">
                      ✅ 업로드 완료!{' '}
                      <a href={uploadResult.url} target="_blank" rel="noreferrer">
                        쇼츠 보기 ↗
                      </a>{' '}
                      ·{' '}
                      <a href={uploadResult.studioUrl} target="_blank" rel="noreferrer">
                        Studio에서 관리 ↗
                      </a>
                    </div>
                  )}
                  <div className="hint">
                    Google OAuth 앱이 아직 심사 전(테스트 상태)이면 업로드된 영상이 비공개로만 유지될 수 있어요. 그땐 YouTube Studio에서 직접 공개로 바꿔 주세요.
                  </div>
                </>
              ) : ytStatus?.configured ? (
                <>
                  <button type="button" className="btn btn-primary" onClick={openYouTubeConnect}>
                    🔗 YouTube 계정 연결하기 (Google 로그인)
                  </button>
                  <div className="hint">
                    새 창에서 Google 계정으로 권한을 승인하면 이 앱에서 바로 비공개·예약·공개 업로드를 할 수 있어요. 연결 후 "상태 새로고침"을 눌러 주세요.
                  </div>
                </>
              ) : (
                <div className="info-box">
                  <p>
                    <strong>자동 업로드는 Google OAuth 설정을 넣으면 켜져요.</strong> Render 환경변수에{' '}
                    <code>GOOGLE_CLIENT_ID</code>, <code>GOOGLE_CLIENT_SECRET</code>, <code>YOUTUBE_REDIRECT_URI</code>를 추가하면 이 영역에서
                    바로 비공개·예약·공개 업로드가 가능해요. (Google Cloud Console → YouTube Data API v3 사용 설정 → OAuth 동의 화면)
                  </p>
                  <p>지금은 위의 <strong>제목·설명 복사 → YouTube Studio 업로드 열기 → MP4 다운로드</strong> 순서로 1분이면 올릴 수 있어요.</p>
                </div>
              )}
            </div>
          </>
        )}

        {tab === 'instagram' && (
          <>
            <div className="export-status-line">
              <span className={`pill ${ready ? 'pill-ok' : 'pill-off'}`}>{videoReadyHint}</span>
            </div>
            <label className="field">
              <span className="field-label">
                릴스 캡션 <em>{[...(ig.caption || '')].length}자</em>
              </span>
              <textarea className="input textarea textarea-sm" rows={5} value={ig.caption || ''} onChange={(e) => patchMeta('instagram', { caption: e.target.value })} placeholder="릴스에 올릴 친근한 캡션" />
            </label>
            <label className="field">
              <span className="field-label">
                해시태그 <em>최대 30개까지 가능</em>
              </span>
              <input
                type="text"
                className="input"
                value={igTagText}
                onChange={(e) => patchMeta('instagram', { hashtags: e.target.value.split(/\s+/).map((s) => s.replace(/^#*/, '#')).filter((s) => s.length > 1) })}
                placeholder="#대한승강기 #엘리베이터 #릴스"
              />
            </label>
            <div className="copy-grid">
              <button type="button" className="btn btn-soft btn-sm" onClick={() => onCopy(ig.caption || '', '캡션을 복사했어요')}>
                📋 캡션 복사
              </button>
              <button type="button" className="btn btn-soft btn-sm" onClick={() => onCopy(igTagText, '해시태그를 복사했어요')}>
                📋 해시태그 복사
              </button>
              <button type="button" className="btn btn-soft btn-sm" onClick={() => onCopy(`${ig.caption || ''}\n\n${igTagText}`.trim(), '캡션·해시태그를 복사했어요')}>
                📋 전체 복사
              </button>
            </div>
            <div className="link-row">
              <a className="btn btn-ghost" href="https://www.instagram.com/" target="_blank" rel="noreferrer">
                📸 인스타그램 열기 ↗
              </a>
              {downloadBtn}
            </div>
            <div className="info-box">
              <p>
                <strong>인스타그램 공식 API 안내:</strong> 자동 업로드(Instagram Graph API)는 <strong>비즈니스·크리에이터 계정 + Facebook 페이지 연결 + Meta 앱 심사</strong>가
                있어야 동작해 개인 계정에서는 바로 쓸 수 없어요. 대신 여기서 <strong>MP4 다운로드 → 캡션 복사 → 인스타그램 앱/웹에서 릴스로 업로드</strong>하면 돼요.
              </p>
              <p>올릴 때: 릴스 만들기 → 방금 받은 MP4 선택 → 복사한 캡션 붙여넣기 → 공유.</p>
            </div>
          </>
        )}

        {tab === 'naver' && (
          <>
            <div className="export-status-line">
              <span className={`pill ${ready ? 'pill-ok' : 'pill-off'}`}>{videoReadyHint}</span>
            </div>
            <label className="field">
              <span className="field-label">
                클립 제목 <em>{[...(nv.title || '')].length}/60</em>
              </span>
              <input type="text" className="input" value={nv.title || ''} onChange={(e) => patchMeta('naver', { title: e.target.value.slice(0, 60) })} placeholder="네이버 클립 제목" />
            </label>
            <label className="field">
              <span className="field-label">
                클립 설명 <em>최대 3,000자 · 해시태그는 5개까지</em>
              </span>
              <textarea className="input textarea textarea-sm" rows={5} value={nv.description || ''} onChange={(e) => patchMeta('naver', { description: e.target.value })} placeholder="네이버 클립 설명" />
            </label>
            <label className="field">
              <span className="field-label">
                해시태그 <em>네이버 클립은 최대 5개</em>
              </span>
              <input
                type="text"
                className="input"
                value={nvTagText}
                onChange={(e) =>
                  patchMeta('naver', {
                    hashtags: e.target.value
                      .split(/\s+/)
                      .map((s) => s.replace(/^#*/, '#').replace(/[^#가-힣A-Za-z0-9_]/g, ''))
                      .filter((s) => s.length > 1)
                      .slice(0, 5),
                  })
                }
                placeholder="#대한승강기 #엘리베이터 #승강기"
              />
            </label>
            <div className="copy-grid">
              <button type="button" className="btn btn-soft btn-sm" onClick={() => onCopy(nv.title || '', '제목을 복사했어요')}>
                📋 제목 복사
              </button>
              <button type="button" className="btn btn-soft btn-sm" onClick={() => onCopy(nv.description || '', '설명을 복사했어요')}>
                📋 설명 복사
              </button>
              <button type="button" className="btn btn-soft btn-sm" onClick={() => onCopy(nvTagText, '해시태그를 복사했어요')}>
                📋 해시태그 복사
              </button>
              <button type="button" className="btn btn-soft btn-sm" onClick={() => onCopy(`${nv.description || ''}\n${nvTagText}`.trim(), '설명·해시태그를 복사했어요')}>
                📋 전체 복사
              </button>
            </div>
            <div className="link-row">
              <a className="btn btn-ghost" href="https://clipcreators.naver.com/web" target="_blank" rel="noreferrer">
                🟢 네이버 클립 크리에이터 웹 열기 ↗
              </a>
              {downloadBtn}
            </div>
            <div className="info-box">
              <p>
                <strong>네이버 클립 공식 API 안내:</strong> 네이버 클립은 공개 업로드 API가 없어서 자동 업로드는 지원되지 않아요. 대신{' '}
                <strong>MP4 다운로드 → 클립 크리에이터 웹(clipcreators.naver.com/web) 업로드 → 제목·설명·해시태그 붙여넣기</strong>로 1분이면 등록할 수 있어요.
                (모바일 앱은 1분 30초, PC 웹은 최대 7시간까지 업로드 가능)
              </p>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
