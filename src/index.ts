/**
 * omp-i18n-ko — Korean UI language pack for omp (oh-my-pi).
 *
 * Design constraint from DECISIONS.md: this extension must NEVER break the
 * host. Every failure path degrades silently to the original English text,
 * and `/ko off` restores the exact originals.
 *
 * What it does:
 * - wraps the editor autocomplete provider (official `addAutocompleteProvider`
 *   factory contract) and translates each item's `description`,
 *   `nativeDetail`, and `state` fields;
 * - sets the working message to "생각 중…";
 * - patches the settings registry's label/description/option strings in
 *   memory (`./ko/settings-patch`, fed by the isolated second entry
 *   `./settings-entry`), so the built-in `/settings` panel itself renders
 *   in Korean with every host feature (previews, plugins page, editors)
 *   intact. Tab names, the panel title, and footer chrome stay English
 *   (D21/D22 limitation); section names use the mixed Korean (English)
 *   display form via `ui.group` + `TAB_GROUPS` patching;
 * - registers `/ko` (toggle / on / off / status / reload / factoryreset;
 *   default ON). Factory reset unsets every setting and wipes data files
 *   behind two confirm dialogs (`./ko/factory-reset`, dynamically imported).
 *
 * This entry point contains NO static host literal imports: a future host
 * subpath removal must degrade only the settings patch (the isolated
 * second entry), never the slash-menu translation.
 *
 * Command names, model ids, MCP/SSH/LSP and other executable identifiers are
 * never touched. Translated text annotates command/feature keywords as
 * `한국어(english)` (e.g. "설정(settings) 메뉴 열기") so the original command
 * stays recognizable for typing.
 */
import { readFile, readdir, realpath } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createTranslator, type TranslationTable, type Translator } from "./translate";
import {
  applySettingsPatch,
  restoreSettingsPatch,
  settingsPatchStatus,
  type SettingsKoData,
} from "./ko/settings-patch";
import type { FactoryResetResult } from "./ko/factory-reset";

// ---------------------------------------------------------------------------
// Minimal structural types.
//
// We intentionally do not import host modules here: omp injects the
// real ExtensionAPI at runtime, and keeping this entry free of host literals
// means it loads from any extensions directory. Types below only describe
// the slice of the official API this pack touches (verified against omp
// v19.4.4). `./ko/settings-patch` and `./ko/factory-reset` are likewise
// host-literal-free at the top level.
// ---------------------------------------------------------------------------

interface AutocompleteItemLike {
  description?: string;
  nativeDetail?: string;
  state?: string;
  [key: string]: unknown;
}

interface AutocompleteResultLike {
  items: AutocompleteItemLike[];
  prefix: string;
}

interface AutocompleteProviderLike {
  getSuggestions?: (...args: unknown[]) => Promise<AutocompleteResultLike | null>;
  trySyncSlashCompletion?: (...args: unknown[]) => AutocompleteResultLike | null;
  [key: string]: unknown;
}

type NotifyType = "info" | "warning" | "error";

interface UIContextLike {
  addAutocompleteProvider?(factory: (current: AutocompleteProviderLike) => AutocompleteProviderLike): void;
  setWorkingMessage?(message?: string): void;
  notify?(message: string, type?: NotifyType): void;
  confirm?(title: string, message: string, options?: unknown): Promise<boolean>;
  custom?: unknown;
}

interface HandlerContextLike {
  ui?: UIContextLike;
  mode?: string;
  cwd?: string;
  shutdown?(): unknown;
  models?: { list?(): unknown; current?(): unknown };
  model?: unknown;
}

interface ExtensionPiLike {
  on(event: string, handler: (event: unknown, ctx: HandlerContextLike) => unknown): void;
  registerCommand(
    name: string,
    options: { description?: string; handler: (args: string, ctx: HandlerContextLike) => unknown },
  ): void;
  /** Merged package namespace of the host (`pi.pi`), kept for structural parity. */
  pi?: { settings?: unknown } & Record<string, unknown>;
  getThinkingLevel?(): unknown;
  setThinkingLevel?(level: string): void;
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const WORKING_MESSAGE = "생각 중…";
const USAGE = "사용법: /ko [toggle|on|off|status|reload|factoryreset] (기본: toggle)";

let translator: Translator | null = null;
let enabled = true; // D3: language pack defaults to ON.

/** UI contexts we already hooked, so repeated session_start stays idempotent. */
const registeredUis = new WeakSet<object>();

function activeTranslator(): Translator | null {
  return enabled ? translator : null;
}

// ---------------------------------------------------------------------------
// Translation table loading
// ---------------------------------------------------------------------------

async function readTranslationsRaw(): Promise<string> {
  const selfPath = fileURLToPath(import.meta.url);
  const candidates = [fileURLToPath(new URL("./translations.json", import.meta.url))];

  // When index.ts is loaded through a symlink (the recommended install), the
  // module URL may point at the extensions directory instead of the repo, so
  // also try next to the resolved real location of this file.
  try {
    const realSelf = await realpath(selfPath);
    if (realSelf !== selfPath) candidates.push(join(dirname(realSelf), "translations.json"));
  } catch {
    // realpath unavailable — keep the direct candidate only.
  }

  let lastError: unknown;
  for (const path of candidates) {
    try {
      return await readFile(path, "utf8");
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("translations.json not found");
}

async function loadTranslator(): Promise<Translator | null> {
  try {
    const parsed = JSON.parse(await readTranslationsRaw()) as TranslationTable;
    const next = createTranslator(parsed);
    return next.size > 0 ? next : null;
  } catch {
    return null;
  }
}

/** Load or reload the table; keeps the previous table when loading fails. */
async function reloadTranslator(): Promise<Translator | null> {
  const next = await loadTranslator();
  if (next) translator = next;
  return next;
}

// ---------------------------------------------------------------------------
// Settings translation data (src/ko-data/*.json, settings files only)
// ---------------------------------------------------------------------------

let settingsData: SettingsKoData | null = null;

/**
 * Load every `ko-data/*.json` file next to translations.json: per-tab files
 * hold per-setting translations, and `chrome.json` contributes only its
 * `groups` pairs (English -> Korean section names; its other sections stay
 * unused). Missing or broken files are skipped — every setting then falls
 * back to its original English text.
 */
async function loadSettingsData(): Promise<SettingsKoData | null> {
  const selfPath = fileURLToPath(import.meta.url);
  const dirs = [dirname(fileURLToPath(new URL("./translations.json", import.meta.url)))];
  try {
    const realSelf = await realpath(selfPath);
    if (realSelf !== selfPath) dirs.push(dirname(realSelf));
  } catch {
    // realpath unavailable — keep the direct candidate only.
  }

  for (const dir of dirs) {
    try {
      const dataDir = join(dir, "ko-data");
      const files = await readdir(dataDir);
      const settings: Record<string, unknown> = {};
      const groups: Record<string, string> = {};
      for (const file of files) {
        if (!file.endsWith(".json")) continue;
        if (file === "chrome.json") {
          try {
            const parsed = JSON.parse(await readFile(join(dataDir, file), "utf8")) as Record<string, unknown>;
            const pairs = parsed.groups;
            if (Array.isArray(pairs)) {
              for (const pair of pairs) {
                if (!Array.isArray(pair)) continue;
                const [english, korean] = pair;
                if (typeof english === "string" && english.length > 0 && typeof korean === "string" && korean.length > 0) {
                  groups[english] = korean;
                }
              }
            }
          } catch {
            // A broken chrome table only loses section-name translation.
          }
          continue;
        }
        try {
          const parsed = JSON.parse(await readFile(join(dataDir, file), "utf8")) as Record<string, unknown>;
          for (const [key, value] of Object.entries(parsed)) {
            if (key.startsWith("_") || !value || typeof value !== "object") continue;
            settings[key] = value;
          }
        } catch {
          // A broken file never blocks the others.
        }
      }
      if (Object.keys(settings).length > 0) {
        const data: SettingsKoData = { settings: settings as SettingsKoData["settings"] };
        if (Object.keys(groups).length > 0) data.groups = groups;
        return data;
      }
    } catch {
      // Try the next candidate directory.
    }
  }
  return null;
}

async function ensureSettingsData(): Promise<SettingsKoData | null> {
  if (!settingsData) {
    try {
      settingsData = await loadSettingsData();
    } catch {
      // Settings data stays absent; the patch path degrades to English.
    }
  }
  return settingsData;
}

// ---------------------------------------------------------------------------
// UI helpers (all no-throw)
// ---------------------------------------------------------------------------

function notifyOn(ctx: { ui?: UIContextLike } | undefined, message: string, type?: NotifyType): void {
  try {
    ctx?.ui?.notify?.(message, type);
  } catch {
    // Notifications are best-effort.
  }
}

function applyWorkingMessage(ctx: { ui?: UIContextLike } | undefined, on: boolean): void {
  try {
    const ui = ctx?.ui;
    if (!ui?.setWorkingMessage) return;
    if (on) ui.setWorkingMessage(WORKING_MESSAGE);
    else ui.setWorkingMessage(); // no argument restores the built-in default
  } catch {
    // Ignore — the default message stays.
  }
}

/** (Re)apply the settings patch from current data. Best-effort, never throws. */
async function refreshSettingsPatch(): Promise<void> {
  try {
    await ensureSettingsData();
    restoreSettingsPatch();
    applySettingsPatch(settingsData);
  } catch {
    // Patch unavailable: the built-in panel stays English.
  }
}

// ---------------------------------------------------------------------------
// Autocomplete provider wrapping
// ---------------------------------------------------------------------------

function translateResult(result: AutocompleteResultLike | null, t: Translator): AutocompleteResultLike | null {
  if (!result || !Array.isArray(result.items)) return result;
  try {
    return {
      ...result,
      items: result.items.map(item => {
        try {
          return t.translateItem(item);
        } catch {
          return item;
        }
      }),
    };
  } catch {
    return result;
  }
}

/**
 * Wrap the provider with a Proxy so every other method (applyCompletion,
 * getInlineHint, future additions) keeps working untouched — the pack can
 * only translate items that pass through the suggestion feed.
 */
function makeProvider(current: AutocompleteProviderLike): AutocompleteProviderLike {
  return new Proxy(current, {
    get(target, prop) {
      const orig = Reflect.get(target, prop, target) as unknown;
      if (typeof orig !== "function") return orig;

      if (prop === "getSuggestions") {
        return (...args: unknown[]) => {
          const t = activeTranslator();
          if (t) {
            // Translate interim results too, if the caller listens for them.
            const maybePartial = args[4];
            if (typeof maybePartial === "function") {
              const userPartial = maybePartial as (result: AutocompleteResultLike) => void;
              args[4] = (result: AutocompleteResultLike) => {
                try {
                  userPartial(translateResult(result, t) ?? result);
                } catch {
                  try {
                    userPartial(result);
                  } catch {
                    /* caller's own error */
                  }
                }
              };
            }
          }
          const out = (orig as (...a: unknown[]) => Promise<AutocompleteResultLike | null>).apply(target, args);
          if (!t) return out;
          return out.then(result => translateResult(result, t));
        };
      }

      if (prop === "trySyncSlashCompletion") {
        return (...args: unknown[]) => {
          const result = (orig as (...a: unknown[]) => AutocompleteResultLike | null).apply(target, args);
          const t = activeTranslator();
          return t ? translateResult(result, t) : result;
        };
      }

      return (orig as (...a: unknown[]) => unknown).bind(target);
    },
  });
}

function registerProvider(ctx: { ui?: UIContextLike } | undefined): void {
  const ui = ctx?.ui;
  if (!ui || typeof ui.addAutocompleteProvider !== "function") return;
  if (registeredUis.has(ui)) return;
  try {
    ui.addAutocompleteProvider(current => {
      try {
        return makeProvider(current);
      } catch {
        return current;
      }
    });
    registeredUis.add(ui);
  } catch {
    // Older/newer hosts without this hook: silently skip.
  }
}

// ---------------------------------------------------------------------------
// Factory reset (`/ko factoryreset`)
// ---------------------------------------------------------------------------

async function runFactoryResetCommand(ctx: HandlerContextLike): Promise<void> {
  await ensureSettingsData();
  const ui = ctx.ui;
  if (!ui || typeof ui.confirm !== "function") return;

  const first = await ui.confirm(
    "공장 초기화",
    "모든 설정을 처음 설치 상태(기본값)로 되돌리고, 저장된 데이터(인증 정보·세션 기록·통계·캐시·스킬)를 지웁니다. 설치된 플러그인은 유지됩니다. 되돌릴 수 없습니다. 계속할까요?",
  );
  if (!first) return;

  const second = await ui.confirm(
    "공장 초기화 확인",
    "정말로 초기화할까요? 완료 후 omp가 종료되며, 다시 실행하면 처음 설치한 것처럼 시작합니다.",
  );
  if (!second) return;

  let runFactoryReset: () => Promise<FactoryResetResult>;
  try {
    const mod = await import("./ko/factory-reset");
    runFactoryReset = mod.runFactoryReset;
  } catch {
    notifyOn(ctx, "공장 초기화 모듈 사용 불가", "warning");
    return;
  }

  const result = await runFactoryReset();
  let message = `공장 초기화 완료 (설정 ${result.settingsOk}개 · 파일 ${result.filesOk}개 삭제)`;
  if (result.settingsFailed > 0) message += ` · 실패 설정 ${result.settingsFailed}개`;
  if (result.filesFailed > 0) message += ` · 실패 파일 ${result.filesFailed}개`;
  if (result.filesSkipped) message += " · 파일 대상 없음";
  notifyOn(ctx, message);

  try {
    ctx.shutdown?.();
  } catch {
    // Shutdown is best-effort; the reset itself already happened.
  }
}

// ---------------------------------------------------------------------------
// Extension entry point
// ---------------------------------------------------------------------------

export default function ompI18nKo(pi: ExtensionPiLike): void {
  pi.on("session_start", async (_event, ctx) => {
    try {
      if (!translator) await reloadTranslator();
      await ensureSettingsData();
      registerProvider(ctx);
      if (enabled) applyWorkingMessage(ctx, true);
    } catch {
      // Never break session start.
    }
    try {
      if (enabled) {
        restoreSettingsPatch();
        applySettingsPatch(settingsData);
      }
    } catch {
      // Patch unavailable: slash-menu translation still applies.
    }
  });

  pi.registerCommand("ko", {
    description: "한국어 UI (on/off/status/reload/factoryreset)",
    handler: async (args, ctx) => {
      try {
        const arg = (args ?? "").trim().toLowerCase();

        if (arg === "on") {
          enabled = true;
          applyWorkingMessage(ctx, true);
          await refreshSettingsPatch();
          notifyOn(ctx, "한국어 UI: 켜짐 (다음 메뉴 렌더부터 적용)");
          return;
        }
        if (arg === "off") {
          enabled = false;
          try {
            restoreSettingsPatch();
          } catch {
            // English restore is best-effort.
          }
          applyWorkingMessage(ctx, false);
          notifyOn(ctx, "한국어 UI: 꺼짐 (영어 원문 표시)");
          return;
        }
        if (arg === "status") {
          const size = translator?.size ?? 0;
          const patchedCount = settingsPatchStatus().count;
          notifyOn(
            ctx,
            size > 0
              ? `한국어 UI: ${enabled ? "켜짐" : "꺼짐"} · 번역 ${size}개 · 설정 문구 ${patchedCount}개`
              : "한국어 UI: 번역 테이블 없음 (translations.json 로드 실패)",
          );
          return;
        }
        if (arg === "reload") {
          const loaded = await reloadTranslator();
          settingsData = (await loadSettingsData()) ?? settingsData;
          if (enabled) await refreshSettingsPatch();
          if (!loaded) {
            notifyOn(ctx, "번역 테이블 다시 로드 실패 (이전 번역 유지)", "warning");
            return;
          }
          const settingsCount = Object.keys(settingsData?.settings ?? {}).length;
          const status = settingsPatchStatus();
          const patched = status.registryAvailable ? ` · 설정 문구 ${status.count}개` : "";
          notifyOn(ctx, `번역 테이블 다시 로드됨 (${loaded.size}개) · 설정 번역 ${settingsCount}개${patched}`);
          return;
        }
        if (arg === "factoryreset") {
          await runFactoryResetCommand(ctx);
          return;
        }
        if (arg && arg !== "toggle") {
          notifyOn(ctx, USAGE, "warning");
          return;
        }

        enabled = !enabled;
        applyWorkingMessage(ctx, enabled);
        if (enabled) await refreshSettingsPatch();
        else restoreSettingsPatch();
        notifyOn(ctx, `한국어 UI: ${enabled ? "켜짐" : "꺼짐"}`);
      } catch (error) {
        notifyOn(ctx, `omp-i18n-ko 오류: ${String(error)}`, "error");
      }
    },
  });
}
