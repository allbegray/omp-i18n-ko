# omp-i18n-ko

[![npm](https://img.shields.io/npm/v/omp-i18n-ko)](https://www.npmjs.com/package/omp-i18n-ko) [![CI](https://github.com/allbegray/omp-i18n-ko/actions/workflows/test.yml/badge.svg)](https://github.com/allbegray/omp-i18n-ko/actions/workflows/test.yml)

[omp(oh-my-pi)](https://omp.sh) 코딩 에이전트를 위한 **한국어 UI 언어팩** 확장입니다. omp 공식 확장 API를 기본으로 쓰고, 설정 문구는 레지스트리 데이터를 메모리에서 교체합니다(`/ko off` 시 복원). dist 수정과 포크는 하지 않습니다.

핵심 원칙:

- CLI를 절대 깨뜨리지 않습니다. 모든 경로가 예외 격리 + 영어 폴백이라, 언어팩 데이터가 잘못돼도 omp는 평소처럼 동작합니다.
- 실행 식별자는 번역하지 않습니다. 커맨드 이름(`/settings`, `/model`), 모델 id, MCP·SSH·LSP 같은 식별자는 항상 영어이므로 그대로 입력할 수 있습니다.
- 명령/기능 키워드는 병기합니다. 번역문 속 기능 키워드는 `한국어(english)` 형식입니다. 예: `설정(settings) 메뉴 열기`. 한국어로 읽으면서도 원래 커맨드가 무엇인지 바로 알 수 있습니다.

## 스크린샷

**`/` 슬래시 메뉴**: 커맨드 설명이 한국어로:

![슬래시 메뉴](assets/slash-menu.png)

## 설치

한 줄 설치 (npm):

```bash
omp install omp-i18n-ko
```

omp를 재시작하면 `/` 메뉴가 한국어로 표시됩니다. 기본값은 켜짐입니다.

```bash
omp plugin list                    # 설치 확인
omp plugin upgrade omp-i18n-ko     # 업데이트
omp plugin uninstall omp-i18n-ko   # 제거 (omp 재시작 후 반영)
```

### 개발판 설치 (git)

npm 릴리스보다 최신 main을 쓰고 싶다면:

```bash
git clone https://github.com/allbegray/omp-i18n-ko.git ~/omp-i18n-ko && omp install ~/omp-i18n-ko
cd ~/omp-i18n-ko && git pull       # 업데이트 → omp 재시작 후 반영
```

설치 없이 한 번만 로드하려면 `omp -e ~/omp-i18n-ko/src/index.ts`. `omp install`을 쓸 수 없는 구버전 omp라면 수동 심링크(`ln -sfn ~/omp-i18n-ko/src/index.ts ~/.omp/agent/extensions/omp-i18n-ko.ts`)도 됩니다.

npm판·개발판·심링크를 동시에 걸면 중복 로드되므로 한 가지만 사용하세요.

## 사용법

| 명령 | 동작 |
| --- | --- |
| `/ko` · `/ko toggle` | 켜기 ↔ 끄기 |
| `/ko on` | 켜기 |
| `/ko off` | 끄기 (영어 원문 표시) |
| `/ko status` | 현재 상태 · 로드된 번역 항목 수 · 설정 문구 패치 수 |
| `/ko reload` | `translations.json`과 설정 번역 다시 로드 (편집 후 즉시 반영) |
| `/ko factoryreset` | 공장 초기화 (확인 대화 2회 후 실행) |

토글 직후에는 이미 그려진 메뉴가 남을 수 있고 다음 슬래시 메뉴 렌더부터 반영됩니다(omp 확장 API에 강제 리페인트 훅이 없음). `/settings`는 내장 패널이 열리며 라벨·설명·옵션이 한국어로, 섹션 이름은 한국어 병기형으로 표시됩니다(탭 이름·푸터는 영어).

## 커버리지

커버 (omp v19.4.4 기준):

- 슬래시 커맨드 설명과 인자 자동완성 설명
- 선택 항목 상세(`nativeDetail`)와 동적 상태(`state`). 예: `Plan: off` → `계획(plan): 꺼짐`
- 상태 문자열 패턴. 예: `Tools: 12 active / 20 available` → `도구(tools): 12개 활성 / 20개 사용 가능`
- 작업 표시문: `생각 중…` (`setWorkingMessage`)
- 설정 패널: 내장 `/settings`의 라벨·설명·옵션 한국어 표시와 섹션 이름 한국어 병기 표시 (레지스트리 데이터 교체 + ko-data 번역 518개 + 섹션 이름 63개)

### 한글화되지 않는 영역

확장은 공식 확장 API와 레지스트리 데이터 교체로 개입합니다. 호스트 컴포넌트가 직접 그리는 텍스트에는 여전히 개입할 지점이 없습니다. 아래는 미번역 버그가 아니라 API 경계입니다.

| 영역 | 예시 | 이유 |
| --- | --- | --- |
| 상태 공지 | `Connected to MCP server: …`, `No messages to branch from`, `Copied to clipboard` | 호스트가 대화 영역에 직접 삽입하는 공지. 가로챌 확장 훅이 없음 |
| 웰컴·팁·설정 마법사 | `Tip: …`, 최초 실행 설정 안내 | omp가 직접 그리는 화면이며, 팁 문구는 빌드 타임 내장. 대체 훅(`setHeader`/`setFooter`)이 현재 no-op |
| 설정 패널 크롬 | 제목·탭·푸터 안내, 환경 변수 노트 접미사 | 내장 패널이 직접 렌더링하는 문자열이라 레지스트리 데이터 교체 범위가 아님. 섹션 이름은 레지스트리 데이터 교체로 한국어 병기형 표시(섹션 정체성 보존용 영어 괄호 병기) |
| 진행 표시 | `Compacting context…`, `F5 to Retry` 행 | omp 내부 컴포넌트가 직접 그리는 상태 행 |
| 내장 상태줄 | 세그먼트 문구(모델·git·비용 등) | omp가 그리는 내장 요소 |
| 커맨드 이름 자체 | `/settings`, `/model` | 호스트가 영어로 표시하며, 실행 식별자는 번역하지 않는 원칙과도 일치 |
| 호스트 오버레이 | 모델·리와인드 선택기, 키바인딩 편집기 등의 안내 문구 | omp가 직접 그리는 화면이라 확장이 관여 불가 |
| 동적 생성 텍스트 | 도구 실행 헤더·intent, 모델 출력 | 런타임에 생성되는 텍스트라 번역 테이블 대상이 아님 |
| RPC/ACP 카탈로그 | `acpDescription` | TUI 범위 밖(의도적 미번역) |

근본 해결은 omp 본체의 지원(내장 로컬라이제이션 또는 확장용 문자열 훅)이 필요합니다.

## 설정 패널

`/settings`를 입력하면 내장 설정 패널이 열립니다. 이 확장은 패널을 다시 만들지 않고 호스트 설정 레지스트리의 라벨·설명·옵션 문자열과 섹션 이름(한국어 병기형)만 메모리에서 한국어로 교체합니다(ko-data 번역 518개 + 섹션 이름 63개). 그래서 내장 패널의 모든 기능이 그대로 동작합니다.

- 미리보기(테마·상태줄), 편집기, 플러그인 페이지, 마우스와 키맵 조작은 호스트 구현 그대로입니다.
- 옵션 라벨은 원값을 병기합니다. 예: `로컬(local)`. `ui.options`가 없는 enum 설정은 옵션 목록을 합성해 선택 메뉴로 엽니다.
- 섹션 이름은 한국어 병기형으로 표시됩니다(`테마 (Theme)` 형식. `ui.group`과 정렬 테이블 `TAB_GROUPS`를 함께 교체하고, 섹션 정체성을 지키려고 영어 원문을 괄호에 남깁니다). 탭 이름, 제목, 푸터 안내는 영어로 남습니다. 내장 패널이 레지스트리 데이터가 아닌 문자열로 직접 렌더링하기 때문입니다. 환경 변수 노트 접미사도 영어입니다.
- 값 변경은 호스트 설정 저장 경로 그대로 저장됩니다. 항목별 리셋 제스처(빈 값 제출 시 unset)도 내장 패널 동작을 따릅니다.
- 패치는 메모리에서만 적용됩니다. `/ko off`를 실행하면 영어 원문으로 정확히 복원됩니다. `/ko off` 없이 확장을 끄면 omp를 재시작할 때까지 한국어 문구가 남을 수 있습니다.
- 패치를 적용할 수 없으면(레지스트리 접근 실패 등) 영문 내장 패널로 폴백합니다. CLI는 영향받지 않습니다.

## 공장 초기화

`/ko factoryreset`을 실행하고 확인 대화 2회에 답하면 공장 초기화가 실행됩니다. 전체 설정값(setupVersion 포함)을 기본값으로 되돌리고 인증 정보·세션 기록·통계·캐시·설치된 스킬 등 데이터 파일을 지웁니다. 완료하면 omp가 종료되며 다시 실행하면 처음 설치한 것처럼 온보딩부터 시작합니다(되돌릴 수 없음).

- 보존 대상: 직접 만든 확장·명령 파일(extensions, commands, themes)과 설치된 플러그인은 유지됩니다. 한국어 팩을 포함해 설치된 플러그인은 유지되며 재실행 후에도 그대로 동작합니다.
- 초기화 범위 한계: unset은 전역 레이어만 지웁니다. 프로젝트 설정(`.omp/`)과 환경 변수로 정해진 값은 그대로 적용될 수 있습니다.

## 안전 설계

- 확장 로드·핸들러·번역 함수 전체가 `try/catch`로 격리됩니다. 실패하면 영어 원문이 그대로 보일 뿐입니다.
- `translations.json`이 깨져도 이전 번역을 유지하고 재시작 시에는 영어로 폴백합니다.
- 설정 문구 패치는 적용 실패 시 부분 교체를 전부 되돌리고, `/ko off` 시 원래 디스크립터로 복원합니다.
- omp가 업데이트되어 문구가 바뀌면 바뀐 항목만 자동으로 영어 폴백됩니다. CLI는 영향받지 않습니다.
- `omp plugin uninstall omp-i18n-ko` + omp 재시작이면 흔적이 남지 않습니다.

## 번역 수정

`src/translations.json`(슬래시 메뉴)을 편집한 뒤 omp에서 `/ko reload`를 실행하세요. `src/ko-data`의 설정 번역도 같은 명령으로 다시 로드해 패치에 즉시 반영됩니다.

매칭은 전부 전체 문자열 매칭이며 부분 치환은 없습니다:

| 키 | 용도 |
| --- | --- |
| `exact` | 정적 설명문 전체 매칭 |
| `labels` | 동적 `Label: state` 문자열의 라벨 |
| `state` / `statePatterns` | 상태값 (고정값 / 정규식) |
| `suffixes` | 문자열 끝 접미사 (예: ` (current)` → ` (현재)`) |

기준 버전: **omp v19.4.4** (2026-12-05). 테스트: `bun test`.

## License

MIT. 소스·이슈: [GitHub](https://github.com/allbegray/omp-i18n-ko). 이 프로젝트는 [omp(oh-my-pi)](https://omp.sh)와 별개의 독립 확장이며 omp 팀과 무관합니다.
