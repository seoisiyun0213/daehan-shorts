import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, copyText, newId, readFileAsDataUrl } from './api.js';
import SourcePanel from './components/SourcePanel.jsx';
import SceneList from './components/SceneList.jsx';
import PreviewPlayer from './components/PreviewPlayer.jsx';
import RenderPanel from './components/RenderPanel.jsx';
import ExportPanel from './components/ExportPanel.jsx';
import SettingsModal from './components/SettingsModal.jsx';
import StylePanel from './components/StylePanel.jsx';

const LS_KEY = 'daehan-shorts:geminiKey';
const LS_MODEL = 'daehan-shorts:geminiModel';
const LS_VOICE = 'daehan-shorts:voice';
const LS_TARGET = 'daehan-shorts:targetDuration';
const LS_TEMPLATE = 'daehan-shorts:templateId';
const LS_PLATFORM = 'daehan-shorts:targetPlatform';
const LS_ASPECT = 'daehan-shorts:aspectMode';
const LS_OUTRO = 'daehan-shorts:includeOutro';
const LS_SAFEZONE = 'daehan-shorts:showSafeZone';

const FALLBACK_VOICES = [
  { id: 'gemini-ko-kr-commercial-12', provider: 'gemini', group: 'gemini', name: '하은', gender: '여성', desc: '발랄한 쇼츠 크리에이터 · 밝고 경쾌한 20대 여성 톤', badge: '추천' },
  { id: 'gemini-ko-kr-podcaster-1', provider: 'gemini', group: 'gemini', name: '지민', gender: '여성', desc: '또렷한 아나운서형 여성 · 정보 전달에 신뢰감 있어요' },
  { id: 'gemini-ko-kr-storyteller-4', provider: 'gemini', group: 'gemini', name: '서윤', gender: '여성', desc: '따뜻한 스토리텔링 여성 · 차분하고 감성적인 톤' },
  { id: 'gemini-ko-kr-training-3', provider: 'gemini', group: 'gemini', name: '유나', gender: '여성', desc: '에너지 넘치는 친근한 여성 · 활기찬 설명 톤' },
  { id: 'gemini-ko-kr-storyteller-8', provider: 'gemini', group: 'gemini', name: '민준', gender: '남성', desc: '밝고 경쾌한 30대 남성 · 친근한 쇼츠 톤' },
  { id: 'gemini-ko-kr-podcaster-8', provider: 'gemini', group: 'gemini', name: '도윤', gender: '남성', desc: '신뢰감 있는 정보형 남성 · 또렷하고 편안한 톤' },
  { id: 'gemini-ko-kr-commercial-10', provider: 'gemini', group: 'gemini', name: '재민', gender: '남성', desc: '따뜻한 20대 남성 · 부드럽고 편안한 톤' },
  { id: 'gemini-ko-kr-training-4', provider: 'gemini', group: 'gemini', name: '성훈', gender: '남성', desc: '중저음 신뢰형 남성 · 차분한 설명 톤' },
  { id: 'ko-KR-SunHiNeural', provider: 'msedge-tts', group: 'edge', name: '선희', gender: '여성', desc: '밝고 또렷한 여성 · 시선을 끄는 훅에 잘 어울려요', badge: '추천' },
  { id: 'ko-KR-InJoonNeural', provider: 'msedge-tts', group: 'edge', name: '인준', gender: '남성', desc: '신뢰감 있는 뉴스 남성 · 현장·설명형 콘텐츠에 좋아요' },
  { id: 'ko-KR-HyunsuMultilingualNeural', provider: 'msedge-tts', group: 'edge', name: '현수', gender: '남성', desc: '차분한 설명형 남성 · 정보 전달에 안정적이에요' },
];

export default function App() {
  const [config, setConfig] = useState(null);
  const [showSettings, setShowSettings] = useState(false);
  const [geminiKey, setGeminiKey] = useState(() => localStorage.getItem(LS_KEY) || '');
  const [geminiModel, setGeminiModel] = useState(() => localStorage.getItem(LS_MODEL) || '');
  const [voice, setVoice] = useState(() => localStorage.getItem(LS_VOICE) || '');
  const [targetDuration, setTargetDurationState] = useState(() => {
    const saved = Number(localStorage.getItem(LS_TARGET));
    return Number.isFinite(saved) && saved >= 30 && saved <= 60 ? Math.round(saved) : 45;
  });
  // v1.3.0 연출 스타일 · 플랫폼 최적화
  const [templateId, setTemplateIdState] = useState(() => localStorage.getItem(LS_TEMPLATE) || 'modern-shorts');
  const [targetPlatform, setTargetPlatformState] = useState(() => localStorage.getItem(LS_PLATFORM) || 'youtube');
  const [aspectMode, setAspectModeState] = useState(() => localStorage.getItem(LS_ASPECT) || 'auto');
  const [includeOutro, setIncludeOutroState] = useState(() => localStorage.getItem(LS_OUTRO) !== '0');
  const [showSafeZone, setShowSafeZone] = useState(() => localStorage.getItem(LS_SAFEZONE) === '1');
  const [recommendedBgm, setRecommendedBgm] = useState(null);
  const [previewVoiceId, setPreviewVoiceId] = useState(null); // 지금 재생 중인 성우
  const [previewLoadingId, setPreviewLoadingId] = useState(null); // 미리듣기 합성 중인 성우
  const previewAudioRef = useRef(null);
  const previewCacheRef = useRef(new Map());
  const [bgm, setBgm] = useState('none');
  const [bgmVolume, setBgmVolume] = useState(0.12);

  // 1. 원본 글
  const [blogUrl, setBlogUrl] = useState('https://m.blog.naver.com/elevator119_');
  const [source, setSource] = useState({ title: '', text: '', images: [], url: '' });
  const [scrapeLoading, setScrapeLoading] = useState(false);
  const [scrapeError, setScrapeError] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);

  // 2~3. 대본 & 장면
  const [scriptLoading, setScriptLoading] = useState(false);
  const [scriptWarning, setScriptWarning] = useState('');
  const [scriptProvider, setScriptProvider] = useState('');
  const [projectTitle, setProjectTitle] = useState('');
  const [scenes, setScenes] = useState([]);
  const [metadata, setMetadata] = useState(null);
  const [ttsBusy, setTtsBusy] = useState({}); // sceneId -> bool
  const [ttsAllProgress, setTtsAllProgress] = useState('');

  // 미리보기
  const [currentScene, setCurrentScene] = useState(0);
  const [playing, setPlaying] = useState(false);

  // 4. 렌더링
  const [renderJob, setRenderJob] = useState(null);
  const [rendering, setRendering] = useState(false);
  const [renderError, setRenderError] = useState('');
  const pollToken = useRef(0);

  // 토스트
  const [toast, setToast] = useState(null);
  const showToast = useCallback((msg, type = 'info') => setToast({ msg, type, id: Date.now() }), []);
  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    api('/api/config')
      .then((cfg) => {
        setConfig(cfg);
        const list = cfg.voices?.length ? cfg.voices : FALLBACK_VOICES;
        const stored = localStorage.getItem(LS_VOICE);
        // 저장된 성우가 목록에 없으면(예: 제거된 멀티링구얼 성우) 서버 기본 성우로 바꾼다
        const next = stored && list.some((v) => v.id === stored) ? stored : cfg.defaultVoice || list[0]?.id || 'ko-KR-SunHiNeural';
        setVoice(next);
        if (stored !== next) localStorage.setItem(LS_VOICE, next);
      })
      .catch((err) => showToast(`설정을 불러오지 못했습니다: ${err.message}`, 'error'));
    const params = new URLSearchParams(window.location.search);
    if (params.get('youtube') === 'connected') {
      showToast('YouTube 계정이 연결되었습니다!', 'success');
      window.history.replaceState({}, '', '/');
    } else if (params.get('youtube') === 'error') {
      showToast(`YouTube 연결 실패: ${params.get('message') || '알 수 없는 오류'}`, 'error');
      window.history.replaceState({}, '', '/');
    }
  }, [showToast]);

  const voices = config?.voices?.length ? config.voices : FALLBACK_VOICES;

  const changeVoice = (v) => {
    setVoice(v);
    localStorage.setItem(LS_VOICE, v);
  };

  const changeTargetDuration = useCallback((sec) => {
    const n = Math.max(30, Math.min(60, Math.round(Number(sec) || 45)));
    setTargetDurationState(n);
    localStorage.setItem(LS_TARGET, String(n));
  }, []);

  const changeTemplate = useCallback((id) => {
    setTemplateIdState(id);
    localStorage.setItem(LS_TEMPLATE, id);
  }, []);
  const changePlatform = useCallback((id) => {
    setTargetPlatformState(id);
    localStorage.setItem(LS_PLATFORM, id);
  }, []);
  const changeAspectMode = useCallback((id) => {
    setAspectModeState(id);
    localStorage.setItem(LS_ASPECT, id);
  }, []);
  const changeIncludeOutro = useCallback((v) => {
    setIncludeOutroState(Boolean(v));
    localStorage.setItem(LS_OUTRO, v ? '1' : '0');
  }, []);
  const changeShowSafeZone = useCallback((v) => {
    setShowSafeZone(Boolean(v));
    localStorage.setItem(LS_SAFEZONE, v ? '1' : '0');
  }, []);

  // ── 성우 미리듣기 (POST /api/tts/preview → 짧은 샘플 재생) ─────────────
  const stopPreview = useCallback(() => {
    const a = previewAudioRef.current;
    if (a) {
      try {
        a.pause();
        a.currentTime = 0;
      } catch {
        /* ignore */
      }
    }
    previewAudioRef.current = null;
    setPreviewVoiceId(null);
  }, []);

  const handlePreviewVoice = useCallback(
    async (v) => {
      // 같은 성우를 다시 누르면 정지
      if (previewVoiceId === v.id && previewAudioRef.current) {
        stopPreview();
        return;
      }
      stopPreview();
      setPreviewLoadingId(v.id);
      try {
        let audioUrl = previewCacheRef.current.get(v.id);
        if (!audioUrl) {
          const res = await api('/api/tts/preview', { method: 'POST', body: { voice: v.id } });
          audioUrl = res.audioUrl;
          previewCacheRef.current.set(v.id, audioUrl);
          if (res.warning) showToast(res.warning, 'info');
        }
        const audio = new Audio(audioUrl);
        previewAudioRef.current = audio;
        audio.onended = () => {
          if (previewAudioRef.current === audio) {
            previewAudioRef.current = null;
            setPreviewVoiceId(null);
          }
        };
        audio.onerror = () => {
          if (previewAudioRef.current === audio) {
            previewAudioRef.current = null;
            setPreviewVoiceId(null);
            showToast('미리듣기 재생에 실패했어요.', 'error');
          }
        };
        setPreviewVoiceId(v.id);
        try {
          await audio.play();
        } catch {
          /* 헤드리스·자동재생 제한 환경은 무시하고 재생 시도만 */
        }
      } catch (err) {
        showToast(`미리듣기 실패: ${err.message}`, 'error');
      } finally {
        setPreviewLoadingId(null);
      }
    },
    [previewVoiceId, showToast, stopPreview, voices],
  );

  useEffect(
    () => () => {
      // 언마운트 시 재생 중지
      if (previewAudioRef.current) {
        try {
          previewAudioRef.current.pause();
        } catch {
          /* ignore */
        }
      }
    },
    [],
  );

  const totalDuration = useMemo(
    () => Math.round(scenes.reduce((a, s) => a + (Number(s.durationSec) || 0), 0) * 10) / 10,
    [scenes],
  );

  // ── 1. 블로그 불러오기 ────────────────────────────────────────────────
  async function handleScrape() {
    if (!blogUrl.trim()) {
      setScrapeError('네이버 블로그 주소를 입력해 주세요.');
      return;
    }
    setScrapeLoading(true);
    setScrapeError('');
    try {
      const res = await api('/api/scrape-blog', { method: 'POST', body: { url: blogUrl.trim() } });
      setSource({
        title: res.title || '',
        text: res.text || '',
        images: (res.images || []).map((im) => ({ url: im.url, proxyUrl: im.proxyUrl })),
        url: res.url || '',
      });
      showToast(`블로그 글을 불러왔어요 · 사진 ${res.imageCount}장 · ${res.charCount.toLocaleString()}자`, 'success');
    } catch (err) {
      setScrapeError(err.message);
      showToast(err.message, 'error');
    } finally {
      setScrapeLoading(false);
    }
  }

  async function uploadImageFile(file) {
    if (!file.type.startsWith('image/')) throw new Error('이미지 파일만 올릴 수 있습니다.');
    if (file.size > 20 * 1024 * 1024) throw new Error('사진은 한 장에 20MB 이하만 올릴 수 있습니다.');
    const dataUrl = await readFileAsDataUrl(file);
    const res = await api('/api/upload-image', { method: 'POST', body: { dataUrl, name: file.name } });
    return { url: res.url, name: file.name, uploaded: true };
  }

  async function handleSourceFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    setUploadingImage(true);
    try {
      const added = [];
      for (const f of files.slice(0, 12)) {
        // eslint-disable-next-line no-await-in-loop
        added.push(await uploadImageFile(f));
      }
      setSource((prev) => ({ ...prev, images: [...prev.images, ...added] }));
      showToast(`사진 ${added.length}장을 추가했어요.`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setUploadingImage(false);
    }
  }

  function removeSourceImage(idx) {
    setSource((prev) => ({ ...prev, images: prev.images.filter((_, i) => i !== idx) }));
  }

  // ── 2. AI 대본 생성 ──────────────────────────────────────────────────
  async function handleGenerate() {
    if ((source.text || '').trim().length < 30) {
      showToast('먼저 블로그를 불러오거나 본문을 30자 이상 입력해 주세요.', 'error');
      return;
    }
    setScriptLoading(true);
    setScriptWarning('');
    try {
      const res = await api('/api/generate-script', {
        method: 'POST',
        body: {
          text: source.text,
          title: source.title,
          images: source.images.map((im) => im.url),
          url: source.url,
          geminiApiKey: geminiKey.trim() || undefined,
          model: geminiModel.trim() || undefined,
          targetDurationSec: targetDuration,
          templateId,
          targetPlatform,
          aspectMode,
          includeOutro,
        },
      });
      const nextScenes = (res.scenes || []).map((sc, i) => ({
        id: newId(),
        title: sc.title || `장면 ${i + 1}`,
        narration: sc.narration || '',
        subtitle: sc.subtitle || '',
        imageUrl: sc.imageUrl || '',
        motion: sc.motion || 'zoom-in',
        durationSec: sc.durationSec || 5,
        highlightWords: Array.isArray(sc.highlightWords) ? sc.highlightWords : [],
        auxSubtitle: sc.auxSubtitle || '',
        auxEnabled: sc.auxEnabled !== false,
        fitMode: sc.fitMode || 'auto',
        audioId: null,
        audioUrl: null,
        audioDuration: null,
        audioName: null,
      }));
      setScenes(nextScenes);
      setMetadata(res.metadata || null);
      setProjectTitle(res.title || source.title || '');
      setScriptProvider(res.provider ? `${res.provider}${res.model ? ` · ${res.model}` : ''}` : '');
      setScriptWarning(res.warning || '');
      // 자동 BGM 매칭 — 글의 톤에 맞는 트랙과 볼륨을 자동 적용 (사용자가 이후 자유롭게 변경 가능)
      const rec = res.recommendedBgm || null;
      setRecommendedBgm(rec);
      if (rec && rec.bgmId) {
        setBgm(rec.bgmId);
        setBgmVolume(Number(rec.bgmVolume) || 0.12);
      }
      setCurrentScene(0);
      setPlaying(false);
      setRenderJob(null);
      const bgmNote = rec?.bgmId && rec.bgmId !== 'none' ? ` · BGM 자동 추천(${({ calm: '잔잔한 감성', bright: '밝고 경쾌한', cinematic: '시네마틱' }[rec.bgmId] || rec.bgmId)})` : '';
      showToast(
        res.provider === 'gemini'
          ? `AI가 ${nextScenes.length}개 장면(${targetDuration}초 목표) 대본을 만들었어요!${bgmNote}`
          : `기본 대본 ${nextScenes.length}개 장면(${targetDuration}초 목표)을 만들었어요.${bgmNote}`,
        'success',
      );
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setScriptLoading(false);
    }
  }

  // ── 3. 장면 편집 ─────────────────────────────────────────────────────
  function updateScene(id, patch) {
    setScenes((prev) => prev.map((sc) => (sc.id === id ? { ...sc, ...patch } : sc)));
  }

  function moveScene(idx, dir) {
    setScenes((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  }

  function removeScene(idx) {
    setScenes((prev) => prev.filter((_, i) => i !== idx));
    setCurrentScene((c) => Math.max(0, Math.min(c, scenes.length - 2)));
  }

  function addScene() {
    const imgs = source.images;
    const img = imgs.length ? imgs[scenes.length % imgs.length].url : '';
    setScenes((prev) => [
      ...prev,
      {
        id: newId(),
        title: `장면 ${prev.length + 1}`,
        narration: '',
        subtitle: '',
        imageUrl: img,
        motion: ['zoom-in', 'zoom-out', 'pan'][prev.length % 3],
        durationSec: 5,
        highlightWords: [],
        auxSubtitle: '',
        auxEnabled: true,
        fitMode: 'auto',
        audioId: null,
        audioUrl: null,
        audioDuration: null,
        audioName: null,
      },
    ]);
  }

  function duplicateScene(idx) {
    setScenes((prev) => {
      const sc = prev[idx];
      if (!sc) return prev;
      const copy = { ...sc, id: newId(), audioId: null, audioUrl: null, audioDuration: null, audioName: null, title: `${sc.title} (복사)` };
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      return next;
    });
  }

  async function handleSceneImage(idx, file) {
    try {
      const up = await uploadImageFile(file);
      setScenes((prev) => prev.map((sc, i) => (i === idx ? { ...sc, imageUrl: up.url } : sc)));
      showToast('장면 사진을 바꿨어요.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleSceneAudio(idx, file) {
    try {
      if (!file) return;
      if (!/^audio\//.test(file.type || '') && !/\.(mp3|wav)$/i.test(file.name || '')) {
        throw new Error('MP3·WAV 오디오 파일만 업로드할 수 있습니다.');
      }
      if (file.size > 20 * 1024 * 1024) throw new Error('오디오 파일은 20MB 이하로 올려 주세요.');
      const dataUrl = await readFileAsDataUrl(file);
      const res = await api('/api/upload-audio', { method: 'POST', body: { dataUrl, name: file.name } });
      setScenes((prev) =>
        prev.map((sc, i) => {
          if (i !== idx) return sc;
          const synced = Math.round(Math.max(Number(sc.durationSec) || 0, (res.durationSec || 0) + 0.45) * 10) / 10;
          return {
            ...sc,
            audioId: res.audioId,
            audioUrl: res.audioUrl,
            audioDuration: res.durationSec,
            audioName: res.name || file.name,
            durationSec: synced,
          };
        }),
      );
      showToast(`🎧 업로드한 오디오(${res.durationSec}초)로 장면 ${idx + 1} 음성을 교체했어요.`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function synthesizeScene(sceneId, { silent = false } = {}) {
    const scene = scenes.find((s) => s.id === sceneId);
    if (!scene) return false;
    if (!scene.narration.trim()) {
      if (!silent) showToast('먼저 성우가 읽을 대사를 입력해 주세요.', 'error');
      return false;
    }
    setTtsBusy((b) => ({ ...b, [sceneId]: true }));
    try {
      const res = await api('/api/tts', { method: 'POST', body: { text: scene.narration, voice } });
      setScenes((prev) =>
        prev.map((sc) => {
          if (sc.id !== sceneId) return sc;
          const synced = Math.round(Math.max(Number(sc.durationSec) || 0, (res.durationSec || 0) + 0.45) * 10) / 10;
          return { ...sc, audioId: res.audioId, audioUrl: res.audioUrl, audioDuration: res.durationSec, audioName: null, durationSec: synced };
        }),
      );
      const engine =
        res.provider === 'gemini'
          ? `✨ Gemini${res.model ? ` ${res.model.replace(/^gemini-/, '')}` : ''}`
          : res.provider === 'google-tts'
            ? 'Google TTS 대체'
            : res.fallback
              ? '기본 무료 성우 대체'
              : '';
      if (!silent) showToast(`🎙 성우 음성 완성 (${res.durationSec}초)${engine ? ` · ${engine}` : ''}`, res.warning ? 'info' : 'success');
      return true;
    } catch (err) {
      if (!silent) showToast(err.message, 'error');
      return false;
    } finally {
      setTtsBusy((b) => {
        const next = { ...b };
        delete next[sceneId];
        return next;
      });
    }
  }

  async function handleTtsAll() {
    const targets = scenes.filter((s) => s.narration.trim() && !s.audioId);
    if (!targets.length) {
      showToast(scenes.some((s) => s.narration.trim()) ? '모든 장면에 성우 음성이 이미 입혀져 있어요.' : '먼저 대본을 만들어 주세요.', 'info');
      return;
    }
    for (let i = 0; i < targets.length; i += 1) {
      setTtsAllProgress(`성우 녹음 ${i + 1}/${targets.length}…`);
      // eslint-disable-next-line no-await-in-loop
      await synthesizeScene(targets[i].id, { silent: true });
    }
    setTtsAllProgress('');
    showToast(`${targets.length}개 장면 성우 녹음을 마쳤어요!`, 'success');
  }

  // ── 4. MP4 렌더링 ────────────────────────────────────────────────────
  async function handleRender() {
    if (!scenes.length) {
      showToast('먼저 AI 대본을 생성해 주세요.', 'error');
      return;
    }
    if (!scenes.some((s) => s.subtitle.trim() || s.narration.trim())) {
      showToast('자막이나 대사가 있는 장면이 필요합니다.', 'error');
      return;
    }
    setRendering(true);
    setRenderError('');
    setPlaying(false);
    const token = Date.now();
    pollToken.current = token;
    try {
      const payload = {
        scenes: scenes.map((sc) => ({
          title: sc.title,
          narration: sc.narration,
          subtitle: sc.subtitle,
          auxSubtitle: sc.auxSubtitle || '',
          auxEnabled: sc.auxEnabled !== false,
          highlightWords: Array.isArray(sc.highlightWords) ? sc.highlightWords : [],
          fitMode: sc.fitMode || 'auto',
          imageUrl: sc.imageUrl,
          motion: sc.motion,
          durationSec: Number(sc.durationSec) || 5,
          audioId: sc.audioId || undefined,
        })),
        voice,
        bgm,
        bgmVolume,
        templateId,
        targetPlatform,
        aspectMode,
        bannerText: projectTitle || '',
      };
      const job = await api('/api/render-video', { method: 'POST', body: payload });
      setRenderJob(job);
      // 완료될 때까지 상태 확인
      for (let i = 0; i < 300; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        await new Promise((r) => setTimeout(r, 1500));
        if (pollToken.current !== token) return;
        try {
          // eslint-disable-next-line no-await-in-loop
          const j = await api(`/api/render-video/${job.jobId}`);
          setRenderJob((prev) => (prev?.jobId === j.jobId ? { ...prev, ...j, stamp: Date.now() } : prev));
          if (j.status === 'done') {
            setRendering(false);
            showToast('🎬 MP4 쇼츠 영상이 완성됐어요!', 'success');
            return;
          }
          if (j.status === 'error') {
            setRendering(false);
            setRenderError(j.error || '렌더링에 실패했습니다.');
            showToast(`렌더링 실패: ${j.error || ''}`, 'error');
            return;
          }
        } catch {
          /* 일시 오류는 계속 확인 */
        }
      }
      setRendering(false);
      setRenderError('렌더링 시간이 너무 오래 걸립니다. 다시 시도해 주세요.');
    } catch (err) {
      setRendering(false);
      setRenderError(err.message);
      showToast(err.message, 'error');
    }
  }

  const handleCopy = async (text, label = '복사했어요') => {
    const ok = await copyText(text);
    showToast(ok ? `📋 ${label}` : '복사에 실패했어요. 직접 선택해 복사해 주세요.', ok ? 'success' : 'error');
  };

  const geminiActive = Boolean(geminiKey.trim() || config?.geminiConfigured);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <div className="brand-logo" aria-hidden="true">
            🎬
          </div>
          <div>
            <div className="brand-title">대한쇼츠 스튜디오</div>
            <div className="brand-sub">DAEHAN SHORTS STUDIO · 블로그 한 줄로 9:16 쇼츠 완성</div>
          </div>
        </div>
        <div className="topbar-right">
          <span className={`pill ${geminiActive ? 'pill-ok' : 'pill-off'}`}>✨ Gemini {geminiActive ? '연결됨' : '키 미설정'}</span>
          <span className={`pill ${config?.youtube?.configured ? 'pill-ok' : 'pill-off'}`}>▶ YouTube {config?.youtube?.configured ? 'OAuth 설정됨' : '직접 업로드 모드'}</span>
          <button type="button" className="btn btn-ghost" onClick={() => setShowSettings(true)}>
            ⚙️ 설정
          </button>
        </div>
      </header>

      <main className="layout">
        <div className="col-left">
          <SourcePanel
            blogUrl={blogUrl}
            setBlogUrl={setBlogUrl}
            onScrape={handleScrape}
            scrapeLoading={scrapeLoading}
            scrapeError={scrapeError}
            source={source}
            setSource={setSource}
            onFiles={handleSourceFiles}
            uploadingImage={uploadingImage}
            onRemoveImage={removeSourceImage}
            onGenerate={handleGenerate}
            scriptLoading={scriptLoading}
            scriptWarning={scriptWarning}
            scriptProvider={scriptProvider}
            scriptReady={scenes.length > 0}
            voices={voices}
            voice={voice}
            setVoice={changeVoice}
            targetDuration={targetDuration}
            setTargetDuration={changeTargetDuration}
            onPreviewVoice={handlePreviewVoice}
            previewVoiceId={previewVoiceId}
            previewLoadingId={previewLoadingId}
            geminiActive={geminiActive}
            onOpenSettings={() => setShowSettings(true)}
          />

          <StylePanel
            templates={config?.templates}
            platforms={config?.platforms}
            aspectModes={config?.aspectModes}
            outroPhrase={config?.outroPhrase}
            templateId={templateId}
            setTemplateId={changeTemplate}
            targetPlatform={targetPlatform}
            setTargetPlatform={changePlatform}
            aspectMode={aspectMode}
            setAspectMode={changeAspectMode}
            includeOutro={includeOutro}
            setIncludeOutro={changeIncludeOutro}
            showSafeZone={showSafeZone}
            setShowSafeZone={changeShowSafeZone}
            totalDuration={totalDuration}
            scenesCount={scenes.length}
            recommendedBgm={recommendedBgm}
          />

          {scenes.length > 0 && (
            <SceneList
              scenes={scenes}
              currentScene={currentScene}
              onSelectScene={(i) => {
                setCurrentScene(i);
              }}
              onUpdate={updateScene}
              onMove={moveScene}
              onRemove={removeScene}
              onDuplicate={duplicateScene}
              onAdd={addScene}
              onSceneImage={handleSceneImage}
              onSceneAudio={handleSceneAudio}
              onTts={synthesizeScene}
              onTtsAll={handleTtsAll}
              ttsBusy={ttsBusy}
              ttsAllProgress={ttsAllProgress}
              totalDuration={totalDuration}
              voice={voice}
              voices={voices}
            />
          )}
        </div>

        <div className="col-right">
          <PreviewPlayer
            scenes={scenes}
            currentScene={currentScene}
            onSceneChange={setCurrentScene}
            playing={playing}
            onPlayingChange={setPlaying}
            bgm={bgm}
            bgmVolume={bgmVolume}
            totalDuration={totalDuration}
            projectTitle={projectTitle}
            templateId={templateId}
            targetPlatform={targetPlatform}
            aspectMode={aspectMode}
            showSafeZone={showSafeZone}
            layouts={config?.layouts}
            templates={config?.templates}
            platforms={config?.platforms}
          />

          <RenderPanel
            scenes={scenes}
            totalDuration={totalDuration}
            bgm={bgm}
            setBgm={setBgm}
            bgmVolume={bgmVolume}
            setBgmVolume={setBgmVolume}
            bgmTracks={config?.bgm || []}
            rendering={rendering}
            renderJob={renderJob}
            renderError={renderError}
            onRender={handleRender}
            onCopy={handleCopy}
            recommendedBgm={recommendedBgm}
            templateId={templateId}
            targetPlatform={targetPlatform}
            aspectMode={aspectMode}
          />

          <ExportPanel
            metadata={metadata}
            setMetadata={setMetadata}
            projectTitle={projectTitle}
            source={source}
            renderJob={renderJob}
            config={config}
            onCopy={handleCopy}
            onOpenSettings={() => setShowSettings(true)}
            showToast={showToast}
          />
        </div>
      </main>

      <footer className="footer">
        대한쇼츠 스튜디오 · 네이버 블로그 → AI 대본 → 한국어 성우 TTS → 9:16 MP4 → 유튜브·인스타·네이버 클립
      </footer>

      {showSettings && (
        <SettingsModal
          geminiKey={geminiKey}
          setGeminiKey={(v) => {
            setGeminiKey(v);
            if (v) localStorage.setItem(LS_KEY, v);
            else localStorage.removeItem(LS_KEY);
          }}
          geminiModel={geminiModel}
          setGeminiModel={(v) => {
            setGeminiModel(v);
            if (v) localStorage.setItem(LS_MODEL, v);
            else localStorage.removeItem(LS_MODEL);
          }}
          serverGeminiConfigured={Boolean(config?.geminiConfigured)}
          voice={voice}
          setVoice={changeVoice}
          voices={voices}
          onClose={() => setShowSettings(false)}
          showToast={showToast}
        />
      )}

      {toast && (
        <div className={`toast toast-${toast.type}`} role="status">
          {toast.msg}
        </div>
      )}
    </div>
  );
}
