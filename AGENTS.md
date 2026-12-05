# AGENTS.md

omp(oh-my-pi)용 한국어 UI 언어팩 확장(`omp-i18n-ko`). omp 공식 확장 API를 기본으로 사용한다(레지스트리 데이터 패치 예외 1건은 아래 참조). 최우선 불변식: CLI를 절대 깨뜨리지 않는다. 모든 실패 경로는 영어 원문으로 폴백한다.

작업 시작 시 `LESSONS.md`를 읽는다. 반복된 실수와 재발 방지 검사를 기록한 파일이다.

## 설계 원칙: omp 우선

- omp 버전업이 잦으므로 우리 설계가 아니라 omp 최신 버전의 구조와 기능에 맞춘다.
- omp가 제공하는 기능(설정 화면·편집기·미리보기·플러그인 페이지 등)을 우리 구현으로 대체하면서 잃는 일이 없어야 한다. 잃게 되는 설계라면 설계를 바꾼다.
- 호스트 내부 구조(모듈 경로, 레지스트리 형태, 설정 화면 방식)가 바뀌면 과거 DECISIONS에 얽매이지 말고 최신 omp 기준으로 개정한다.
- 판단이 갈리면 "omp 최신 버전에서 그대로 동작하는가"를 기준으로 삼고, 검증은 실제 최신 omp 부팅/TUI로 한다.

## 명령

```bash
bun test                                  # 전체 스위트 (의존성 0, 설치 단계 불필요)
bun test src/translate.test.ts            # 단일 파일
bun test -t "omp 19.4.3 additions"        # 이름 필터
```

lint·typecheck·빌드 단계 없음. TypeScript를 bun/omp가 직접 실행한다. 새로 추가하지 않는다.

동작 확인: 실제 omp 세션에서 `/ko status`로 설정 문구 수가 0이 아닌지 확인한다. 화면 없이 확장 로드만 확인하려면 `omp --mode rpc --no-ui` 부팅 후 카탈로그에 `"name":"ko"` 포함 + `extension_error` 0을 확인한다. 설정 문구 패치는 내장 `/settings` 화면에서 확인한다(대화형 TUI).

## 구조

- `src/index.ts`: 주 확장 진입점(호스트 리터럴 없음; `package.json` → `omp.extensions` 첫 항목). `/ko`(toggle|on|off|status|reload, 기본 ON)를 등록한다. 세션 시작 시 번역 로드 + 설정 패치 적용, `/ko off` 시 패치 복원.
- `src/settings-entry.ts`: 격리된 제2 진입점. 정적 호스트 리터럴은 이 파일 하나뿐이다(`config/registry`의 `all`). 공유 상태에 레지스트리를 공급하고, 함수 내 동적 임포트로 `TAB_GROUPS`도 공급한다. 로드 실패해도 주 진입점은 유지된다(슬래시 번역 격리).
- `src/ko/settings-patch.ts`: 레지스트리 `ui` 문자열의 디스크립터 패치/복원 엔진 + `Symbol.for` 공유 상태. 호스트 리터럴 없음.
- `src/translations.json` + `src/translate.ts`: 슬래시 메뉴 번역 테이블. 매칭: `exact` / `labels` / `state`·`statePatterns` / `suffixes`. 전부 전체 문자열 매칭, 부분 치환 없음.
- 설정 번역 데이터: `src/ko-data/*.json`(설정 518개). `chrome.json`의 `groups` 쌍(63개)은 섹션 이름 번역에 쓰이며 나머지 절은 미사용이다.

`translations.json`을 수정한 뒤 omp에서 `/ko reload`: translator와 ko-data를 디스크에서 다시 읽고 켜져 있으면 패치를 새 데이터로 재적용한다(파싱 실패 시 이전 번역·패치 유지). 리빌드 없음.

## 자주 틀리는 규칙

- 문체: 간결체/명사형 전면. 해요체 금지.
- 슬래시 메뉴에서 명령·기능 키워드는 `한국어(english)`로 병기. 예외: 샘플링 파라미터(Temperature, Top P 등)는 병기하지 않거나 영어 유지 (DECISIONS.md D10).
- 식별자는 절대 번역하지 않는다: 커맨드명, 모델 id, MCP/SSH/LSP 이름, 경로.
- omp 19.x 로더는 리터럴 import 스펙을 로드 시점에 해석한다. 존재하지 않는 `@oh-my-pi/pi-tui/*` 서브패스를 동적 import라도 리터럴로 쓰면 확장 전체 로드가 거부된다 (`PiTuiImportError`). 호스트 모듈은 해석 가능한 리터럴만 쓰고, 실패는 런타임 `try/catch`로 격리한다.
- `/ko off`는 영어 원문을 정확히 복원해야 한다.
- RPC/ACP 카탈로그의 `acpDescription`은 의도적 미번역. 범위는 TUI뿐이다.
- 새 코드 경로도 예외 격리한다: 데이터·설정 오류는 영어 폴백이지, 호스트로 throw하지 않는다.
- 새 실수는 `LESSONS.md`에 사례·원인·방지로 추가한다. 자동 검사로 옮길 수 있으면 테스트를 먼저 만든다.

## 참조 소스

- 공식 확장 API만 사용한다. 예외는 `src/settings-entry.ts`의 문서화된 `config/registry` 서브패스 import와 함수 내 동적 임포트 `config/settings-defs`(`TAB_GROUPS`)뿐이다. 이 `all()`을 받아 `src/ko/settings-patch.ts`가 레지스트리 `ui` 문자열을 메모리에서 디스크립터 패치하고 `/ko off` 시 복원한다(DECISIONS D21·D22). 이 외의 호스트 내부 변경과 dist 패치·포크는 금지한다.
- 기준 설치: omp 19.4.4(`~/.bun/bin/omp`). 전역 `node_modules`는 낡은 18.x이므로 호스트 소스 기준은 npm 타르볼 `npm pack @oh-my-pi/pi-coding-agent@19.4.4`의 `src/`(tmp 스크래치에 추출)다. API 형태는 여기서 확인한다.
- `DECISIONS.md`가 결정 기록: 설계를 바꾸기 전에 읽고 새 결정은 항목으로 추가한다.
- 문서(README·CHANGELOG·DECISIONS·LESSONS)는 한국어로 쓴다.

## 릴리스

```bash
# package.json 버전 범프 + CHANGELOG 항목 추가 → 커밋 후:
git tag v0.1.2 && git push origin main v0.1.2
```

`v*` 태그 푸시 → `.github/workflows/publish.yml`이 npm **OIDC trusted publishing**으로 자동 게시(토큰 없음, provenance 자동). 태그 = package.json 버전이어야 하고 이미 게시된 버전은 스킵된다(멱등). 최초 0.1.0만 수동 게시였다(npm이 신규 패키지의 OIDC 첫 게시를 차단). 과거 버전 재게시 금지.

npm 타르볼에는 `src/**`(`*.test.ts` 제외)와 README·CHANGELOG·LICENSE만 들어간다(`files` 허용목록). 런타임 자산은 반드시 `src/` 아래에 둔다.

사용자 설치 경로: `omp install omp-i18n-ko`(npm). 개발 환경은 이 체크아웃을 플러그인 링크로 로드한다(수정 즉시 반영).

## 스크래치

`tmp/`는 gitignored: 프로브, RPC 부팅 로그, 샌드박스 HOME, VHS 스크린샷 테이프. 일회용 산출물은 여기에 두고 커밋하지 않는다.
