# 변경 기록 (Changelog)

[Keep a Changelog](https://keepachangelog.com/ko/1.1.0/) 형식을 따르며 [유의적 버전](https://semver.org/lang/ko/)을 사용합니다.

## [0.3.0] — 2026-12-05

### 변경

- 설정 패널 아키텍처 변경 (DECISIONS D21): 자체 렌더링 패널을 제거하고 내장 `/settings` 패널의 레지스트리 데이터(라벨·설명·옵션)만 메모리에서 교체합니다. 미리보기·편집기·플러그인 페이지 등 내장 기능이 전부 유지됩니다. 탭·푸터 크롬과 환경 변수 노트 접미사는 영어로 남습니다.

### 추가

- 설정 패널 섹션 이름 한국어 병기 (DECISIONS D22): `ui.group`과 정렬 테이블 `TAB_GROUPS`를 함께 교체해 섹션 헤딩을 `테마 (Theme)` 같은 한국어 병기형으로 표시합니다(63개, 영어 괄호 병기로 섹션 정체성 보존). 탭 이름·제목·푸터는 영어로 남습니다.

- 설정 패널 경고 문구 한국어 패치 (DECISIONS D24): `ui.warning`도 라벨·설명과 같은 디스크립터 교체로 패치하고 `/ko off` 시 복원합니다. 19.4.4 기준 대상은 `externalThinking` 1건입니다.

- 자동완성/멘션 정적 문자열 exact 7건 추가 (DECISIONS D24): `GitHub pull request`, `GitHub issue`, `Current message`, `current branch`, `branch`, `tag`, `peer session`.

### 수정

- README의 일회성 로드 안내를 바로잡음: `-e`와 수동 심링크는 슬래시 메뉴 번역만 적용됩니다. 설정 패널까지 적용하려면 두 진입점을 함께 로드해야 합니다.
- 멘션 팔레트 번역 수정: `trySyncMentionCompletion`·`getMentionSuggestions`·`trySyncModelMentionCompletion`·`getForceFileSuggestions`와 picker row의 `detail`·`facts`·`badges`까지 번역합니다(`@`, `^`, `#<N>`).
- 19.4.4 옵션·설명 보정: `providers.fetch`, `tts`/`speech` 음성과 속도, `snapcompact.shape`, `disassembler.backend`, `worktree.onExit`, `tools.approvalMode`, `tui.autoGraph`, `tui.titleSpinner`, `tui.maxFps`, `task.isolation.enabled`, `task.enableLsp`, `task.maxEffort`, `mnemopi.llmMode`, `providers.cacheRetention`, `compaction.thresholdPercent`, `secrets.enabled`, `tools.intentTracing`, `browser.freezeOnTurnEnd`, `autoResume`, `generate_image.enabled`를 19.4.4에 맞춤.
- 외부 사고 경고 문구를 명사형으로 정리.

### 제거

- 공장 초기화 기능 제거 (DECISIONS D25): `/ko factoryreset`과 `src/ko/factory-reset.ts`를 삭제했습니다. `/ko`는 toggle·on·off·status·reload만 제공합니다.

## [0.2.0] — 2026-12-05

PR #1 아이디어 반영 릴리스. 기준: **omp v19.4.4**.

### 변경

- omp 19.4.4 슬래시 메뉴 exact 번역 3건 추가: 예약 프롬프트 취소(schedule), 학습된 스킬 삭제(skills), prewalk restart 설명. 19.4.4 서브커맨드 전수 감사에서 이 3건만 누락이었다.
- 설정 패널: `ui.options` 없이 `enumValues`만 있는 enum 설정 20개를 서브메뉴로 편집 가능하도록 옵션 합성. 기존에는 텍스트 편집으로 열렸다.
- 설정 패널 모듈 lazy 로드 격리: 진입점이 패널 모듈을 동적 임포트로만 참조한다. 향후 호스트 모듈 경로가 제거돼도 슬래시 메뉴 번역은 유지되고 패널만 사용 불가로 떨어진다.

## [0.1.6] — 2026-12-05

omp 19.4.4 대응 수정. 기준: **omp v19.4.4**.

### 수정

- omp 19.4.3에서 확장 로드 실패 수정: 제거된 호스트 설정 모듈 임포트로 `PiTuiImportError`가 발생해 확장 전체가 로드되지 않던 문제 해소.

### 변경

- 한국어 설정 패널 복원 (DECISIONS D17): 호스트 설정 컴포넌트를 확장 모듈로 임포트할 수 없어 호스트 설정 레지스트리 위에서 자체 렌더링하는 `ExtensionRows` 패널로 재구현. 플러그인 페이지와 테마·상태줄 미리보기는 제공하지 않음.
- 설정 번역 121개 추가 (19.4.4 신규 설정), 낡은 번역 15개 제거. ko-data 총 518개.
- 19.4.3 신규 슬래시 메뉴 문구 번역 추가 (exact 27개, labels 2개, statePatterns 2개).
- 설정 패널 공장 초기화 기능 추가 (DECISIONS D18): `R` 키 공장 초기화(Enter 2회 확인, 전체 레지스트리 설정 unset과 데이터 파일 삭제, 완료 시 omp 종료)와 텍스트 편집 빈 값 제출 시 항목별 unset. 설치된 플러그인과 프로젝트 설정·환경 변수는 유지됩니다.

## [0.1.5] — 2026-10-16

검색·문서 메타데이터 보강 릴리즈. 기준: **omp v18.11.1**.

### 문서

- README에 "한글화되지 않는 영역" 표 추가: 상태 공지·웰컴/팁·호스트 화면 등 API 경계와 이유를 명시(미번역 버그로 오해 방지).

### 변경

- npm 검색 노출용 키워드 보강(translation, language-pack, korean-language, tui, cli), GitHub 저장소 토픽 추가.

## [0.1.4] — 2026-10-16

커버리지 재감사 릴리즈. 기준: **omp v18.11.1**.

### 수정

- `/effort` 드롭다운 현재값이 `Moderate reasoning (~8k tokens) (현재)`처럼 베이스가 영어로 남던 문제 수정 (접미사 치환이 베이스를 번역하지 않던 버그).
- 런타임 메타데이터 잔여 문자열 `Inherit session default` 번역 추가.

### 문서

- D8 보강: 상태 공지(StatusNotice)·웰컴 팁(빌드 타임 번들)·`setFooter`/`setHeader` no-op 확인, 슬래시 메뉴·인자 완성 215개 전수 커버 재감사 기록.

## [0.1.3] — 2026-10-16

설정 패널 옵션 한국어 전수화 릴리즈. 기준: **omp v18.11.1**.

### 변경

- **옵션 설명 한국어화**: 설정 상세 메뉴의 옵션별 설명 전수 번역. 1차 343개(호스트 `ui.options`)에 이어, 상수 참조·동적 옵션(압축 방식 순서, 서비스 티어 5종, 사고 수준, 스폰별 최대 Effort, tiny 모델 장치·dtype, STT 제출 트리거, 이미지 URL 백엔드 50종)의 설명과 누락 라벨까지 마무리.
- **원값 병기**: 상세 메뉴 라벨과 목록 값 셀을 슬래시 메뉴와 같은 `한국어(원값)` 형식으로 표기(예: `로컬(local)`, `기본(default)`). 설정 파일·문서에 쓰는 원값을 화면에서 바로 확인 가능.
- **메뉴 안내 한국어화**: 멀티셀렉트·텍스트 입력 안내(클릭 토글·드래그 재정렬·저장·필드 비우면 해제 등) 번역 보강.

### 문서

- README 스크린샷(VHS) 최신 UI로 재캡처: 원값 병기, 제공자·메모리 용어 반영. DECISIONS D11 보완.

## [0.1.2] — 2026-10-16

한국어 문체·표기 전수 정리 릴리즈. 기준: **omp v18.11.1**.

### 변경

- **한국어 문체·용어 통일 (D15)**: 코드·로케일 문자열 전수 정리. provider 표기를 `제공자`로 통일(47곳), 합쇼체·해요체 제거(알림·검증 문구 6곳), em-dash 제거(30곳 → `;` `:` `()` `→`), 번역투 수정(계획 너지 → 계획 유도 등).
- **설정 패널 표기**: Memory 탭 `기억` → `메모리`, 서비스 티어 라벨을 `OpenAI 서비스 티어` 형태로, ask 타임아웃 `0` 옵션을 `끔`으로(설명과 일치).
- **문서 한국어 단일 (D14)**: README·SECURITY 영어 절 제거. 문서 5종 AI 티 윤문(em-dash·연결어미 쉼표·본문 볼드 정리).

### 추가

- **AGENTS.md**: 에이전트용 저장소 지침(명령·구조·번역 규칙·릴리스 절차).
- **DECISIONS.md**: D13 npm 검증·로컬 링크 유지, D14 한국어 단일, D15 문체·표기 기준 기록.

## [0.1.1] — 2026-10-16

첫 npm 배포 릴리즈. 기준: **omp v18.11.1**.

### 추가

- **npm 배포**: 한 줄 설치 `omp install omp-i18n-ko`. 신규 패키지의 OIDC 첫 게시는 npm이 지원하지 않아 0.1.0은 수동 게시로 이름을 선점했고 0.1.1부터는 전부 GitHub Actions가 자동 게시합니다.
- **GitHub Actions 릴리스 파이프라인**: `v*` 태그 푸시 → npm **Trusted Publishing(OIDC)** 게시 + provenance 자동 생성 (`.github/workflows/publish.yml`). 테스트 CI 워크플로(`.github/workflows/test.yml`) 추가.

### 변경

- README 설치 안내: npm 설치를 1차 경로로, git clone은 개발판 설치로 재정리.

## [0.1.0] — 2026-10-16

첫 공개 릴리즈. 기준: **omp v18.11.1**.

### 추가

- **슬래시 커맨드(`/`) 메뉴 한국어화**: 커맨드 설명·인자 자동완성·동적 상태 문자열과 작업 표시문(`생각 중…`)까지 번역 (exact 224 / labels 27 / state 42 / statePatterns 9 / textPatterns 3).
- **설정 패널 한국어화**: 내장 `SettingsSelectorComponent`를 공식 `ui.custom` 오버레이로 띄워 제목·탭·섹션명·푸터·검색 배너와 전 탭 설정 라벨·설명·옵션 412개를 한국어로 표시. `/settings` 입력 시 자동으로 한국어 패널이 열립니다.
- **`/ko` 커맨드**: `toggle` / `on` / `off` / `status` / `reload` / `settings` (기본값 켜짐).
- **한 줄 설치**: omp 공식 `omp install`(플러그인 링크) 지원: `git clone … && omp install …`.
- **문서**: README 한국어/영어, 스크린샷(실제 omp TUI 캡처), DECISIONS.md, CHANGELOG.md, SECURITY.md.

### 안전

- 모든 확장 경로(로드·핸들러·번역 함수)를 `try/catch`로 격리. 실패 시 영어 원문 폴백, CLI는 영향받지 않음.
- `translations.json`·`ko-data` 로드 실패 시 이전 번역 유지, 재시작 시 영어 폴백.
- 확장 제거(`omp plugin uninstall omp-i18n-ko`) 시 흔적 없음.
- 실행 식별자(커맨드명·모델 id·MCP/SSH/LSP 등)는 항상 영어 유지.
