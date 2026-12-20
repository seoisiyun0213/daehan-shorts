# 🎬 대한쇼츠 스튜디오 (daehan-shorts)

**네이버 블로그 글 하나로 9:16 세로 쇼츠 영상을 완성하는 슈퍼쇼츠 스타일 웹앱**입니다.
블로그 URL만 넣으면 제목·본문·현장 사진을 자동으로 가져와 **AI 대본 → 한국어 AI 성우 → 9:16 MP4 렌더링 → 유튜브 쇼츠 / 인스타그램 릴스 / 네이버 클립용 제목·설명·해시태그**까지 한 화면에서 처리합니다.

- 라이브: Render 배포 시 `https://daehan-shorts.onrender.com` (README 하단 "배포" 참고)
- 저장소: `https://github.com/seoisiyun0213/daehan-shorts`
- Render 무료 서버(512MB RAM)에서도 돌도록 **장면별 순차 인코딩·저메모리 ffmpeg 옵션**으로 설계했습니다.

---

## ✨ 주요 기능

### 1. 네이버 블로그 자동 스크래핑
- 입력: `blog.naver.com/아이디/글번호`, `m.blog.naver.com/아이디`, `PostView.naver?blogId=…&logNo=…`
- 대표 주소만 넣으면 RSS/모바일 페이지에서 **최신 글**을 자동으로 찾습니다.
- 모바일 포스트뷰 HTML을 파싱해 **제목, 본문 텍스트, 고화질 이미지(최대 966px)** 를 추출합니다. (스마트에디터 `se-main-container` / 구 에디터 `#postViewArea` 모두 지원)
- `/api/proxy-image?url=…` 로 네이버 이미지의 Referer/CORS 차단을 우회해 미리보기·렌더링합니다. (네이버 이미지 호스트만 허용)
- 직접 텍스트 입력, 내 사진 업로드(최대 20MB/장)도 지원합니다.

### 2. AI 쇼츠 대본·장면·메타데이터 생성
- Gemini API 사용: `process.env.GEMINI_API_KEY` 또는 화면의 **⚙️ 설정**에 브라우저 키 입력(localStorage 저장 후 요청에 포함).
- **모델 우선순위(최고 모델 1순위 자동 폴백)**: 지정 모델 → `gemini-4-hydrogen` → `gemini-4-helium` → `gemini-helium` → `gemini-4-neon` → `gemini-4-carbon` → `gemini-3.8-flash` → `gemini-3.6-flash` → `gemini-3.5-flash-lite` → `gemini-3.1-flash` → `gemini-3.1-flash-lite` → `gemini-3.0-flash` → `gemini-2.5-flash` → `gemini-2.5-flash-lite` → `gemini-2.0-flash` (미지원 404·할당량 429·5xx 시 다음 모델로)
- **목표 영상 길이 30~60초 선택**: `targetDurationSec`(기본 45)
  - **30초**: 4~5씬 · 씬당 대사 45~65자 (빠르고 임팩트 있게)
  - **45초**: 5~6씬 · 씬당 대사 60~80자
  - **60초**: 7~8씬 · 씬당 대사 65~90자 (사례·핵심 포인트를 충분히 설명)
- **자연스러운 구어체 쇼츠 톤**: 보고서체(`~합니다`·`~되었습니다`) 대신 해요체 구어체, TTS가 어색하게 읽는 괄호·특수문자·이모지·해시태그 제거. `subtitle`은 2줄 이내 핵심 키워드 요약, `narration`은 자막을 그대로 읽지 않고 자연스럽게 풀어 설명.
- 결과: `{scenes:[{title, narration, subtitle(2줄), imageUrl, motion(zoom-in|zoom-out|pan), durationSec}], metadata, provider, model, targetDurationSec, durationProfile}` + **유튜브 쇼츠 / 인스타그램 릴스 / 네이버 클립** 제목·설명·태그·해시태그
- API 키가 없거나 Gemini가 모두 실패해도 **규칙 기반 구어체 기본 대본**으로 바로 영상을 만들 수 있습니다. (같은 30/45/60초 씬 수·글자 수 규칙 적용)

### 2-2. 🎨 v1.3.0 슈퍼쇼츠 연출 풀업그레이드 (템플릿 4종 · 플랫폼 세이프존 · 자동 비율 · 강조 · 예능 보조자막 · MP3 업로드)
- **비주얼 템플릿 4종** (`templateId`) — 미리보기(React)와 FFmpeg MP4(libass ASS)에 **같은 레이아웃 좌표**로 동일 반영:
  - `modern-shorts` **모던 쇼츠형**: 상단 그라데이션 훅 배너 + 반투명 글래스 자막 박스 + 모션 줌 (포인트 컬러 골드 `#FFD54A`)
  - `news-info` **뉴스/정보형**: 상단 빨간 ‘속보’ 바 + 짙은 네이비 고대비 하단 자막 바 + 민트 정보 태그 (민트 `#34E6C0`)
  - `variety-pop` **예능/리액션형**: 상단 핑크 뱃지(오늘의 꿀팁) + 노란 말풍선 예능 보조자막 + 통통 튀는 팝 자막 (핫핑크 `#FF4D8D`)
  - `clean-card` **깔끔 카드형**: 둥근 카드 프레임 여백 레이아웃(DAEHAN SHORTS · 01/05 라벨) + 미니멀 자막 (민트 `#3DE8C5`)
- **자동 단어 강조 (`highlightWords`)**: AI(Gemini)와 규칙 fallback 모두 씬마다 핵심 키워드·숫자 1~3개를 추출·지정(미리보기에서 수동 편집 가능). ASS 인라인 override로 템플릿별 포인트 컬러 + 굵게 렌더링.
- **‘1초 만에 꽂히는’ 쇼츠 카피 자막**: 대본을 그대로 잘라낸 문장이 아니라 `"점검 1순위, 비상통화장치!"`, `"이 부품만 갈면 끝!"`, `"원인은 모듈 노후화!"` 같은 2줄 균형 카피로 생성(Gemini 프롬프트 + 규칙 fallback 모두). 대본(narration)도 요약·보고서투를 없애고 현장 전문가가 말로 설명하듯 자연스러운 구어체로 다듬음.
- **AI 예능 보조자막 (`auxSubtitle`, `auxEnabled`)**: `"💡 핵심 포인트!"`, `"⚠️ 이거 놓치면 손해"`, `"🔥 실제 해결 사례"` 같은 이모지+짧은 문구를 AI가 자동 생성, 사용자가 수정·ON/OFF. 템플릿별 스타일(글래스 알약 / 민트 태그 / 노란 말풍선 / 미니 라인)로 미리보기+MP4에 렌더링. 이모지 깨짐 방지를 위해 **NotoEmoji**(SIL OFL) 폰트를 함께 번들.
- **자동 BGM 매칭 (`recommendedBgm`)**: 블로그 글 톤을 긴급·수리정보 → `bright`, 일상·꿀팁 → `calm`, 신뢰·홍보 → `cinematic` 으로 판별해 `bgmId`·`bgmVolume`·이유를 추천하고 대본 생성 시 자동 선택(이후 자유롭게 변경 가능).
- **아웃트로 고정 문구**: 마지막 씬 대본·자막에 `"자세한 정보는 고정댓글이나 블로그에서 확인해 보세요!"`가 기본 포함. `includeOutro:false` 토글 또는 `outroText` 커스텀 문구 지원, 장면 편집에서 직접 수정 가능.
- **자동 비율 맞춤 (`aspectMode: 'auto' | 'blur-fit' | 'cover-zoom'`)**: `auto`는 9:16(0.51~0.63)에 아주 가까운 사진만 꽉 채우고, **가로·정사각·3:4 등 비율이 조금이라도 다른 사진은 전부 `blur-fit`**(어둡게 블러 처리한 9:16 배경 위에 원본 비율을 유지한 채 잘림 없이 배치 + 부드러운 줌). 장면별로 `fitMode`(자동 / 블러 맞춤(안 잘림) / 꽉 채움) 개별 전환 가능.
- **플랫폼별 최적화 (`targetPlatform: 'youtube' | 'instagram' | 'naver'`)**: 플랫폼 UI가 가리는 세이프존(유튜브 상단 8%·하단 22%·우측 12% / 인스타 상단 12%·하단 30%·우측 15% / 네이버 상단 9%·하단 20%·우측 10%)에 맞춰 배너·보조자막·메인 자막 Y좌표를 자동 조정(미리보기에 **세이프존 가이드 토글**). 권장 길이(유튜브/네이버 ~60초, 인스타 ~45초) 초과 시 안내 배지 표시.
- **MP3/WAV 성우·오디오 직접 업로드 (`POST /api/upload-audio`)**: Speechma 등에서 직접 뽑은 MP3·WAV를 장면별로 올려 성우 음성을 교체. 길이를 자동 측정해 장면 길이를 싱크합니다.

### 3. ✨ Gemini AI 성우 + ⚡ 기본 무료 한국어 AI 성우 TTS (11명 · 미리듣기)
- **✨ Gemini AI 성우 (8명, `provider: "gemini"`)**: 서버 `GEMINI_API_KEY`로 Google Gemini TTS(스튜디오급 자연스러운 한국어 음성)를 사용합니다. 실제 Gemini TTS로 한국어 샘플을 합성해 발음·전달력을 확인한 서울 표준어 스튜디오 성우 8명:
  - 여성: **하은** `ko-kr-commercial-12`(밝고 경쾌한 쇼츠 추천), **지민** `ko-kr-podcaster-1`(또렷한 아나운서형), **서윤** `ko-kr-storyteller-4`(따뜻한 스토리텔링), **유나** `ko-kr-training-3`(활기찬 친근형)
  - 남성: **민준** `ko-kr-storyteller-8`(밝고 경쾌한 청년), **도윤** `ko-kr-podcaster-8`(신뢰감 있는 정보형), **재민** `ko-kr-commercial-10`(따뜻하고 편안한 20대), **성훈** `ko-kr-training-4`(중저음 신뢰형)
  - **모델 우선순위**: `gemini-3.8-flash-tts`(Interactions API + `speech_metadata.style`로 "밝고 또렷하고 친근한 한국어 쇼츠 크리에이터" 톤 지시) → `gemini-3.8-flash-lite-tts` → `gemini-3.1-flash-tts-preview` → `gemini-2.5-flash-preview-tts` (미지원·429·실패 시 다음 모델로 자동 폴백). 구형 모델은 한국어 라이브러리 음성을 30개 기본(prebuilt) 음성(`Kore`/`Puck`/`Charon`)으로 자동 매핑합니다.
  - Gemini가 돌려주는 WAV(`audio/wav`) / raw L16 PCM(`audio/l16; rate=24000; channels=1`)을 `ffmpeg-static`으로 **MP3(`-ar 24000 -ac 1 -b:a 128k`)**로 변환해 기존 미리듣기·씬 길이 측정·MP4 렌더링과 100% 호환됩니다.
  - Gemini 실패·한도 초과 시 같은 성별의 기본 무료 성우(**선희**/ **인준**)로 자동 폴백합니다.
- **⚡ 기본 무료 성우 (3명, `provider: "msedge-tts"`, 키 없이 바로 사용)**: 한국어 전용 `ko-KR-SunHiNeural`(선희·여성·추천), `ko-KR-InJoonNeural`(인준·남성), `ko-KR-HyunsuMultilingualNeural`(현수·남성). 한국어 억양이 섞이던 영어 멀티링구얼 5명(아바·엠마·앤드루·브라이언·윌리엄)은 목록에서 제거하고, 예전 저장값은 선희·인준으로 연결합니다.
- **🔊 미리듣기**: `GET /api/tts/voices` 목록 + `POST /api/tts/preview` 로 짧은 샘플 대사("안녕하세요, 오늘 꼭 알아두셔야 할 핵심 포인트만 쏙쏙 정리해 드릴게요!")를 바로 재생 (모든 성우 카드에 동일한 미리듣기 버튼)
- UI(2단계): **✨ Gemini AI 성우**와 **⚡ 기본 무료 성우** 그룹을 구분해 표시하고, Gemini 키가 실제로 적용됐으면 기본 성우가 ✨ Gemini AI 성우(하은)가 됩니다.
- Edge TTS 실패 시 **Google TTS** 자동 폴백, 실제 MP3 길이를 측정해 장면 길이·자막을 자동 싱크합니다.
- 기본 무료 성우 검증: `node tools/verify-voices.mjs` (한국어 전용 3명 msedge-tts MP3 > 1KB 생성 확인)

### 4. 슈퍼쇼츠 스타일 9:16 스튜디오 편집기 & MP4 렌더링
- 모던 다크 스튜디오 UI: 블로그 URL → AI 대본 → 씬별 대사·자막·사진·목소리·움직임 편집 → **9:16 실시간 미리보기(모션·자막·성우 음성·BGM)** → 렌더링
- `POST /api/render-video` → 비동기 작업 → 완성된 **실제 MP4 다운로드**
  - 720×1280 (9:16), 30fps, H.264 + AAC
  - 장면별 줌인/줌아웃/패닝 모션 (`zoompan`)
  - 한글 자막 번인 — **Noto Sans KR** 번들 폰트 + libass(ASS 자막)로 깨짐 없음
  - 성우 음성 씬별 싱크 + 내장 BGM 3종(직접 합성, 저작권 걱정 없음)
  - 저메모리: 장면별 순차 인코딩 + `-preset ultrafast -threads 2 -crf 24`

### 5. 유튜브·인스타·네이버 내보내기 패널
- **YouTube Shorts**: Google OAuth(`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `YOUTUBE_REDIRECT_URI`) 설정 시 **비공개/일부공개/공개/예약** 바로 업로드. 미설정 시에도 제목·설명·태그 원클릭 복사 + YouTube Studio 업로드 창 열기 + MP4 다운로드.
- **Instagram Reels**: 캡션·해시태그 복사 + MP4 다운로드 + 인스타그램 열기. (공식 Graph API는 비즈니스/크리에이터 계정 + Facebook 페이지 + Meta 앱 심사 필요)
- **Naver Clip**: 제목·설명·해시태그(클립은 최대 5개) 복사 + MP4 다운로드 + 클립 크리에이터 웹(`clipcreators.naver.com/web`) 열기. (공개 업로드 API 없음)

---

## 🧱 기술 스택

- **서버**: Node.js 20+ / Express 4 (ESM)
- **프론트**: React 18 + Vite 5 (단일 페이지, 외부 CDN 없이 동작)
- **미디어**: `ffmpeg-static`(ffmpeg 7 정적 빌드, libx264·libass·zoompan 포함), `music-metadata`(길이 측정), `msedge-tts`, `cheerio`
- **배포**: Render Web Service (무료 플랜) / `render.yaml` 포함

```
daehan-shorts/
├─ server/
│  ├─ index.js              # Express 앱·API 라우트·정적 서빙
│  └─ lib/
│     ├─ scraper.js         # 네이버 블로그 스크래퍼 + 이미지 프록시 fetch
│     ├─ gemini.js          # AI 대본 생성(모델 폴백) + 규칙 기반 기본 대본
│     ├─ tts.js             # msedge-tts + Google TTS 폴백 + 길이 측정
│     ├─ style.js           # v1.3.0 연출 엔진(템플릿 4종·세이프존 레이아웃·ASS 자막 빌더·자동 비율)
│     ├─ renderer.js        # ffmpeg 렌더 파이프라인(작업 큐·진행률 · blur-fit·clean-card)
│     ├─ youtube.js         # YouTube OAuth + Data API v3 업로드
│     ├─ store.js           # 임시 파일 저장소(TTL 자동 정리)
│     └─ errors.js
├─ client/
│  ├─ index.html
│  └─ src/
│     ├─ App.jsx            # 전체 상태·흐름
│     ├─ api.js             # fetch 래퍼·유틸
│     ├─ styles.css         # 다크 스튜디오 테마
│     └─ components/        # SourcePanel, StylePanel, SceneList, PreviewPlayer, RenderPanel, ExportPanel, SettingsModal
├─ assets/
│  ├─ fonts/NotoSansKR-Bold.ttf   # 한글 자막용 폰트(SIL OFL)
│  ├─ fonts/NotoEmoji-Regular.ttf # 예능 보조자막 이모지 폰트(Noto Emoji, SIL OFL)
│  └─ bgm/                        # 내장 BGM 3종(tools/generate-bgm.py 로 합성)
├─ tests/run-all.mjs        # 백엔드 통합 테스트 53개
├─ tools/verify-voices.mjs  # 등록 성우 전수 msedge-tts MP3 검증
├─ tools/generate-bgm.py    # BGM 합성 스크립트
├─ render.yaml
└─ package.json
```

---

## 🚀 로컬 실행

```bash
npm install
npm run build     # client/dist 생성
npm start         # http://localhost:3000
```

개발 모드(선택):

```bash
npm run dev:server   # API 서버 :3000
npm run dev          # Vite 개발서버 :5173 ( /api 프록시 )
```

### 환경변수 (모두 선택)

| 변수 | 설명 |
| --- | --- |
| `GEMINI_API_KEY` | 서버 공용 Gemini API 키. AI 대본과 ✨ Gemini AI 성우 TTS에 사용(없으면 브라우저 키 입력 또는 기본 대본·기본 무료 성우로 자동 대체) |
| `GEMINI_TTS_MODELS` | Gemini TTS 모델 순서 재정의(쉼표 구분). 기본: `gemini-3.8-flash-tts,gemini-3.8-flash-lite-tts,gemini-3.1-flash-tts-preview,gemini-2.5-flash-preview-tts` |
| `GEMINI_MODELS` | 모델 순서 재정의(쉼표 구분). 기본은 최고 모델 우선: `gemini-4-hydrogen,gemini-4-helium,gemini-helium,gemini-4-neon,gemini-4-carbon,gemini-3.8-flash,gemini-3.6-flash,gemini-3.5-flash-lite,gemini-3.1-flash,gemini-3.1-flash-lite,gemini-3.0-flash,gemini-2.5-flash,gemini-2.5-flash-lite,gemini-2.0-flash` |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | YouTube 업로드용 Google OAuth 클라이언트 |
| `YOUTUBE_REDIRECT_URI` | 기본값 `${PUBLIC_URL}/api/youtube/callback` (Google Cloud Console에 동일하게 등록) |
| `PUBLIC_URL` | 배포 도메인 (예: `https://daehan-shorts.onrender.com`) |
| `DATA_DIR` | 임시 파일 저장 경로 (기본: OS tmpdir) |
| `FFMPEG_PATH` | 시스템 ffmpeg를 쓰고 싶을 때 경로 지정 (기본: `ffmpeg-static`) |
| `PORT` | 서버 포트 (Render가 자동 지정, 기본 3000) |

---

## 🔌 API 요약

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| GET | `/healthz` | 헬스 체크 (200 `{ok:true,…}`) |
| GET | `/api/config` | 버전·성우·목표 길이·Gemini 모델 우선순위·BGM·YouTube 설정 상태 + v1.3 `templates`(4) · `platforms`(3 세이프존) · `aspectModes` · `outroPhrase` · `layouts`(4×3 px 좌표) |
| GET | `/api/tts/voices` | 성우 목록(✨ Gemini 8 + ⚡ 기본 무료 3 · 성별·톤 설명·provider·미리듣기 문구) |
| POST | `/api/scrape-blog` | `{url}` → `{title, text, images:[{url,proxyUrl}], url, …}` |
| GET | `/api/proxy-image?url=` | 네이버 이미지 프록시 |
| POST | `/api/upload-image` | `{dataUrl}` → `{url:'/api/files/…'}` |
| POST | `/api/upload-audio` | `{dataUrl}` (MP3/WAV, ≤20MB) → `{audioId,audioUrl,durationSec,mime,size,name}` — 길이 자동 측정 |
| POST | `/api/generate-script` | `{text,title,images,url,geminiApiKey?,model?,targetDurationSec?,templateId?,targetPlatform?,aspectMode?,includeOutro?,outroText?}` → `{scenes:[{…,subtitle,highlightWords,auxSubtitle,auxEnabled,fitMode}],metadata,recommendedBgm,outro,templateId,targetPlatform,platformInfo,durationProfile,warning}` |
| POST | `/api/tts` | `{text,voice}` → `{audioId,audioUrl,durationSec,provider,model,voice,requestedVoice,fallback,warning}` |
| POST | `/api/tts/preview` | `{voice}` → 성우 미리듣기 샘플 `{audioId,audioUrl,durationSec,voice,requestedVoice,voiceName,provider,fallback,previewText,cached}` |
| GET | `/api/audio/:id` | TTS MP3 |
| POST | `/api/render-video` | `{scenes:[{title,narration,subtitle,auxSubtitle?,auxEnabled?,highlightWords?,fitMode?,imageUrl,motion,durationSec,audioId?}],voice,bgm,bgmVolume,templateId?,targetPlatform?,aspectMode?,bannerText?}` → 202 `{jobId,status}` (`?wait=1` 이면 동기 대기). 결과에 `templateId,targetPlatform,aspectMode,aspects:[{index,mode,width,height}]` 포함 |
| GET | `/api/render-video/:jobId` | 진행률·상태·결과 |
| GET | `/api/render-video/:jobId/download` | 완성 MP4 다운로드 (`?inline=1` 재생용) |
| GET | `/api/bgm/:id` | 내장 BGM 미리듣기 |
| GET | `/api/youtube/status` · `/auth-url` · `/callback` | YouTube OAuth |
| POST | `/api/youtube/upload` | `{jobId,title,description,tags,privacyStatus,publishAt?}` → `{videoId,url}` |

---

## ✅ 검증

### 백엔드 통합 테스트 — `npm test`

실제 네트워크로 아래를 끝까지 검증합니다(53개 전부 통과):

- 실제 네이버 블로그(`https://m.blog.naver.com/elevator119_`) → 최신 글 스크래핑(제목·본문·사진 8장) + 이미지 프록시 200
- 로컬 사진 업로드/조회, 잘못된 입력 400/415 처리
- AI 대본: 키 없는 기본 대본 5씬 + 메타데이터, **모의 Gemini 서버로 모델 폴백(최고 모델 404 → 2.5-flash 429 → 2.5-flash-lite 200)** 검증, 모델 우선순위(gemini-4-hydrogen 1순위)
- **30/45/60초 목표 대본**: 로컬 대본 씬 수(4~5 / 5~6 / 7~8)·씬당 글자 수(45~65 / 60~80 / 65~90)·구어체 종결·2줄 자막 확인 + Gemini 프롬프트 지침(구어체·60초·7~8개·65~90자) 확인
- 한국어 TTS: 선희(여)·인준(남) MP3 생성 + ffprobe 길이와 API 길이 일치(±0.4초)
- **성우 목록·미리듣기**: `GET /api/tts/voices` 11명(✨ Gemini 8 + ⚡ 기본 무료 3, 영어 멀티링구얼 제외) + `POST /api/tts/preview` MP3(>1KB)·캐시 + 11명 전수 미리듣기(키 미설정 시 Gemini 성우는 같은 성별 기본 성우로 폴백)
- **✨ Gemini TTS (모의 Gemini 서버)**: 3.8 Flash 429 → 3.8 Flash-Lite(WAV/raw L16 PCM) 자동 폴백 + **PCM→MP3(24kHz·모노·128k)** `ffprobe` 확인, `speech_metadata.style` 쇼츠 스타일 지시 전달, 구형 3.1 모델 `generateContent` 경로 + 라이브러리 음성→prebuilt(`Kore`/`Puck`) 매핑, Gemini 전체 실패 시 자동 Edge TTS(선희/인준) 폴백
- **MP4 렌더링**: 5씬(56.8초) 실제 파일 생성 → `ffprobe`로 **h264 720×1280 30fps + aac**, 길이 일치, 다운로드 200 확인 (BGM 포함)
- **v1.3.0 연출**: `/api/config` 템플릿 4종·플랫폼 3종 세이프존·레이아웃 검증, 로컬/Gemini 대본의 `highlightWords`(자막 내 존재)·`auxSubtitle`·아웃트로 고정 문구(기본 포함 / `includeOutro:false` 제외 / 커스텀 문구)·자동 BGM 매칭(bright/calm/cinematic)·Gemini 프롬프트 v1.3 지침, WAV/MP3 업로드 길이 측정(+415/400 오류), `buildSceneAss` 4개 템플릿 강조 색상·보조자막 ON/OFF·특수문자 안전·세이프존 좌표 일치, `resolveAspectMode(auto)`(가로·정사각·3:4 → `blur-fit`, 9:16 → `cover-zoom`), 가로·3:4·세로 사진 혼합 + 업로드 오디오 MP4 렌더(`aspects:["blur-fit","cover-zoom","blur-fit"]`)·`ffprobe` 검증, `clean-card` 템플릿 MP4 렌더
- YouTube 미설정 안내(400), BGM 스트림 200

```bash
npm test
# 테스트 산출물: tests/out/test-shorts.mp4, tts-sample.mp3, proxy-image-sample.jpg …
```

### 프론트엔드 + 헤드리스 브라우저(Playwright/Chromium)

- `npm run build` 성공 (Vite 5, ~190KB JS)
- 실제 Chromium 헤드리스 E2E 15단계 통과 (v1.3.0):
  - 연출 스타일 패널: 템플릿 4종 카드 · 플랫폼 3종(유튜브 쇼츠 / 인스타 릴스 / 네이버 클립) 버튼
  - 가로(1280×720)·세로(720×1280)·3:4(720×960) 사진 업로드 → AI 대본 5씬 생성 · 자동 BGM 추천(`bright`) 자동 선택
  - 템플릿 4종 전환(배너·보조자막·자막 박스·강조 색상) · 플랫폼 3종 전환 시 자막 Y좌표 자동 이동 · 세이프존 가이드 토글
  - 자동 비율: 가로·3:4 → `blur-fit`(object-fit: contain + 블러 배경) / 세로 → `cover-zoom` · 장면별 사진 맞춤 전환
  - 강조 단어 수동 편집 · 예능 보조자막 수정/ON·OFF 즉시 반영 · WAV 업로드(1.6초)로 장면 음성 교체
  - MP4 렌더·다운로드 → `ffprobe` **h264 720×1280 + aac** · `aspects:["blur-fit","cover-zoom","blur-fit","blur-fit","cover-zoom"]`
- **콘솔 오류 0건 · 페이지 오류 0건 · 실패 요청 0건**

---

## ☁️ Render 배포

1. Render 대시보드 → **New → Web Service** → **Public Git repository** 에 `https://github.com/seoisiyun0213/daehan-shorts` 입력 (또는 GitHub 연동)
2. 설정
   - Runtime: Node / Branch: `main` / Region: Singapore(또는 원하는 지역)
   - Build Command: `npm install && npm run build`
   - Start Command: `npm start`
   - Plan: Free
   - Health Check Path: `/healthz`
3. 환경변수(선택): `GEMINI_API_KEY`(무료 AI Studio 키), `GOOGLE_CLIENT_ID`·`GOOGLE_CLIENT_SECRET`·`YOUTUBE_REDIRECT_URI`·`PUBLIC_URL`(YouTube 업로드용)
4. 배포 완료 후 `https://<서비스>.onrender.com/healthz` → `200 {"ok":true,...}` 확인

> Render 무료 인스턴스는 15분간 요청이 없으면 잠들고 첫 요청 시 깨어나는 데 시간이 걸립니다. 임시 파일(업로드 사진·TTS·완성 영상)은 인스턴스 로컬 디스크에 최대 6시간 보관됩니다.

### YouTube OAuth 설정 방법 (선택)
1. Google Cloud Console → 프로젝트 생성 → **YouTube Data API v3** 사용 설정
2. **OAuth 동의 화면**(External, 테스트 사용자에 본인 계정 추가) → **사용자 인증 정보 → OAuth 클라이언트 ID(웹 애플리케이션)**
3. 승인된 리디렉션 URI에 `https://<서비스>.onrender.com/api/youtube/callback` 등록
4. Render 환경변수에 Client ID/Secret/Redirect URI 입력 → 앱의 5번 패널에서 **YouTube 계정 연결** → 업로드
5. 주의: Google OAuth 앱이 아직 심사 전이면 업로드 영상이 **비공개로만** 생성될 수 있습니다. 이 경우 YouTube Studio에서 직접 공개로 전환하면 됩니다.

---

## 📌 플랫폼 제약 안내 (앱 내에도 표시됨)

- **YouTube Shorts**: 반드시 세로(9:16)·3분 이하. OAuth 설정 시 앱에서 직접 업로드, 미설정 시 복사 + Studio 업로드.
- **Instagram Reels**: 공식 API(Instagram Graph API)는 Business/Creator 계정 + Facebook Page 연결 + Meta 앱 심사가 필요해 개인 계정 자동 업로드는 지원하지 않습니다. MP4 다운로드 + 캡션 복사 후 인스타 앱/웹에서 릴스로 올립니다.
- **네이버 클립**: 공개 업로드 API가 없습니다. MP4 다운로드 + 제목·설명 복사 후 [클립 크리에이터 웹](https://clipcreators.naver.com/web)에서 업로드합니다. 해시태그는 최대 5개, PC 웹은 최대 7시간까지 업로드 가능합니다.

## 📄 라이선스·출처

- 한글 자막 폰트: **Noto Sans KR** (SIL Open Font License 1.1) — `assets/fonts/NotoSansKR-Bold.ttf`
- 내장 BGM 3종: `tools/generate-bgm.py` 로 직접 합성한 자체 음원(저작권 제약 없음)
- `ffmpeg-static`: ffmpeg 정적 빌드(GPL/LGPL 조건은 ffmpeg 라이선스를 따름)
