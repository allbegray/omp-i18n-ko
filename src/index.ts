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
 *   `nativeDetail`, `state`, and nested picker rows;
 * - sets the working message to "생각 중…";
 * - patches the settings registry's label/description/option strings in
 *   memory (`./ko/settings-patch`, fed by the isolated second entry
 *   `./settings-entry`), so the built-in `/settings` panel itself renders
 *   in Korean with every host feature (previews, plugins page, editors)
 *   intact. Tab names, the panel title, and footer chrome stay English
 *   (D21/D22 limitation); section names use the mixed Korean (English)
 *   display form via `ui.group` + `TAB_GROUPS` patching;
 * - registers `/ko` (toggle / on / off / status / reload; default ON).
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
// ---------------------------------------------------------------------------
// Minimal structural types.
//
// We intentionally do not import host modules here: omp injects the
// real ExtensionAPI at runtime, and keeping this entry free of host literals
// means it loads from any extensions directory. Types below only describe
// the slice of the official API this pack touches (verified against omp
// v19.4.4). `./ko/settings-patch` is likewise host-literal-free at the top
// level.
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
  [key: string]: unknown;
}

interface MentionCompletionLike {
  kind: string;
  suggestions?: AutocompleteResultLike;
  [key: string]: unknown;
}

interface AutocompleteProviderLike {
  getSuggestions?: (...args: unknown[]) => Promise<AutocompleteResultLike | null> | AutocompleteResultLike | null;
  trySyncSlashCompletion?: (...args: unknown[]) => AutocompleteResultLike | null;
  trySyncMentionCompletion?: (...args: unknown[]) => AutocompleteResultLike | null;
  getMentionSuggestions?: (...args: unknown[]) => Promise<AutocompleteResultLike | null> | AutocompleteResultLike | null;
  trySyncModelMentionCompletion?: (...args: unknown[]) => MentionCompletionLike;
  getForceFileSuggestions?: (...args: unknown[]) => Promise<AutocompleteResultLike | null> | AutocompleteResultLike | null;
  [key: string]: unknown;
}

type NotifyType = "info" | "warning" | "error";

interface UIContextLike {
  addAutocompleteProvider?(factory: (current: AutocompleteProviderLike) => AutocompleteProviderLike): void;
  setWorkingMessage?(message?: string): void;
  notify?(message: string, type?: NotifyType): void;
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
 * Read one `ko-data` directory. Missing or invalid entries are skipped in
 * lenient mode. `strict` returns null after any JSON read/parse failure, so
 * `/ko reload` can keep the previous translation data.
 */
export async function readSettingsDataDir(
  dataDir: string,
  strict = false,
): Promise<SettingsKoData | null> {
  let failed = false;
  try {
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
          failed = true;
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
        failed = true;
      }
    }
    if (strict && failed) return null;
    if (Object.keys(settings).length === 0) return null;
    const data: SettingsKoData = { settings: settings as SettingsKoData["settings"] };
    if (Object.keys(groups).length > 0) data.groups = groups;
    return data;
  } catch {
    return null;
  }
}

/**
 * Load the first usable `ko-data` directory next to the extension entry.
 * `strict` is used by `/ko reload` so a broken file never replaces a working
 * patch with partial data.
 */
async function loadSettingsData(strict = false): Promise<SettingsKoData | null> {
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
      const data = await readSettingsDataDir(join(dir, "ko-data"), strict);
      if (data) return data;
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

/** Translate every item in a suggestions result or unified-mention snapshot. */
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

/** Translate both the item list and the rendered picker rows of a unified-mention snapshot. */
function translateMentionSnapshot(
  snapshot: AutocompleteResultLike | null,
  t: Translator,
): AutocompleteResultLike | null {
  const translated = translateResult(snapshot, t);
  if (!translated) return translated;
  try {
    const mention = translated.mention;
    if (!mention || typeof mention !== "object" || Array.isArray(mention)) return translated;
    const palette = mention as Record<string, unknown>;
    const pickerItems = palette.pickerItems;
    if (!Array.isArray(pickerItems)) return translated;
    return {
      ...translated,
      mention: {
        ...palette,
        pickerItems: pickerItems.map(item => {
          if (!item || typeof item !== "object" || Array.isArray(item)) return item;
          try {
            return t.translatePickerItem(item as Record<string, unknown>);
          } catch {
            return item;
          }
        }),
      },
    };
  } catch {
    return translated;
  }
}

/** Translate the nested suggestions of `trySyncModelMentionCompletion`. */
function translateMentionCompletion(
  completion: MentionCompletionLike | null,
  t: Translator,
): MentionCompletionLike | null {
  if (!completion || completion.kind !== "matched" || !completion.suggestions) return completion;
  try {
    const suggestions = translateResult(completion.suggestions, t);
    return suggestions ? { ...completion, suggestions } : completion;
  } catch {
    return completion;
  }
}

/** Preserve a synchronous result, translate an asynchronous one. */
function translateAsync(
  out: Promise<AutocompleteResultLike | null> | AutocompleteResultLike | null,
  translate: (result: AutocompleteResultLike | null) => AutocompleteResultLike | null,
): Promise<AutocompleteResultLike | null> | AutocompleteResultLike | null {
  if (out && typeof (out as Promise<AutocompleteResultLike | null>).then === "function") {
    return (out as Promise<AutocompleteResultLike | null>).then(translate);
  }
  return translate(out as AutocompleteResultLike | null);
}

/** Wrap a streaming callback so every interim frame carries translated items. */
function wrapPartial<T>(partial: unknown, translate: (value: T) => T): unknown {
  if (typeof partial !== "function") return partial;
  return (value: T) => {
    try {
      (partial as (value: T) => void)(translate(value));
    } catch {
      try {
        (partial as (value: T) => void)(value);
      } catch {
        // Caller's own error.
      }
    }
  };
}

/**
 * Wrap the provider with a Proxy so every other method (applyCompletion,
 * getInlineHint, future additions) keeps working untouched. The host has
 * several item-bearing completion paths; all of them must pass through the
 * translator, not only the asynchronous getSuggestions feed.
 */
function makeProvider(current: AutocompleteProviderLike): AutocompleteProviderLike {
  return new Proxy(current, {
    get(target, prop) {
      const orig = Reflect.get(target, prop, target) as unknown;
      if (typeof orig !== "function") return orig;

      if (prop === "getSuggestions" || prop === "getForceFileSuggestions") {
        return (...args: unknown[]) => {
          const t = activeTranslator();
          if (t && prop === "getSuggestions") {
            args[4] = wrapPartial<AutocompleteResultLike>(args[4], result => translateResult(result, t) ?? result);
          }
          const out = (
            orig as (...a: unknown[]) => Promise<AutocompleteResultLike | null> | AutocompleteResultLike | null
          ).apply(target, args);
          return t ? translateAsync(out, result => translateResult(result, t)) : out;
        };
      }

      if (prop === "trySyncSlashCompletion") {
        return (...args: unknown[]) => {
          const result = (orig as (...a: unknown[]) => AutocompleteResultLike | null).apply(target, args);
          const t = activeTranslator();
          return t ? translateResult(result, t) : result;
        };
      }

      if (prop === "trySyncMentionCompletion") {
        return (...args: unknown[]) => {
          const result = (orig as (...a: unknown[]) => AutocompleteResultLike | null).apply(target, args);
          const t = activeTranslator();
          return t ? translateMentionSnapshot(result, t) : result;
        };
      }

      if (prop === "getMentionSuggestions") {
        return (...args: unknown[]) => {
          const t = activeTranslator();
          if (t) {
            args[4] = wrapPartial<AutocompleteResultLike>(
              args[4],
              result => translateMentionSnapshot(result, t) ?? result,
            );
          }
          const out = (
            orig as (...a: unknown[]) => Promise<AutocompleteResultLike | null> | AutocompleteResultLike | null
          ).apply(target, args);
          return t ? translateAsync(out, result => translateMentionSnapshot(result, t)) : out;
        };
      }

      if (prop === "trySyncModelMentionCompletion") {
        return (...args: unknown[]) => {
          const result = (orig as (...a: unknown[]) => MentionCompletionLike).apply(target, args);
          const t = activeTranslator();
          return t ? translateMentionCompletion(result, t) : result;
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
    description: "한국어 UI (on/off/status/reload)",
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
          const nextSettings = await loadSettingsData(true);
          if (nextSettings) settingsData = nextSettings;
          if (enabled) await refreshSettingsPatch();
          if (!loaded) {
            notifyOn(ctx, "번역 테이블 다시 로드 실패 (이전 번역 유지)", "warning");
            return;
          }
          const settingsCount = Object.keys(settingsData?.settings ?? {}).length;
          const status = settingsPatchStatus();
          const patched = status.registryAvailable ? ` · 설정 문구 ${status.count}개` : "";
          const settingsNote = nextSettings
            ? ` · 설정 번역 ${settingsCount}개`
            : " · 설정 번역 유지 (로드 실패)";
          notifyOn(
            ctx,
            `번역 테이블 다시 로드됨 (${loaded.size}개)${settingsNote}${patched}`,
            nextSettings ? undefined : "warning",
          );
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
