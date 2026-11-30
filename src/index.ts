/**
 * omp-i18n-ko — Korean UI language pack for omp (oh-my-pi).
 *
 * Built strictly on the official extension API. Design constraint from
 * DECISIONS.md: this extension must NEVER break the host. Every failure path
 * degrades silently to the original English string, and removing the
 * extension leaves no trace behind.
 *
 * What it does:
 * - wraps the editor autocomplete provider (official `addAutocompleteProvider`
 *   factory contract) and translates each item's `description`,
 *   `nativeDetail`, and `state` fields;
 * - sets the working message to "생각 중…";
 * - registers `/ko` (toggle / on / off / status / reload; default ON);
 * - shows `/settings` rows (labels, descriptions, option labels) in Korean by
 *   swapping the registry definitions' `ui` strings in memory
 *   (`./ko/settings-registry`, DECISIONS.md D16). Tabs, section names and
 *   footer hints are drawn by the host and stay English.
 *
 * Command names, model ids, MCP/SSH/LSP and other executable identifiers are
 * never touched. Translated text annotates command/feature keywords as
 * `한국어(english)` (e.g. "설정(settings) 메뉴 열기") so the original command
 * stays recognizable for typing.
 */
import { readdir, readFile, realpath } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { applyPatches, loadRegistrySettings, planPatches, type Patch, type SettingsTranslations } from "./ko/settings-registry";
import { createTranslator, type TranslationTable, type Translator } from "./translate";

// ---------------------------------------------------------------------------
// Minimal structural types.
//
// We intentionally do not import from `@oh-my-pi/*`: omp injects the real
// ExtensionAPI at runtime, and keeping the pack dependency-free means it can
// load from any extensions directory. Types below only describe the slice of
// the official API this pack touches (verified against omp v18.11.1).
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

interface UIContextLike {
  addAutocompleteProvider?(factory: (current: AutocompleteProviderLike) => AutocompleteProviderLike): void;
  setWorkingMessage?(message?: string): void;
  notify?(message: string, type?: "info" | "warning" | "error"): void;
}

interface HandlerContextLike {
  ui?: UIContextLike;
}

interface ExtensionPiLike {
  on(event: string, handler: (event: unknown, ctx: HandlerContextLike) => unknown): void;
  registerCommand(
    name: string,
    options: { description?: string; handler: (args: string, ctx: HandlerContextLike) => unknown },
  ): void;
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const WORKING_MESSAGE = "생각 중…";
const USAGE = "사용법: /ko [toggle|on|off|status|reload] (기본: toggle)";

let translator: Translator | null = null;
let enabled = true; // D3: language pack defaults to ON.

/** UI contexts we already hooked, so repeated session_start stays idempotent. */
const registeredUis = new WeakSet<object>();

/** Planned `/settings` string swaps; null until the registry has been read. */
let settingsPatches: Patch[] | null = null;
/** Why the registry could not be read, for `/ko status`. */
let settingsError = "";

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

// ---------------------------------------------------------------------------
// Settings translation data (src/ko-data/*.json)
// ---------------------------------------------------------------------------

/**
 * Merge every `ko-data/*.json` file (one per settings tab) into one id-keyed
 * table. Keys starting with `_` are comments. Missing or broken files are
 * skipped; their settings stay English.
 */
async function loadSettingsData(): Promise<SettingsTranslations> {
  const selfPath = fileURLToPath(import.meta.url);
  const dirs = [dirname(selfPath)];
  try {
    const realSelf = await realpath(selfPath);
    if (realSelf !== selfPath) dirs.push(dirname(realSelf));
  } catch {
    // realpath unavailable — keep the direct candidate only.
  }

  for (const dir of dirs) {
    try {
      const dataDir = join(dir, "ko-data");
      const data: SettingsTranslations = {};
      for (const file of await readdir(dataDir)) {
        if (!file.endsWith(".json")) continue;
        try {
          const parsed = JSON.parse(await readFile(join(dataDir, file), "utf8")) as Record<string, unknown>;
          for (const [key, value] of Object.entries(parsed)) {
            if (key.startsWith("_") || !value || typeof value !== "object") continue;
            data[key] = value as SettingsTranslations[string];
          }
        } catch {
          // A broken file never blocks the others.
        }
      }
      if (Object.keys(data).length > 0) return data;
    } catch {
      // Try the next candidate directory.
    }
  }
  return {};
}

/**
 * (Re)plan the `/settings` swaps from disk and apply the current on/off
 * state. The previous swaps are reverted first so a reload never stacks.
 */
async function reloadSettingsPatches(): Promise<void> {
  if (settingsPatches) applyPatches(settingsPatches, false);
  settingsPatches = null;
  const settings = loadRegistrySettings();
  if (typeof settings === "string") {
    settingsError = settings;
    return;
  }
  settingsError = "";
  settingsPatches = planPatches(settings, await loadSettingsData());
  applyPatches(settingsPatches, enabled);
}

function applySettingsPatches(on: boolean): void {
  if (settingsPatches) applyPatches(settingsPatches, on);
}

function settingsStatusText(): string {
  return settingsPatches ? `설정 문구 ${settingsPatches.length}개` : `설정 번역 사용 불가 (${settingsError})`;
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
// UI helpers (all no-throw)
// ---------------------------------------------------------------------------

function notifyOn(ctx: { ui?: UIContextLike } | undefined, message: string, type?: "info" | "warning" | "error"): void {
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
// Extension entry point
// ---------------------------------------------------------------------------

export default function ompI18nKo(pi: ExtensionPiLike): void {
  pi.on("session_start", async (_event, ctx) => {
    try {
      if (!translator) await reloadTranslator();
      if (!settingsPatches) await reloadSettingsPatches();
      registerProvider(ctx);
      if (enabled) applyWorkingMessage(ctx, true);
    } catch {
      // Never break session start.
    }
  });

  pi.registerCommand("ko", {
    description: "한국어 UI (on/off/status/reload)",
    handler: async (args, ctx) => {
      try {
        const arg = (args ?? "").trim().toLowerCase();

        if (arg === "on") {
          enabled = true;
          applyWorkingMessage(ctx, true);
          applySettingsPatches(true);
          notifyOn(ctx, "한국어 UI: 켜짐 (다음 메뉴 렌더부터 적용)");
          return;
        }
        if (arg === "off") {
          enabled = false;
          applyWorkingMessage(ctx, false);
          applySettingsPatches(false);
          notifyOn(ctx, "한국어 UI: 꺼짐 (영어 원문 표시)");
          return;
        }
        if (arg === "status") {
          const size = translator?.size ?? 0;
          const settingsText = settingsStatusText();
          notifyOn(
            ctx,
            size > 0
              ? `한국어 UI: ${enabled ? "켜짐" : "꺼짐"} · 번역 ${size}개 · ${settingsText} · 번역 기준 omp v18.11.1`
              : "한국어 UI: 번역 테이블 없음 (translations.json 로드 실패)",
          );
          return;
        }
        if (arg === "reload") {
          const loaded = await reloadTranslator();
          await reloadSettingsPatches();
          const settingsText = settingsStatusText();
          if (!loaded) notifyOn(ctx, `번역 테이블 다시 로드 실패 (이전 번역 유지) · ${settingsText}`, "warning");
          else notifyOn(ctx, `번역 테이블 다시 로드됨 (${loaded.size}개) · ${settingsText}`);
          return;
        }
        if (arg && arg !== "toggle") {
          notifyOn(ctx, USAGE, "warning");
          return;
        }

        enabled = !enabled;
        applyWorkingMessage(ctx, enabled);
        applySettingsPatches(enabled);
        notifyOn(ctx, `한국어 UI: ${enabled ? "켜짐" : "꺼짐"}`);
      } catch (error) {
        notifyOn(ctx, `omp-i18n-ko 오류: ${String(error)}`, "error");
      }
    },
  });
}
