# omp-ko — 결정 기록

omp(oh-my-pi) 한국어 언어팩 프로젝트. 그릴링 완료 (2026-10-16). 프론티어 소진, 구현 진행.

## 확정된 결정

- **D1. 성격**: 개인용 우선, 공개 가능한 구조. repo 초기화·MIT·README를 처음부터 공개 대비로 잡아, 나중에 공개/비공개를 결정 하나로 전환.
- **D2. 메커니즘**: omp 공식 확장 API만 사용. dist 패치·포크 금지.
  - 이유: omp 업데이트가 잦다. 언어팩 때문에 CLI가 깨지면 안 된다.
  - → 설계 제약으로 승격: **"절대 CLI를 깨뜨리지 않는다"**
    - 확장 로드/핸들러의 예외는 격리 (전파 금지)
    - 번역 데이터가 이상하면 기존 번역 유지 (또는 영어 폴백)
    - 확장 제거 시 흔적 없이 원상복구
- **D3. 토글 UX**: `/ko`(토글 / `off` / `status` / `reload`). **기본 ON**.
- **D4. 번역 톤**: 간결체/명사형 전면. ("설정(settings) 메뉴 열기", "계획(plan): 꺼짐")
- **D5. 용어 정책**: 실행 식별자·고유명사(커맨드명, 모델 id, MCP·SSH·LSP 등)는 영어 유지. 일반 UI 용어는 한국어. 애매한 것만 첫 노출 병기.
- **D6. 구현 기반**: 자체 구현. omp 공식 문서·소스(v18.11.1 릴리즈 기준)만 참고. 서드파티 확장(BAISD007 등)은 참고·차용하지 않음 (사용자 지시). v1 유지보수 = 수동 번역 테이블 + `/ko reload`. 영어 스냅샷/드리프트 도구는 v2 후보.
- **D7. 셋업/이름**: 공식 이름 **omp-i18n-ko**. `omp-ko/`를 git repo(MIT)로, `~/.omp/agent/extensions/omp-i18n-ko` 심링크로 실사용. README 한국어 중심 + 공개 대비 영어 절. 확장 라벨 "한국어".

## v1 구현·검증 (2026-10-16)

- 번역 테이블: **exact 224 / labels 27 / state 42 / statePatterns 9 / textPatterns 3** (+ suffix 1). 로컬 18.11.1 `builtin-*.ts`의 TUI `description` 리터럴 **213개 전수 커버(누락 0)**. 나머지 11개는 다른 모듈의 런타임 문구: `/effort` 8개(pi-tui `thinking.ts`), `/compact` 하위 3개(`session/compact-modes.ts`).
- 중요 발견: 커맨드 정의에 `description`(TUI)과 `acpDescription`(RPC/ACP 클라이언트 목록)이 별도로 존재. 우리 범위는 TUI만. `acpDescription`은 번역하지 않음 (`omp --mode rpc --no-ui` 실측으로 교차 확인).
- `/switch`·`/effort`·`/loop` 상세 설명은 테마 키 글리프(⌥P, ⇧⇥ 등)가 포함된 동적 문자열 → `textPatterns`(전체문자열 정규식, 캡처 보존)로 커버.
- 스모크: 스텁 `pi`로 factory 캡처 → 가짜 아이템의 `description`/`nativeDetail`/`state` 번역 확인, `/ko off` 시 영어 원문 복원, `/ko reload` 재로드(224개), 심링크 경로(`tmp/linktest`)에서도 translations.json 로드 확인. 실제 omp는 RPC 모드 부팅 스모크(`ready` + `available_commands` 정상)로 확인. 대화형 `/` 메뉴 최종 확인은 사용자 육안.
- 알려진 미커버(기술 제약): 커맨드 이름, 팁 라인, 웰컴, 내장 상태줄, 호스트 알림, headless(RPC/ACP) 경로, 사용자 커스텀 커맨드·스킬 설명. (설정 패널은 D11에서 공식 API만으로 해결.)

## 팩트

- omp **18.11.1**, bun 설치(`~/.bun/bin/omp`), `~/.omp/agent/` 존재.
- 코어에 네이티브 i18n 없음. 서드파티 선례(중국어)는 존재하나 참고하지 않음 (사용자 지시, 2026-10-16).
- 기준 버전: **omp v18.11.1** (최신 릴리즈, 2026-10-15). 로컬 설치본이 정확히 이 버전.
- 확장 슬롯: `~/.omp/agent/extensions/`, npm(`omp.extensions`), `/marketplace`, `omp -e`.

## 업스트림 트랙 (조사 완료 — 별도 트랙, v1 이후 판단)

- 기술적으로는 S~M (UI 텍스트 전부 TS 인라인, Rust는 UI 무관. `crates/pi-builtins/locale.rs`는 셸 빌트인 로케일용).
- 정치적으로 risky: i18n PR 7건 전부 close(정책 거부는 아니었음: vouch 시대/스테일 정리/자체 철회), 현재 open 2건(#6401 160파일, #7293 95파일, 둘 다 zh). 관문: "in-tree localization에 대한 메인테이너 의사 확인" (리뷰봇 roboomp, #6401).
- 경로: Discord에서 의사 확인 → #6401 인프라에 ko 로케일 기여(작음) 또는 확장용 문자열 override 훅 제안.
- 우리 번역 데이터(용어집+문자열)는 이 트랙에 재활용 가능한 자산.

## 조사 완료 (확장 API + 한글 렌더링)

- 한글 렌더링: 문제 없음. 한글 음절은 UAX#11 기준 폭 2로 정확히 계산 (Bun.stringWidth + 네이티브 xutf, 한글 코퍼스 패리티 테스트 존재). 유일한 변수는 IME 조합 중 호환 자모 폭(터미널별: Ghostty/Orca 2, Warp 1)인데 omp가 터미널 능력 감지 + 오버라이드로 이미 처리 → 추가 대응 불필요. 결정 항목 아님.
- **커버 가능(확장 API):** 슬래시 메뉴 설명, 인자 자동완성, 선택 설명(nativeDetail), 인라인 힌트, 동적 상태문구. + 옵션: `setWorkingMessage`(작업 표시문), `setTitle`, `setStatus`(추가만).
- **커버 불가(기술 제약):** 커맨드 이름 자체, 팁 라인(tips.txt 빌드 타임 번들), 웰컴/설정 마법사, 설정 패널, 내장 상태줄 세그먼트, 호스트 알림 가로채기. 소스로 확인됨.
- 참고: zh 확장이 쓰는 `ctx.ui.requestRender`는 main에 없음(no-op). 토글 반영은 다음 자연 렌더/슬래시-명령 리프레시 시점. 우리 구현도 이 전제로.
- 자체 설계: `exact` / `labels` / `state` 3층 + `statePatterns`·suffix 규칙 (우리 문자열 인벤토리에서 도출). reload는 파일 재읽기(모듈 캐시 우회). package.json에 `"omp": {"extensions": ["./src/index.ts"]}` 매니페스트.
- omp 최신 릴리스 v18.11.1 (2026-10-15). 우리 설치와 동일.

- **D8. 커버리지 확정**: 코어는 슬래시 메뉴 설명, 인자 자동완성, 선택 설명(nativeDetail), 인라인 힌트, 동적 상태문구. 추가: 작업 표시문(`setWorkingMessage`) → "생각 중…". 제외(18.11.1에서 no-op 스텁): `setTitle`, `setStatus`, `setFooter`, `setHeader`. 불가(기술 제약): 커맨드 이름, 팁, 웰컴, 상태줄 내장, 호스트 알림(상태 공지). 설정 패널은 D11에서 해결.
  - 상태 공지 확인 (2026-10-16): `showStatus` 공지(예: `/rewind`의 "No messages to branch from", "Copied to clipboard", 시작 시 "Connected to MCP server: …")는 `StatusNotice` 컴포넌트로 대화 영역에 직접 삽입된다(`showStatus → present`). 확장 이벤트 목록에 공지/상태 훅이 없고 컴포넌트 교체 경로도 없어 가로채기 불가(18.11.1 기준 리터럴 120여 종). 업스트림 로컬라이제이션·문자열 오버라이드 훅 제안의 근거.
  - 팁·웰컴 확인 (2026-10-16): `Tip: …` 웰컴 팁은 pi-tui `prompt/welcome.ts`가 `tips.txt`를 빌드 타임에 번들해 소유한다. 대체 수단 후보인 `setHeader`/`setFooter`는 현재 런타임에서 no-op 스텁이라 바꿀 수 없다.
  - 커버리지 재감사 (2026-10-16): 슬래시 메뉴·인자 완성 리터럴 215개 전수 번역(누락 0). 런타임 완성 설명(thinking 메타데이터)에 `(current)` 접미사 베이스 미번역과 `Inherit session default` 누락이 있어 수정. 그 밖의 호스트 소유: 컴팩션 로더 라벨("Compacting context…", statusContainer 소유), 유휴 "F5 to Retry" 행, 키바인딩 편집기 라벨("Move cursor up" 등). 도구 intent는 모델 생성 텍스트라 번역 대상 아님.
- **D9. 용어집 코어**: 라운드 3 표 그대로. 톤 사례: "설정(settings) 메뉴 열기" / "계획(plan): 꺼짐" / "도구(tools): 12개 활성 / 20개 사용 가능" / "자동 재개" / "생각 중…".
- **D10. 병기 규칙** (사용자 지시, 2026-10-16). 번역문에서 명령/기능을 가리키는 영어 키워드 W를 한국어 K로 옮길 때 **K(W)**로 병기한다. 예: settings → 설정(settings), plan → 계획(plan), goal → 목표(goal), model → 모델(model).
  - 이유: `/` 메뉴에서 한국어 설명만 보고는 원래 어떤 영어 커맨드를 입력해야 하는지 알기 어렵다. 키보드 타이핑 편의.
  - 범위: 기능/명령 키워드(모드·주요 엔티티)에 적용. 일반 동작 낱말(복사·공유·제거 등)과 이미 영어인 식별자(MCP·SSH·OAuth 등)는 병기 대상 아님.
  - 번역문 안에서 첫 등장 1회만 병기. 한 문자열에 서로 다른 명령 키워드가 주제로 나오면 각각 병기 가능.
  - 커맨드 이름 자체(`/settings`)는 omp가 항상 영어로 표시. 우리가 건드리지 않음(추가 정보 병기일 뿐).

- **D11. 설정 패널 한글화** (사용자 지시: "세팅쪽이 가장 중요", 2026-10-16). 호스트의 실제 `SettingsSelectorComponent`(pi-tui)를 공식 확장 API의 `ui.custom` 오버레이로 그대로 띄우고 (a) 레지스트리 설정 데이터(라벨·설명·옵션 라벨)를 한국어로 바꿔 주입, (b) 렌더 결과의 크롬(제목·탭·섹션명·푸터·검색 배너)을 ANSI 인식·폭보존 라인 번역기로 치환한다.
  - 경로: `ui.custom`에서 `SettingsRuntimeContext`를 구현. 레지스트리 `lookup()/all()` + `orderedSettings()` + CONDITIONS(settings-ui.ts 재현) + theme/model 조회. `pi.pi.settings` 스코프 핸들(`layered()` 읽기 / `set()` 쓰기)로 저장·즉시 반영.
  - 재구현·포크 아님: 컴포넌트 클래스는 호스트 모듈 그대로(`@oh-my-pi/pi-tui/overlays/settings-selector`를 동적 import. omp 로더가 호스트 인스턴스로 해석). 어떤 단계든 실패하면 조용히 내장 영어 `/settings`가 동작.
  - native describe 경로 숨김: Proxy로 `describe`/`describeScreen`/`describeSurface`를 가려 ANSI 렌더 경로를 강제 → 라인 번역기가 개입할 여지 확보.
  - `/settings` 리다이렉트: `registerCommand`는 내장 커맨드를 못 덮으므로 공식 `input` 이벤트에서 `text.trim() === "/settings"`이고 (활성 · 모듈 로드 성공 · `mode === "tui"`)일 때만 `{ text: "/ko settings" }`로 재작성. 그 외엔 내장 영문판 그대로.
  - 번역 데이터: `src/ko-data/*.json`의 탭별 412개 설정 + `chrome.json`(제목·탭·섹션명·힌트·패턴). `_` 접두 키는 무시. `/ko reload`가 재읽기(핫 반복).
  - 폭 제약: 한글은 2셀. 치환은 표시 폭을 보존(좁으면 패딩, 넓으면 뒤 공백 흡수, 불가 시 스킵). 설정 라벨·설명에는 `한국어(english)` 병기를 하지 않음(D10 예외: 폭·가독성; 영어 원문은 설정 id로 복구 가능). 옵션 값 라벨은 예외(아래).
  - 옵션 원값 병기 (사용자 지시, 2026-10-16): 상세 선택 메뉴 라벨과 목록 행의 값 셀을 슬래시 메뉴와 같은 `한국어(원값)` 형식으로 병기(예: `로컬(local)`, `끔(off)`). 설정 파일·문서에 쓰는 원값 확인 용도. 라벨이 원값과 같으면 생략(대소문자 무시), `)`로 끝나는 라벨은 한 칸 띄움. 행 값은 렌더 경계에서 행 라벨 + 원값 토큰을 정확 매칭해 치환(폭 보존, 설명문 오탐 방지). 호스트 옵션 설명 전수 한국어화(상수 참조·동적 옵션 포함).
  - 검증: 실렌더 라인 기반 51 테스트 + omp 내부 E2E 프로브(`tmp/panel-probe.ts`). 제목·탭(11개)·사이드바·리스트 그룹 헤더·푸터(기본/검색/섹션 모드)·검색 배너(`N건`)까지 한국어, 영문판과 표시 폭 동일(110/110). 탭이 좁은 폭에서 아이콘만 남는 것은 영문판과 동일한 컴포넌트 반응형 동작.
  - 기준 v18.11.1. 업스트림 업데이트로 모듈 경로·시그니처가 바뀌면 이 기능만 비활성(영어 폴백). CLI는 불변.

- **D12. 배포·설치 방식** (사용자 지시: "한줄 설치 가이드", 2026-10-16). 1차 설치 경로를 omp 공식 `omp install`(플러그인 링크)로 승격. README 한 줄: `git clone https://github.com/allbegray/omp-i18n-ko.git ~/omp-i18n-ko && omp install ~/omp-i18n-ko`.
  - 근거: `omp install <path>`는 `~/.omp/plugins/node_modules/<name>` 심링크 + `omp-plugins.lock.json` 등록을 만들고 확장 로더(`extensions/loader.ts`)가 `getAllPluginExtensionPaths`로 플러그인 `omp.extensions` 매니페스트를 로드한다. 공식 경로, 관리(`omp plugin list/uninstall/enable/disable`)까지 붙는다.
  - 검증: 임시 HOME 3중 부팅(설치=로드됨 · 무설치=미로드 · 기존 심링크=로드됨), `ready`+`available_commands` 카탈로그에 `/ko` 표시, `extension_error` 0, stderr 0줄. 실사용 환경도 심링크 → 플러그인 링크로 마이그레이션 완료.
  - 수동 심링크는 대안으로 문서 유지(구버전 omp용). 동시 사용 금지(중복 로드).
  - npm 배포는 D13에서 진행 (2026-10-16).
  - 문서 자산: README 스크린샷은 실제 omp v18.11.1 TUI를 **VHS**(`brew install vhs`, 테이프 `tmp/shots/*.tape`, 로컬 전용)로 캡처해 `assets/`에 저장. CHANGELOG(Keep a Changelog ko)·SECURITY.md 추가.

- **D13. npm 배포·릴리스 자동화** (사용자 지시: "npmjs 같은곳에 배포", "github workflow로 배포", 2026-10-16). 1차 설치 경로를 npm으로 승격: README 한 줄 `omp install omp-i18n-ko`. 이후 모든 릴리스는 **`v*` 태그 푸시 → GitHub Actions가 npm Trusted Publishing(OIDC)으로 자동 게시**(provenance 자동 생성, 토큰 없음).
  - npm 제약 실측·확인: (a) 계정 2FA 없이는 레지스트리가 게시를 거부(`npm profile get` → `two-factor auth: disabled`, 게시 시 403 "Two-factor authentication ... is required"), (b) 신규 패키지의 OIDC 첫 게시는 미지원(npm/cli#8544 open: "package must exist"), `npm trust`도 동일 전제 + 계정 2FA 필수. → 첫 버전 0.1.0만 수동 게시로 이름을 선점하고 `npm trust github omp-i18n-ko --file publish.yml --repo allbegray/omp-i18n-ko --allow-publish`로 신뢰 관계 등록(등록 후 2일 내 실제 게시로 검증. 0.1.1 태그로 즉시 검증), 0.1.1부터 전부 CI 자동 게시.
  - 워크플로(`.github/workflows/publish.yml`): 태그 = package.json 버전 검증, 이미 게시된 버전은 스킵(멱등, 과거 태그 재푸시 안전), `permissions: id-token: write` + `npm publish --access public`. npm CLI는 `npm@latest`로 최신화(11.15+ 필요). 테스트 CI(`test.yml`)는 push/PR마다 `bun test`.
  - npm 패키지 내용: `src/**`(테스트 제외)·README·CHANGELOG·LICENSE. `npm pack --dry-run` 20개 파일/60.6kB 확인. `prepublishOnly: bun test` 게이트로 로컬 게시 사고 방지.
  - 부트스트랩 실측 (2026-10-16): npmjs TOTP 단종 → 패스키 2FA 활성화(`npm profile get` → `auth-and-writes`). `npm publish`는 브라우저 인증 흐름(`Authenticate your account at: https://www.npmjs.com/auth/cli/…`, ENTER로 브라우저 열고 승인)으로 0.1.0 게시. 신규 패키지는 npm이 `0.0.0-stage` 자리표시자를 자동 생성한 뒤 0.1.0을 공개. 2026-10-02부터 신규 패키지 게시가 스테이징 체계로 바뀌어 자리표시자 버전이 versions 목록에 남는다(무해, latest=0.1.0). `npm trust github omp-i18n-ko --file publish.yml --repo allbegray/omp-i18n-ko --allow-publish -y`로 신뢰 관계 등록(id `e7bc451c…`, permissions: `publish, stage publish`). 등록 후 2일(48시간) 내 OIDC 실제 게시로 검증해야 하므로 v0.1.1 태그로 즉시 검증.
  - 검증 완료 (2026-10-16): v0.1.1 태그 → Publish 워크플로 성공 → `omp-i18n-ko@0.1.1` 공개, `dist.attestations.provenance` = SLSA Provenance v1 첨부 확인. 첫 OIDC 게시가 그 자리에서 2일 검증 창을 충족. v0.1.0 태그 런은 "이미 게시된 버전" 가드로 스킵(멱등 확인). 격리 HOME에서 `omp install omp-i18n-ko` → `Installed omp-i18n-ko@0.1.1`, RPC 부팅 `ready` 1 · 카탈로그 `ko`(한국어 설명) · `extension_error` 0 · stderr 0줄. npm 경로의 실설치·로드 검증.
  - 실사용 환경은 로컬 소스 링크 설치 유지 (사용자 결정, 2026-10-16): 로컬 번역 수정이 즉시 반영되는 개발 환경으로 사용. npm 패키지는 배포·신규 설치용. `omp plugin upgrade`로 갱신되는 경로와 로컬 링크 경로를 의도적으로 분리 운영.

- **D14. README 단일 언어** (사용자 결정, 2026-10-16). D7의 "공개 대비 영어 절"을 개정: 영어 절을 제거하고 README는 한국어 단일로 유지. 대상 독자는 한국어 사용자이고 npm README도 같은 내용으로 렌더된다.
  - 적용 확장: SECURITY.md의 영어 절도 제거해 한국어 단일로 통일 (`d0f7293`).

- **D15. 한국어 문체·표기 통일** (사용자 지시, 2026-10-16). im-not-ai humanize 스킬로 문서 5종(README·AGENTS·SECURITY·CHANGELOG·DECISIONS)을 윤문한 기준(`4435890`)을 코드·로케일 문자열로 확장(`66d9be0`). 적용 범위: 문서, `translations.json`, `ko-data/*.json`, 코드 내 사용자 문구.
  - 문체: D4 유지. 알림·검증 문구까지 전면 명사형/간결체. 합쇼체·해요체 금지. 예: "…를 찾을 수 없습니다" → "… 없음", "…여야 합니다" → "…만 허용", "…열 수 있습니다" → "…전용".
  - 구두점: em-dash(—) 금지(문서 제목은 기존 표기 유지), 문맥에 따라 `;` `:` `()` `→`로 대체. 숫자 범위의 en-dash(–)는 허용. 연결어미 앞 쉼표(`~하고,` 형태) 금지.
  - 용어: provider = **제공자**(공급자 금지). 슬래시 메뉴와 설정 패널 표기가 같아야 한다. 설정 패널 Memory 탭은 **메모리**(기억 금지). 그 밖의 용어집은 D9.
  - 정리 결과: 제공자 47곳·em-dash 30곳(ko-data 21)·합쇼체 6곳·연결어미 쉼표 1곳·번역투 4종 수정. 잔여 패턴 스캔 0건, `bun test` 51개 통과.

- **D16. omp 19.4.3 대응: 한국어 설정 패널 비활성화** (2026-12-05). omp 19.4.3의 pi-tui 리액티브 재작성으로 `overlays/settings-selector` 등이 제거됐다. 19.x 로더는 리터럴 스펙을 로드 시점에 해석해 실패하면 `PiTuiImportError`를 던지며, 이 경로가 확장 전체 로드를 죽였다(RPC 부팅 실측). 신규 `SettingsWindow`(tsx)도 확장 모듈에서 임포트 불가(프로브 실측: `config/settings-defs`·`config/settings`·`config/registry`·`config/all-settings`는 해석되지만 `ui/overlays/settings/settings`는 tsx/js 변형 포함 해석 실패).
  - 조치: D11의 폴백 규칙 적용. 한국어 패널을 비활성화하고 내장 영문 `/settings`로 폴백한다. `/ko settings`는 사용 불가 안내만 표시한다. 설정 패널 코드, 라인 번역기(`line-translate`), `ko-data`를 제거한다.
  - 슬래시 메뉴 번역은 유지하고 19.4.3 신규 문구 exact 27개, labels 2개(`Ultrafast`, `Scheduled`), statePatterns 2개(`context N% used`, bare 숫자)를 추가한다. 기준 버전을 v19.4.3으로 갱신한다.

- **D17. 한국어 설정 패널 복원: 자체 `ExtensionRows` 렌더링** (2026-12-05). D16의 패널 비활성화를 대체한다. omp 19.4.4 프로브 실측에서 호스트 설정 컴포넌트(`ui/overlays/settings/settings` 및 변형)는 확장 로더의 번들 레지스트리에 없어 어떤 리터럴 스펙으로도 임포트되지 않는다(해석 가능 스펙은 `config/settings-defs`·`config/registry`·`config/all-settings`·`config/settings`·`config/settings-ui`·`extensibility/plugins/settings-host`·`@oh-my-pi/pi-tui`·`@oh-my-pi/pi-tui/driver/session`뿐).
  - 조치: 패널을 자체 구현한다. `src/ko/settings-panel.ts`가 호스트 설정 레지스트리(`lookup`/`orderedSettings`/싱글턴 스코프)에서 항목·값을 읽고 쓰고, `ctx.ui.custom`에 `ExtensionRows` 뷰로 렌더링한다. 표시 조건(`CONDITIONS`)과 환경 변수 노트는 호스트 구현을 복제하되 노트는 한국어로 붙인다. ko-data 번역은 19.4.4 기준 518개로 맞춘다(신규 121개 번역 추가, 낡은 15개 제거, 그룹 이름 4개 추가).
  - 한계: 플러그인 페이지와 테마·상태줄 미리보기는 제공하지 않는다(호스트 내부 컴포넌트 재사용 불가). 테마 등 런타임 옵션은 호스트 내부 레지스트리를 가져올 수 없으면 텍스트 편집으로 대체한다. enumValues만 있는 설정도 텍스트 편집으로 처리한다(파싱 검증은 호스트가 담당).
  - 폴백 규칙 유지: 로더가 해석하는 리터럴 스펙만 동적 임포트하고 전부 `try/catch`로 격리한다. 패널을 열 수 없으면 한국어 안내와 함께 내장 영문 `/settings`로 폴백한다(D11).

- **D18. 공장 초기화 기능 추가** (2026-12-05). 설정 패널 목록 화면에서 `R` 키를 누르면 공장 초기화 확인 화면을 연다. Enter 2회로 확인한 뒤에만 실행한다.
  - 범위: 전체 레지스트리 설정 686개(setupVersion 포함 내부 설정)를 전역 레이어에서 unset하고, 인증 정보(agent.db), 세션 기록(sessions, history.db), 통계(stats.db), 캐시와 모델 DB, 설치된 스킬 디렉터리(skills, managed-skills) 등 데이터 파일을 삭제한다. 직접 만든 확장·명령 파일(extensions, commands, themes)과 설치된 플러그인은 보존한다. 한국어 팩을 포함해 설치된 플러그인은 유지되며 재실행 후에도 그대로 동작한다. 완료 후 omp가 종료되고, 다시 실행하면 처음 설치한 것처럼 온보딩부터 시작한다.
  - 항목별 리셋: 텍스트 편집에서 빈 값을 제출하면 해당 설정을 unset한다. 호스트 내장 패널과 같은 제스처이며, 문자열 설정에 빈 문자열을 쓰는 동작을 대체한다.
  - 한계: unset은 전역 레이어만 지운다. 프로젝트 설정(`.omp/`)과 환경 변수로 정해진 값은 유지된다. 데이터 파일을 지울 수 없었다면 완료 화면에 그 사실을 표시한다.

- **D19. PR #1(fork omp19-compat)의 검증된 이점 3건 수확** (2026-12-05). PR 자체의 접근법은 채택하지 않는다. 호스트 설정 레지스트리 객체를 교체하는 방식은 AGENTS의 호스트 내부 몽키패치 금지 규칙에 어긋나고, 패널 크롬의 영어 잔존도 남는다. 아래 3건만 이식한다.
  - exact 3건: omp 19.4.4 슬래시 서브커맨드 설명 "Cancel a scheduled prompt"(schedule), "Delete a learned skill"(skills), "Return to the planning model and re-arm the handoff (default prewalk.from → prewalk.into)"(prewalk restart)가 우리 테이블에 없었다. 19.4.4 전수 감사에서 정확히 이 3건만 누락이었다. 번역 추가.
  - enum 옵션 합성: `ui.options` 배열이 없고 `enumValues`만 있는 enum 설정 20개(`input.confirmClear` 등)는 기존에 텍스트 편집으로 떨어졌다. 이제 `enumValues`에서 옵션을 합성해 기존 서브메뉴 편집기로 연다. 한국어 라벨은 ko-data 옵션을 쓰되 원값 병기 규칙을 따르고, 미번역 값은 원값을 유지한다. `options: "runtime"` 선언은 합성하지 않는다. D17의 "enumValues만 있는 설정도 텍스트 편집" 한계 문구는 이 항목으로 대체한다.
  - 검증 보정 (2026-12-05): 실제 합성 대상은 ko 옵션이 있는 4개(`input.confirmExit`, `input.confirmClear`, `pty.notify`, `shellMinimizer.sourceOutlineLevel`)다. 나머지 16개는 ko 옵션이 없어 호스트 인라인 토글로 남는다.
  - 패널 모듈 lazy 로드 격리: `src/index.ts`가 패널 모듈을 정적 임포트하면, 패널 모듈 안의 호스트 서브패스 제거가 확장 진입점 전체 로드를 죽인다. 격리 프로브 실측(A: 정적 임포트 진입점은 로드 실패로 커맨드 소실, B: `session_start`에서 동적 임포트하면 진입점은 정상 로드되고 실패는 런타임에 격리됨, C: 진입점 2개 분리 시 정상 진입점은 유지됨)으로 B 방식을 채택한다. PR의 두 번째 진입점 분리(`package.json` 변경)를 쓰지 않고, `index.ts`에서 패널 모듈을 동적 임포트로만 참조한다. 패널 준비 상태는 모듈 상태가 아니라 진입점의 `panelReady` 플래그로 유지한다. `/ko status`는 이 플래그만 읽고 모듈 로드를 유발하지 않는다.

- **D20. 설정 패널 플러그인 페이지 추가** (2026-12-05). D17의 "플러그인 페이지 없음" 한계를 대체한다.
  - 조치: 호스트 `extensibility/plugins/settings-host`의 `createPluginSettingsHost(cwd)`가 제공하는 PluginManager와 마켓플레이스 매니저로 자체 패널에 마지막 플러그인 탭을 추가한다. 팩토리를 임포트할 수 없으면 탭을 숨겨 기존 동작과 동일하게 둔다. 탭 라벨은 ko-data chrome의 `Plugins` 쌍을 재사용한다.
  - 범위: 설치 목록 표시(런타임+마켓플레이스), 켜기/끄기(Space), 런타임 플러그인 설정 편집(boolean 토글, enum 선택, string/number 텍스트 편집; secret 값은 목록에서 마스킹), features 토글. features의 유효 상태는 builtin과 동일하게 판정한다(명시 목록이 있으면 멤버십, null이면 매니페스트 기본값). 토글 쓰기는 builtin 경로와 동일하게 명시 목록을 계산한다(null에서 시작하면 빈 집합에서 더하고 빼며, 토글 경로가 null을 쓰지는 않는다). 설정 서브뷰는 설정 행 뒤에 기능 섹션을 둔다. 검색 결과와 공장 초기화에는 플러그인을 포함하지 않는다.
  - 마켓플레이스 활성화 판정: 호스트 `marketplaceEnabled`를 복제한다(`entries[0]?.enabled !== false`). 마켓플레이스 id의 파싱 이름이 런타임 플러그인 이름과 같으면 중복 행 방지를 위해 제외한다. builtin 목록은 두 레지스트리를 그대로 이어 붙이며(호스트 `ui/overlays/plugins/settings.tsx`의 `showList`), 제외는 이 확장의 자체 판단이다.
  - 한계: 테마·상태줄 미리보기는 여전히 제공하지 않는다. `ui/theme/service` 리터럴 임포트는 확장 로더에서 "Cannot find package"로 실패하고, tsx 컴포넌트는 임포트할 수 없어 프로브로 확인했다(D17 한계 유지, 미리보기만 남음).

- **D21. 설정 패널 재설계: 내장 패널 보존 + 레지스트리 데이터 패치** (2026-12-05). D17·D20의 자체 `ExtensionRows` 패널을 폐기한다. 자체 패널은 호스트 기능을 잃었고(미리보기 없음. 플러그인 페이지는 D20에서 겨우 복제), 호스트 내부 구조가 바뀔 때마다 재구현 범위를 쫓아야 했다. omp 버전업이 잦으므로 우리 설계를 고수하지 않고 omp 최신 구조에 맞춘다(AGENTS.md 설계 원칙: omp 우선). D2의 "호스트 내부 변경 금지"는 사용자 지시("omp 기능은 절대 잃지 않는다")에 따라 이 경로에 한해 개정한다.
  - 조치: 내장 `/settings` 패널을 그대로 쓰고, 레지스트리 `ui.label`·`ui.description`·`ui.options` 문자열만 메모리에서 한국어로 교체한다(ko-data 518개). 패널의 미리보기·편집기·플러그인 페이지·마우스·키맵은 호스트 구현 그대로 동작한다. 옵션 라벨은 D11의 원값 병기 규칙을 유지하고, `ui.options` 없는 enum은 `enumValues`에서 옵션을 합성한다(D19 이식분 유지).
  - 메커니즘: 문서화된 `config/registry` 서브패스의 `all()`을 격리된 제2 진입점(`src/settings-entry.ts`)에서만 정적 임포트해 공유 상태(`Symbol.for` 슬롯)에 공급한다. 패치(`src/ko/settings-patch.ts`)는 `Object.defineProperty`로 교체하고 이전 디스크립터를 백업한다. `/ko off`는 디스크립터를 복원하고(없던 속성은 삭제), 적용 실패 시 부분 패치를 전부 되돌려 영문 내장으로 폴백한다. getter로 정의된 설명문도 복원된다. 주 진입점(`src/index.ts`)에는 호스트 리터럴이 없어 서브패스가 제거돼도 슬래시 번역은 유지된다.
  - 한계: 탭·그룹·제목·푸터 크롬과 환경 변수 노트 접미사는 내장 패널이 직접 렌더링해 영어로 남는다. 패치는 메모리에서만 적용되므로 `/ko off` 없이 확장을 끄면 omp 재시작까지 한국어 문구가 남을 수 있다.
  - 공장 초기화: D18의 설정 패널 `R` 키 경로를 폐기하고 `/ko factoryreset` 커맨드로 옮긴다. `ctx.ui.confirm` 2회 확인 후 전체 설정을 unset하고 데이터 파일을 지운 뒤 omp를 종료한다. wipe 대상 가드(plugins·extensions·commands·themes 보존)는 그대로 이식한다.

- **D22. 섹션 이름 한국어 병기: `ui.group` + `TAB_GROUPS` 동시 패치, 병기형 표시** (2026-12-05). D21의 한계 중 섹션 이름만 추가로 한글화한다. omp 19.4.4 프로브 실측: 내장 패널의 섹션 헤딩 라벨은 설정의 `ui.group` 문자열 자체이고(`ui/overlays/settings/settings.tsx`), 행 정렬은 `TAB_GROUPS[tab].indexOf(def.group)`라(`config/settings-defs.ts`) 한쪽만 바꾸면 한국어 섹션이 정렬에서 맨 뒤로 밀린다. `TAB_GROUPS`는 동결되지 않아 원소 제자리 교체가 동작한다. 표시형은 순수 한국어가 아니라 `한국어 (English)` 병기형이다. 호스트가 섹션을 `slugify(group)`로 키잉하는데(`settings.tsx`의 `sections()`) slugify가 ASCII 전용이라 순수 한국어 이름이 전부 빈 슬러그가 되어 섹션이 하나로 합쳐지고 사이드바·섹션 이동이 깨진다(스크린샷 실측). 영어 원문을 괄호에 남기면 병기형 슬러그가 비지 않고 섹션명끼리 겹치지 않아(63개 전수 확인) 섹션 정체성·정렬·이동이 보존된다. 한국어 번역이 영어와 같은 동치 쌍(Bash·GitHub·Ghidra 등)은 괄호 없이 영어 그대로 둔다.
  - 조치: `src/ko-data/chrome.json`의 `groups` 쌍(영어 → 한국어 63개, 전 탭 섹션명 커버)을 `src/index.ts` 로더가 `groups` 맵으로 파싱하고, 패치 엔진이 표시형을 계산해 `TAB_GROUPS` 원소와 `ui.group` 디스크립터를 함께 교체한다. `/ko off`는 양쪽을 원래 값으로 복원하고, 동결 배열·테이블 부재·예외 시 섹션 패치만 건너뛰어 영어 섹션명으로 폴백한다(라벨 패치는 유지).
  - 한계: 탭 이름·패널 제목·리드 문구·푸터 안내는 영어로 남는다. `SETTINGS_PAGES`(`ui/overlays/settings/pages.ts`)는 호스트 번들 내부 상대 임포트라 확장 스펙으로 도달할 수 없다(프로브 실측으로 확인한 실패 등급).

- **D23. 값 셀 표기: 호스트 포맷 유지 확정** (2026-12-05, 사용자 결정). 자체 패널 시절의 값 영역 한국어 병기(켜짐(on)·꺼짐(off) 등)는 내장 패널 행 값 포맷이 호스트 하드코딩(true/false, enum 원값)이라 데이터 패치로 바꿀 수 없다. 기능 보존(D21 원칙: 미리보기·플러그인 페이지·전용 편집기 유지)을 값 표기 한국어화보다 우선하기로 확정한다. 서브메뉴 옵션 라벨·다중선택 행·기본값 라벨의 한국어는 그대로 유지된다. 값 병기를 되살리려면 자체 패널로 복귀해야 하는데 그 경우 D21 원칙과 충돌하므로, 재논의 없이 되돌리지 않는다.

- **D24. omp 19.4.4 잔여 영역 전수 감사 결과 확정** (2026-12-05). 도달 가능한 누락 2건을 수정하고 나머지는 커버됨 또는 설계상 도달 불가로 확정한다.
  - 수정: 설정 `ui.warning` 패치를 추가한다. 19.4.4 레지스트리에서 warning을 정의한 설정은 `externalThinking` 1건뿐이나 엔진은 일반 규칙으로 패치한다(라벨·설명과 같은 디스크립터 백업 및 복원, 카운트 +1). 자동완성/멘션 정적 문자열 7건(`GitHub pull request`, `GitHub issue`, `Current message`, `current branch`, `branch`, `tag`, `peer session`)을 `translations.json` exact에 추가한다.
  - 커버됨 확인: ko-data 라벨·설명 518/518, 배열형 서브커맨드를 포함한 슬래시 exact, 동적 라벨·상태 문자열. 인라인 힌트는 사용법 토큰이라 번역 대상이 아니다.
  - 도달 불가(설계상): `pages.ts`·`settings.tsx` 내부의 탭·제목·리드·푸터 크롬, `createSettingsHost`가 덧붙이는 환경 노트 영어 접미사, `todo.backend` 같은 호스트 내부 레지스트리에서 오는 런타임 옵션 라벨, 호스트 파싱 오류 메시지, D23의 boolean/enum 행 원값 표기. `composer.shape`의 내장 셰이프(box·band·claude·pi·borderless·rule·field·rail) 라벨·설명은 `ui/styles/composer/shapes.ts`에 있어 확장 도달 불가다. 리터럴 임포트 `@oh-my-pi/pi-coding-agent/ui/styles/composer/shapes`는 "Cannot find package '@oh-my-pi/pi-coding-agent'"로 실패하고, 모듈 자신의 `registerComposerShape()`도 `BUILTIN_SHAPE_IDS` 가드로 내장 id 교체를 거부한다("extensions cannot replace them").
  - 검증 보정 (2026-12-05): 멘션 팔레트는 `trySyncMentionCompletion`·`getMentionSuggestions`와 `mention.pickerItems`를 렌더한다. 7건은 이 경로와 picker row의 `detail`·`facts`·`badges`까지 번역해야 화면에 적용된다. `src/index.ts` 래퍼를 확장했고 실제 TUI `@git:`에서 확인했다.

- **D25. 공장 초기화 기능 제거** (2026-12-05, 사용자 지시). `/ko factoryreset`과 `src/ko/factory-reset.ts`를 제거한다. 설정 패널 데이터 패치, `/ko` 토글·상태·리로드, 슬래시 메뉴 번역은 유지한다.
  - 범위: `src/index.ts`의 커맨드 분기·확인 대화·동적 임포트, `src/ko/factory-reset.ts` 모듈, `src/ko/settings-patch.test.ts`의 factory wipe 테스트, README·CHANGELOG·AGENTS·LESSONS의 현재 기능 설명.
  - 이유: 사용자 지시. 다시 필요하면 D18의 삭제 범위를 참고해 별도 결정으로 재도입한다.
  - D18·D21의 공장 초기화 부분은 이 결정으로 대체한다.

## 그릴링 종료 (2026-10-16)

프론티어 소진. 모든 결정 확정. 구현 시작.
