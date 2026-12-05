# 재발 방지 기록

omp-i18n-ko에서 반복된 실수와 재발 방지 검사를 기록한다. 작업 시작 시 `AGENTS.md`와 함께 읽는다. 같은 실수가 다시 나오면 해당 항목에 실제 사례와 검사 방법을 추가한다. 자동 검사로 옮길 수 있는 항목은 테스트를 먼저 만든다.

## L1. 번역 테이블에 넣었으면 화면에도 나온다고 가정했다

- 사례. `translations.json`에 멘션 문자열 7건을 추가했지만, omp 19.4.4 컴포저의 기본 `@` 팔레트는 `trySyncMentionCompletion`과 `getMentionSuggestions`를 먼저 호출해 `getSuggestions` 래퍼를 거치지 않았다. 표에는 번역이 있었고 화면에는 영어가 남았다. 그 뒤 `items`를 번역해도 팔레트는 `snapshot.mention.pickerItems`를 렌더해 `detail`, `facts`, `badges`가 다시 영어로 남았다.
- 원인. 번역 함수 단위 테스트만 보고 실제 provider 메서드와 렌더 필드를 확인하지 않았다.
- 방지. autocomplete 변경은 `addAutocompleteProvider` 팩토리를 통해 다음 메서드를 모두 호출해 확인한다. `getSuggestions`, `trySyncSlashCompletion`, `trySyncMentionCompletion`, `getMentionSuggestions`, `trySyncModelMentionCompletion`, `getForceFileSuggestions`. 표 항목 수가 아니라 화면에 나오는 item의 `description`, `nativeDetail`, `state`와 picker row의 `detail`, `facts`, `badges`를 검사한다.

## L2. 설정 커버리지를 라벨·설명만으로 셌다

- 사례. 518/518 라벨·설명을 확인했지만 옵션 값 89개가 매칭되지 않았고, 옵션 설명 14개가 빠졌다.
- 원인. 설정 단위와 옵션 단위를 같은 감사로 취급했다.
- 방지. 설정 감사는 `id`, `label`, `description`, `warning`, `group`, `options.label`, `options.description`, `enumValues`를 각각 센다. 호스트 `ui.options` 값과 ko-data 옵션 키를 전수 비교한다.
- 이번 조치. 19.4.4에서 빠진 옵션 설명 14건을 채우고, 숫자·고유명만 남겼다.

## L3. 옵션 데이터는 설정 데이터와 다른 주기로 바뀐다

- 사례. 19.4.4에서 `tts.localVoice`·`speech.voice`가 Kokoro 음성에서 Phonon 음성으로 바뀌었고, `providers.fetch.auto` 우선순위와 `tts.localSpeed`·`speech.speed` 제한도 바뀌었다. ko-data는 이전 값을 유지했다.
- 원인. 새 설정 id만 확인하고 기존 설정의 옵션 값과 설명 변경을 확인하지 않았다.
- 방지. omp 버전업 때 `ui.options` 배열과 `enumValues`를 호스트 소스에서 다시 뽑고, 새 값·사라진 값·의미가 바뀐 설명을 따로 비교한다. 라벨만 보고 설명을 건너뛰지 않는다.
- 이번 조치. `providers.fetch`, TTS·음성 목록과 속도, `snapcompact.shape`, `disassembler.backend`, `tui.autoGraph`, `tui.titleSpinner`, `tui.maxFps`를 19.4.4에 맞췄다.

## L4. "전수 감사"를 한 경로에서 끝냈다

- 사례. 슬래시 메뉴 설명 222개는 모두 번역됐지만, 멘션 팔레트와 설정 옵션 설명은 다른 경로라 빠졌다.
- 원인. 감사 범위를 UI 경로 목록으로 나누지 않았다.
- 방지. 감사 시작 시 경로 목록을 만든다. 슬래시 메뉴, 인자 완성, 통합 멘션, 모델 멘션, 파일 강제 완성, 설정 패널(라벨·설명·경고·옵션·섹션), 상태 문자열, 알림, 확인 대화. 각 경로에 실제 렌더 증거나 provider 호출 증거를 붙인다.

## L5. 두 번째 진입점을 건너뛰는 로드 경로를 문서에 남겼다

- 사례. `README.md`의 `omp -e src/index.ts`와 수동 심링크는 `settings-entry.ts`를 로드하지 않아 설정 패널이 영어로 남았다. `omp install`만 두 진입점을 모두 로드한다. 이 항목을 쓰면서 README에 두 진입점 로드 명령과 수동 심링크의 제한을 명시했다.
- 원인. 설치 경로와 일회성 로드 경로를 같은 기능으로 취급했다.
- 방지. 모든 설치·개발·일회성 로드 경로에서 두 진입점이 로드되는지 확인한다. `/ko status`의 설정 문구 수가 0이면 패치 진입점이 빠진 것이다. 문서에 제한을 쓰거나 두 진입점을 함께 로드하는 래퍼를 제공한다.

## L6. 호스트 경로 헬퍼를 시그니처대로 호출하지 않았다

- 사례. `src/ko/factory-reset.ts`가 `getMCPConfigPath()`를 인자 없이 호출해 프로젝트 `.omp/mcp.json`을 얻었고, `insideAgent` 가드가 이를 거부해 사용자 `mcp.json`을 지우지 못했다. XDG로 리다이렉트된 데이터 디렉터리와 이름이 다른 커스텀 agent dir도 같은 가드가 거부했다.
- 원인. 반환 경로를 실제 값으로 확인하지 않고 함수 이름만 믿었다.
- 방지. 호스트 경로 헬퍼를 호출하는 기능은 실제 `dirs` 모듈로 반환값을 덤프해 확인한다. XDG와 커스텀 agent dir처럼 경로가 밖으로 리다이렉트되는 설정도 시험한다.
- 이번 조치. 공장 초기화 기능 자체를 제거했다. 같은 원칙은 남은 경로 헬퍼 호출에 적용한다.

## L7. 표시형 변환을 괄호 없는 원문만 시험했다

- 사례. `Rules (TTSR)`이 `규칙 (TTSR) (Rules (TTSR))`로 렌더링됐다.
- 원인. `groupDisplay`가 한국어와 영어가 다르면 무조건 영어를 괄호로 덧붙였다.
- 방지. 섹션명 변환 테스트에 괄호 포함 원문, 한국어와 영어가 같은 원문, 한국어에 ASCII 식별자가 있는 원문을 넣는다. 결과 슬러그가 비지 않고 섹션끼리 겹치지 않는지 확인한다.
- 이번 조치. `chrome.json`의 Rules 번역을 `규칙`으로 바꿔 `규칙 (Rules (TTSR))`로 표시하게 했다.

## L8. 새 문자열에 문체 검사를 다시 하지 않았다

- 사례. D24 경고가 `있을 수 있습니다`로 끝났고, 공장 초기화 확인이 `계속할까요?`와 `정말로 초기화할까요?`를 썼다. D15는 합쇼체와 해요체를 금지한다.
- 원인. JSON 데이터만 검사하고 `src/*.ts`의 사용자 문구는 보지 않았다.
- 방지. `rg -n '까요|해요|습니다|입니다|됩니다|하세요|세요' src`로 코드 문자열까지 검사한다. 새 경고·확인·알림은 명사형으로 쓴다.
- 이번 조치. 외부 사고 경고를 명사형으로 고쳤고, 공장 초기화 확인 문구는 기능 제거로 사라졌다.

## L9. 문서의 예외 목록을 코드와 같이 갱신하지 않았다

- 사례. `AGENTS.md`는 호스트 예외를 `config/registry`와 `config/settings-defs`만 들었다. 한때 `src/ko/factory-reset.ts`가 동적 `config/settings`와 `pi-utils/dirs`를 더 썼고, 그 기능을 제거하면서 예외 목록도 다시 줄였다. D19는 enum 20개를 합성한다고 적었지만 실제 합성은 ko 옵션이 있는 4개뿐이다.
- 원인. 코드 변경과 문서 갱신을 다른 작업으로 봤다.
- 방지. 호스트 리터럴, 진입점, 옵션 합성 범위가 바뀌면 `AGENTS.md`와 `DECISIONS.md`를 같은 커밋에서 고친다. 문서의 숫자는 실제 덤프나 테스트 출력에서 다시 센다.

## L10. 스크래치 프로브의 실패를 제품 실패로 읽었다

- 사례. 오래된 TUI 프로브가 순수 한국어 섹션명(`테마`)을 기대해 혼합 표시(`테마 (Theme)`)에서 실패했다. 제품은 정상이었다.
- 원인. 프로브의 가정이 현재 설계와 맞는지 확인하지 않았다.
- 방지. 프로브가 실패하면 먼저 관측 방법을 의심한다. 새 dump나 실제 화면으로 다시 확인하고, 통과한 프로브만 증거로 쓴다.

## 릴리스 전 체크

아래 검사는 아직 일부만 자동화돼 있다. 테스트로 옮긴 항목은 `bun test`가 대신한다. 옮기지 못한 항목은 릴리스마다 직접 실행한다.

1. `bun test`를 실행한다.
2. `omp --mode rpc --no-ui`로 부팅해 `ready` 1, `extension_error` 0, `/ko` 카탈로그를 확인한다.
3. 실제 레지스트리를 패치한 뒤 518개 id, 라벨·설명·경고·옵션·섹션을 ko-data와 전수 비교한다.
4. autocomplete 6개 메서드 경로를 가짜 provider로 확인한다.
5. 삭제한 기능의 참조가 코드·문서에 남아 있지 않은지 `rg`로 확인한다.
6. `rg` 문체 검사를 실행한다.
