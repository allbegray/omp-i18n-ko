/**
 * Korean settings panel — this extension's own `ExtensionRows` overlay for omp.
 *
 * On omp 19.x the host settings component cannot be imported from an
 * extension (the loader only resolves specifiers in its bundled registry),
 * so this panel renders itself: a plain row list handed to `ctx.ui.custom`,
 * driven by the importable host settings registry
 * (`@oh-my-pi/pi-coding-agent/config/registry` and friends) with Korean
 * labels, descriptions and chrome from `src/ko-data`.
 *
 * Every host module is imported dynamically from the loader-resolvable
 * whitelist only, and every registry call is wrapped: any failure degrades
 * to the built-in English `/settings`, never a throw into the host.
 */

import { existsSync, rmSync } from "node:fs";
import { basename, isAbsolute, join, resolve, sep } from "node:path";
import { displayWidth } from "./line-translate";

type AnyRecord = Record<string, any>;

// ---------------------------------------------------------------------------
// Data shape (loaded from src/ko-data/*.json by index.ts)
// ---------------------------------------------------------------------------

/** Korean override for one option: a bare label, or label + description. */
export type OptionTranslation = string | { label?: string; description?: string };

export interface SettingsKoData {
  chrome?: {
    /** Title-line pairs ("Settings" -> "설정"). */
    title?: Array<[string, string]>;
    /** Tab-strip pairs ("Appearance" -> "모양"). */
    tabs?: Array<[string, string]>;
    /** Sidebar section names ("Theme" -> "테마"). */
    groups?: Array<[string, string]>;
    /** Free pairs applied on every line (submenu strings, option values). */
    pairs?: Array<[string, string]>;
    /** Pairs applied only on footer/hint rows (key glyph lines). */
    hintPairs?: Array<[string, string]>;
    /** Free regex patterns applied on every line, `$1`..`$9` supported. */
    patterns?: Array<[string, string]>;
  };
  settings?: Record<
    string,
    { label?: string; description?: string; options?: Record<string, OptionTranslation> }
  >;
}

// ---------------------------------------------------------------------------
// Panel model types
// ---------------------------------------------------------------------------

export interface PanelOption {
  value: string;
  label: string;
  description?: string;
}

export interface PanelEntry {
  id: string;
  type: string;
  tab: string;
  /** Section group within the tab; "" when ungrouped (renders first). */
  group: string;
  /** Korean label when a translation exists, else the host English label. */
  label: string;
  labelEn: string;
  /** Korean description (with env note) when translated, else English. */
  description: string;
  descriptionEn: string;
  options?: PanelOption[];
  /** Host declared `options: "runtime"` and no runtime list replaced it. */
  hasRuntimeOptions: boolean;
  enumValues?: readonly string[];
  isCredential: boolean;
  conditionName?: string;
  defaultValue?: unknown;
}

/** Read/write/parse against the host settings registry (stubbed in tests). */
export interface PanelStore {
  /** Layered value for display (never an env-supplied credential). */
  read(id: string): unknown;
  write(id: string, value: unknown): void;
  /** Remove the stored value so the setting falls back to its default. */
  unset(id: string): void;
  /** Parse editor text into a value; throws with a displayable message. */
  parseText(id: string, text: string): unknown;
}

/** Resolved host directory/db paths for the factory reset file wipe. */
export interface FactoryWipeInput {
  agentDir?: string;
  sessionsDir?: string;
  statsDbPath?: string;
  customSessionFilesDir?: string;
  blobsDir?: string;
  memoriesDir?: string;
  predictStateDir?: string;
  historyDbPath?: string;
  agentDbPath?: string;
  modelDbPath?: string;
  mcpConfigPath?: string;
}

export type FactoryDirs = FactoryWipeInput;

export interface PanelModel {
  entries: PanelEntry[];
  entriesByTab: Map<string, PanelEntry[]>;
  entriesById: Map<string, PanelEntry>;
  tabs: string[];
  tabGroups: Record<string, readonly string[]>;
  store: PanelStore;
  /** Every registered setting id (including non-UI/internal), for factory reset. */
  allSettingIds: readonly string[];
  factoryDirs?: FactoryDirs;
  conditions: Record<string, () => boolean>;
  onCommit?: (id: string, value: unknown) => void;
  tabLabel(tab: string): string;
  groupLabel(group: string): string;
}

/** English page label per tab id (host `ui/overlays/settings/pages.ts`). */
const TAB_PAGE_LABELS: Record<string, string> = {
  appearance: "Appearance",
  model: "Model",
  interaction: "Interaction",
  context: "Context",
  memory: "Memory",
  files: "Files",
  shell: "Shell",
  tools: "Tools",
  tasks: "Tasks",
  providers: "Providers",
};

function pairMap(pairs: Array<[string, string]> | undefined): Map<string, string> {
  const out = new Map<string, string>();
  for (const entry of pairs ?? []) {
    if (Array.isArray(entry) && typeof entry[0] === "string" && typeof entry[1] === "string") {
      out.set(entry[0], entry[1]);
    }
  }
  return out;
}

export interface PanelModelOptions {
  data?: SettingsKoData;
  conditions?: Record<string, () => boolean>;
  store: PanelStore;
  tabs?: readonly string[];
  tabGroups?: Record<string, readonly string[]>;
  onCommit?: (id: string, value: unknown) => void;
  allSettingIds?: readonly string[];
  factoryDirs?: FactoryDirs;
}

/** Build the view model over pre-built entries (visibility stays live). */
export function createPanelModel(entries: PanelEntry[], options: PanelModelOptions): PanelModel {
  const entriesByTab = new Map<string, PanelEntry[]>();
  const entriesById = new Map<string, PanelEntry>();
  for (const entry of entries) {
    entriesById.set(entry.id, entry);
    const list = entriesByTab.get(entry.tab);
    if (list) list.push(entry);
    else entriesByTab.set(entry.tab, [entry]);
  }
  const tabs =
    options.tabs && options.tabs.length > 0
      ? [...options.tabs]
      : [...new Set(entries.map(entry => entry.tab))];
  const tabKo = pairMap(options.data?.chrome?.tabs);
  const groupKo = pairMap(options.data?.chrome?.groups);
  return {
    entries,
    entriesByTab,
    entriesById,
    tabs,
    tabGroups: options.tabGroups ?? {},
    store: options.store,
    allSettingIds: options.allSettingIds ? [...options.allSettingIds] : entries.map(entry => entry.id),
    factoryDirs: options.factoryDirs,
    conditions: options.conditions ?? {},
    onCommit: options.onCommit,
    tabLabel: (tab: string) => tabKo.get(TAB_PAGE_LABELS[tab] ?? tab) ?? TAB_PAGE_LABELS[tab] ?? tab,
    groupLabel: (group: string) => groupKo.get(group) ?? group,
  };
}

// ---------------------------------------------------------------------------
// Module loading (dynamic, cached on success only, never fatal)
// ---------------------------------------------------------------------------

interface SettingsModules {
  defs: AnyRecord;
  registry: AnyRecord;
  allSettings: AnyRecord;
  settingsMod: AnyRecord;
  terminal: AnyRecord | null;
  session: AnyRecord | null;
  dirs: AnyRecord | null;
}

let modules: SettingsModules | null = null;
let moduleError = "";

/** Import the omp modules the panel needs. Safe to call repeatedly. */
export async function loadSettingsModules(): Promise<{ ok: boolean; error: string }> {
  if (modules) return { ok: true, error: "" };
  try {
    const [defs, registry, allSettings, settingsMod] = await Promise.all([
      import("@oh-my-pi/pi-coding-agent/config/settings-defs") as Promise<AnyRecord>,
      import("@oh-my-pi/pi-coding-agent/config/registry") as Promise<AnyRecord>,
      import("@oh-my-pi/pi-coding-agent/config/all-settings") as Promise<AnyRecord>,
      import("@oh-my-pi/pi-coding-agent/config/settings") as Promise<AnyRecord>,
    ]);
    const optional = async (load: () => Promise<AnyRecord>): Promise<AnyRecord | null> => {
      try {
        return await load();
      } catch {
        return null;
      }
    };
    const terminal = await optional(() => import("@oh-my-pi/pi-tui") as Promise<AnyRecord>);
    const session = await optional(
      () => import("@oh-my-pi/pi-tui/driver/session") as Promise<AnyRecord>,
    );
    const dirs = await optional(() => import("@oh-my-pi/pi-utils/dirs") as Promise<AnyRecord>);
    modules = { defs, registry, allSettings, settingsMod, terminal, session, dirs };
    return { ok: true, error: "" };
  } catch (error) {
    moduleError = error instanceof Error ? error.message : String(error);
    return { ok: false, error: moduleError };
  }
}

export function settingsPanelStatus(): { ready: boolean; error: string } {
  return { ready: modules !== null, error: moduleError };
}

// ---------------------------------------------------------------------------
// Data-layer helpers (ported from the pre-19 panel)
// ---------------------------------------------------------------------------

function isLimitRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPositiveLimit(limit: unknown): limit is number {
  return typeof limit === "number" && Number.isFinite(limit) && limit > 0;
}

/** Mirror of the host's `normalizeProviderMaxInFlightRequests`. */
function normalizeProviderLimits(value: unknown): Record<string, number> {
  const normalized: Record<string, number> = {};
  if (!isLimitRecord(value)) return normalized;
  for (const provider in value) {
    const limit = value[provider];
    if (isPositiveLimit(limit)) normalized[provider] = Math.max(1, Math.floor(limit));
  }
  return normalized;
}

/** Mirror of the host's `validateProviderMaxInFlightRequests`. */
function validateProviderLimits(value: unknown): Record<string, number> {
  if (isLimitRecord(value)) {
    const invalid: string[] = [];
    for (const provider in value) {
      if (!isPositiveLimit(value[provider])) invalid.push(provider);
    }
    if (invalid.length > 0) {
      throw new Error(`Provider request limits must be positive numbers: ${invalid.join(", ")}`);
    }
  }
  return normalizeProviderLimits(value);
}

/** Mirrors the host's env-note suffix, in Korean. */
function envNote(setting: AnyRecord): string {
  try {
    const name = setting?.envName;
    if (typeof name !== "string" || name.length === 0) return "";
    const value = typeof setting.envValue === "function" ? setting.envValue() : undefined;
    if (value === undefined) return "";
    return setting.envFallback
      ? ` 미설정 시 $${name}로 폴백.`
      : ` 설정 중에는 $${name}가 이 값을 덮어씀.`;
  } catch {
    return "";
  }
}

/**
 * Option labels keep the raw value checkable in the same shape as the slash
 * menu's `한국어(english)` pattern: `로컬(local)`. A label that already reads
 * as the value (case-insensitive) stays untouched, and a label ending in `)`
 * gets one space to avoid `)(` collisions.
 */
export function annotateValueLabel(value: string, label: string): string {
  const trimmed = label.trim();
  if (!trimmed || trimmed.toLowerCase() === value.toLowerCase()) return label;
  const glue = trimmed.endsWith(")") ? " " : "";
  return `${label}${glue}(${value})`;
}

export function translateOptions(
  options: unknown,
  map: Record<string, OptionTranslation> | undefined,
): unknown {
  if (!map || !Array.isArray(options)) return options;
  return options.map((option: unknown) => {
    if (!option || typeof option !== "object") return option;
    const value = (option as AnyRecord).value;
    const entry = typeof value === "string" ? map[value] : undefined;
    if (!entry) return option;
    const patch: AnyRecord = {};
    if (typeof entry === "string") {
      patch.label = annotateValueLabel(value as string, entry);
    } else {
      if (typeof entry.label === "string") patch.label = annotateValueLabel(value as string, entry.label);
      // Replace literal host descriptions only; a future dynamic (function)
      // description would keep its live behavior.
      const hostDesc = (option as AnyRecord).description;
      if (typeof entry.description === "string" && (hostDesc === undefined || typeof hostDesc === "string")) {
        patch.description = entry.description;
      }
    }
    return Object.keys(patch).length > 0 ? { ...(option as AnyRecord), ...patch } : option;
  });
}

function toPanelOptions(raw: unknown): PanelOption[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: PanelOption[] = [];
  for (const option of raw) {
    if (!option || typeof option !== "object") continue;
    const record = option as AnyRecord;
    if (typeof record.value !== "string") continue;
    out.push({
      value: record.value,
      label: typeof record.label === "string" ? record.label : record.value,
      ...(typeof record.description === "string" ? { description: record.description } : {}),
    });
  }
  return out;
}

/**
 * Synthesize panel options for an enum setting that declares `enumValues`
 * but no `ui.options` array (20 such settings on omp 19.4.4). Without this
 * the entry falls to the text editor; with it, it opens the submenu editor
 * like a host-declared option list. Korean labels come from ko-data when
 * present; untranslated values keep their raw value as the label.
 */
function synthesizeEnumOptions(
  enumValues: unknown,
  map: Record<string, OptionTranslation> | undefined,
): PanelOption[] | undefined {
  if (!Array.isArray(enumValues) || enumValues.length === 0) return undefined;
  const raw: Array<{ value: string; label: string; description?: string }> = [];
  for (const value of enumValues) {
    if (typeof value !== "string") continue;
    const ko = map?.[value];
    const koLabel = typeof ko === "string" ? ko : ko?.label;
    raw.push({
      value,
      label: koLabel ? annotateValueLabel(value, koLabel) : value,
      ...(ko && typeof ko === "object" && typeof ko.description === "string"
        ? { description: ko.description }
        : {}),
    });
  }
  return raw.length > 0 ? toPanelOptions(raw) : undefined;
}

/**
 * Build panel entries from host setting objects (`orderedSettings()`),
 * applying Korean overrides from the ko-data table. `runtimeOptions`
 * replaces `options: "runtime"` lists the caller resolved (themes).
 */
export function buildPanelEntries(
  settings: readonly unknown[],
  data: SettingsKoData,
  runtimeOptions?: ReadonlyMap<string, PanelOption[]>,
): PanelEntry[] {
  const entries: PanelEntry[] = [];
  for (const raw of settings) {
    try {
      const setting = raw as AnyRecord;
      const ui = setting?.ui as AnyRecord | undefined;
      if (typeof setting?.id !== "string" || typeof ui?.tab !== "string") continue;
      const translation = data.settings?.[setting.id];
      const descriptionEn = typeof ui.description === "string" ? ui.description : "";
      const description = (translation?.description ?? descriptionEn) + envNote(setting);
      const runtime = runtimeOptions?.get(setting.id);
      entries.push({
        id: setting.id,
        type: typeof setting.type === "string" ? setting.type : "string",
        tab: ui.tab,
        group: typeof ui.group === "string" ? ui.group : "",
        label: translation?.label ?? (typeof ui.label === "string" ? ui.label : setting.id),
        labelEn: typeof ui.label === "string" ? ui.label : setting.id,
        description,
        descriptionEn,
        options:
          runtime ??
          (Array.isArray(ui.options)
            ? toPanelOptions(translateOptions(ui.options, translation?.options))
            : ui.options !== "runtime" && setting.type === "enum"
              ? synthesizeEnumOptions(setting.enumValues, translation?.options)
              : undefined),
        hasRuntimeOptions: ui.options === "runtime" && runtime === undefined,
        enumValues: Array.isArray(setting.enumValues) ? [...setting.enumValues] : undefined,
        isCredential: setting.isCredential === true,
        conditionName: typeof ui.condition === "string" ? ui.condition : undefined,
        defaultValue: setting.default,
      });
    } catch {
      // A single unreadable setting never blocks the panel.
    }
  }
  return entries;
}

// ---------------------------------------------------------------------------
// Visibility conditions (replicated from the host's settings-ui CONDITIONS)
// ---------------------------------------------------------------------------

function buildConditions(mods: SettingsModules, scope: unknown): Record<string, () => boolean> {
  const lookup = mods.registry.lookup as ((id: string) => AnyRecord | undefined) | undefined;
  const read = (id: string): unknown => {
    try {
      return lookup?.(id)?.get?.(scope);
    } catch {
      return undefined;
    }
  };
  const provenanceNotProject = (id: string): (() => boolean) => () => {
    try {
      return lookup?.(id)?.provenance?.(scope) !== "project";
    } catch {
      return false;
    }
  };
  const whenSettings = (test: () => boolean): (() => boolean) => () => {
    try {
      return mods.settingsMod.isSettingsInitialized?.() === true && test();
    } catch {
      return false;
    }
  };
  const terminalCaps = mods.session?.terminalCapabilities as (() => AnyRecord) | undefined;
  const nativeRenderingFn = mods.terminal?.nativeRendering as (() => unknown) | undefined;
  return {
    macOS: () => process.platform === "darwin",
    hasImageProtocol: () => {
      try {
        return typeof terminalCaps === "function" && terminalCaps().images !== null;
      } catch {
        return false;
      }
    },
    nativeRendering: () => {
      try {
        return typeof nativeRenderingFn === "function" && nativeRenderingFn() === true;
      } catch {
        return false;
      }
    },
    advisorEnabled: whenSettings(() => read("advisor.enabled") === true),
    vimModeEnabled: whenSettings(() => read("tui.vimMode") === true),
    composerPredictionsEnabled: whenSettings(() => read("composer.predictions") === true),
    hindsightActive: whenSettings(() => read("memory.backend") === "hindsight"),
    mnemopiActive: whenSettings(() => read("memory.backend") === "mnemopi"),
    autolearnActive: whenSettings(() => read("autolearn.enabled") === true),
    autoThinkingActive: whenSettings(() => read("defaultThinkingLevel") === "auto"),
    usageAwareFallbackEnabled: whenSettings(() => read("retry.usageAwareFallback") === true),
    planModeEnabled: whenSettings(() => read("plan.enabled") === true),
    planAutosaveEnabled: whenSettings(() => read("plan.enabled") === true && read("plan.autosave") === true),
    contextFilesExtraNotProject: whenSettings(provenanceNotProject("contextFiles.extra")),
    restrictedFoldersNotProject: whenSettings(provenanceNotProject("tools.restrictedFolders")),
    perCallModelAllowNotProject: whenSettings(provenanceNotProject("task.perCallModelAllow")),
    unpausedProvidersNotProject: whenSettings(provenanceNotProject("auth.unpausedProviders")),
    lspProjectConfigNotProject: whenSettings(provenanceNotProject("lsp.projectConfig")),
    lspLocalBinariesNotProject: whenSettings(provenanceNotProject("lsp.localBinaries")),
    lspWorkspaceDiagnosticsNotProject: whenSettings(provenanceNotProject("lsp.workspaceDiagnostics")),
  };
}

function isVisible(model: PanelModel, entry: PanelEntry): boolean {
  const name = entry.conditionName;
  if (!name) return true;
  const condition = model.conditions[name];
  if (!condition) return true; // unknown condition: fail open, like the host
  try {
    return !!condition();
  } catch {
    return true;
  }
}

export function visibleTabEntries(model: PanelModel, tab: string): PanelEntry[] {
  return (model.entriesByTab.get(tab) ?? []).filter(entry => isVisible(model, entry));
}

/** Declared group order with ungrouped first and undeclared groups appended. */
export function groupOrder(model: PanelModel, tab: string, entries: readonly PanelEntry[]): string[] {
  const present = new Set(entries.map(entry => entry.group));
  const out: string[] = [];
  if (present.has("")) out.push("");
  for (const group of model.tabGroups[tab] ?? []) {
    if (present.has(group) && !out.includes(group)) out.push(group);
  }
  for (const entry of entries) {
    if (entry.group && !out.includes(entry.group)) out.push(entry.group);
  }
  return out;
}

export function searchEntries(model: PanelModel, query: string): PanelEntry[] {
  const q = query.trim().toLowerCase();
  const all = model.entries.filter(entry => isVisible(model, entry));
  if (!q) return all;
  return all.filter(entry =>
    [entry.label, entry.labelEn, entry.description, entry.descriptionEn, entry.id].some(text =>
      typeof text === "string" && text.toLowerCase().includes(q),
    ),
  );
}

type SearchItem =
  | { kind: "header"; tab: string }
  | { kind: "entry"; entry: PanelEntry; resultIndex: number };

function searchDisplayItems(model: PanelModel, query: string): SearchItem[] {
  const items: SearchItem[] = [];
  let lastTab: string | undefined;
  searchEntries(model, query).forEach((entry, resultIndex) => {
    if (entry.tab !== lastTab) {
      items.push({ kind: "header", tab: entry.tab });
      lastTab = entry.tab;
    }
    items.push({ kind: "entry", entry, resultIndex });
  });
  return items;
}

// ---------------------------------------------------------------------------
// Keys
// ---------------------------------------------------------------------------

export type PanelKey =
  | {
      type:
        | "up"
        | "down"
        | "left"
        | "right"
        | "tab"
        | "shift-tab"
        | "pageup"
        | "pagedown"
        | "home"
        | "end"
        | "enter"
        | "escape"
        | "backspace"
        | "clear-line";
    }
  | { type: "text"; text: string }
  | { type: "unknown" };

const CSI_KEYS: Record<string, PanelKey> = {
  "\x1b[A": { type: "up" },
  "\x1b[B": { type: "down" },
  "\x1b[C": { type: "right" },
  "\x1b[D": { type: "left" },
  "\x1b[Z": { type: "shift-tab" },
  "\x1b[5~": { type: "pageup" },
  "\x1b[6~": { type: "pagedown" },
  "\x1b[H": { type: "home" },
  "\x1b[1~": { type: "home" },
  "\x1b[7~": { type: "home" },
  "\x1b[F": { type: "end" },
  "\x1b[4~": { type: "end" },
  "\x1b[8~": { type: "end" },
  "\t": { type: "tab" },
  "\x7f": { type: "backspace" },
  "\x08": { type: "backspace" },
  "\r": { type: "enter" },
  "\n": { type: "enter" },
  "\x1b": { type: "escape" },
  "\x03": { type: "escape" },
  "\x15": { type: "clear-line" },
};

/** Parse one raw input chunk (key press or paste) into a panel key. */
export function parseKey(data: string): PanelKey {
  if (!data) return { type: "unknown" };
  const exact = CSI_KEYS[data];
  if (exact) return exact;
  let text = data;
  if (text.startsWith("\x1b[200~")) {
    text = text.slice("\x1b[200~".length).replace(/\x1b\[201~$/, "");
  } else if (text.startsWith("\x1b")) {
    return { type: "unknown" }; // unrecognized escape sequence: ignore
  }
  const printable = [...text].filter(ch => ch >= " " && ch !== "\x7f").join("");
  return printable ? { type: "text", text: printable } : { type: "unknown" };
}

// ---------------------------------------------------------------------------
// State machine
// ---------------------------------------------------------------------------

export type PanelMode = "list" | "search" | "submenu" | "editor" | "reset" | "resetdone";

export interface PanelState {
  model: PanelModel;
  mode: PanelMode;
  tabIndex: number;
  /** Selected entry index in the current list (per-mode meaning). */
  selection: number;
  /** Scroll offset in the current list's display units. */
  scrollOffset: number;
  pageSize: number;
  query: string;
  searchTabIndex: number;
  savedSelection: number;
  submenu?: { entryId: string; options: PanelOption[]; index: number; origin: "list" | "search" };
  editor?: { entryId: string; text: string; origin: "list" | "search"; error?: string };
  resetArmed?: boolean;
  resetResult?: {
    settingsOk: number;
    settingsFailed: number;
    filesOk: number;
    filesFailed: number;
    filesSkipped: boolean;
  };
  requestShutdown?: boolean;
  closed: boolean;
  uiSize?: { columns: number; rows: number };
}

const DEFAULT_PAGE_SIZE = 12;

export function createPanelState(model: PanelModel, pageSize = DEFAULT_PAGE_SIZE): PanelState {
  return {
    model,
    mode: "list",
    tabIndex: 0,
    selection: 0,
    scrollOffset: 0,
    pageSize: Math.max(5, pageSize),
    query: "",
    searchTabIndex: 0,
    savedSelection: 0,
    closed: false,
  };
}

function entryWindow(state: PanelState): number {
  return Math.max(1, state.pageSize - 1);
}

function currentTabId(state: PanelState): string {
  return state.model.tabs[state.tabIndex] ?? state.model.tabs[0] ?? "";
}

function safeRead(state: PanelState, id: string): unknown {
  try {
    return state.model.store.read(id);
  } catch {
    return undefined;
  }
}

function selectedEntry(state: PanelState): PanelEntry | undefined {
  const { model } = state;
  if (state.mode === "reset" || state.mode === "resetdone") return undefined;
  if (state.mode === "submenu") return model.entriesById.get(state.submenu?.entryId ?? "");
  if (state.mode === "editor") return model.entriesById.get(state.editor?.entryId ?? "");
  if (state.mode === "search") return searchEntries(model, state.query)[state.selection];
  return visibleTabEntries(model, currentTabId(state))[state.selection];
}

function clampTo(value: number, max: number): number {
  if (!Number.isFinite(value) || max <= 0) return 0;
  return Math.min(Math.max(0, value), max - 1);
}

function keepVisible(index: number, offset: number, windowSize: number): number {
  if (index < offset) return index;
  if (index >= offset + windowSize) return index - windowSize + 1;
  return offset;
}

/** Clamp selection/scroll for the current mode (call after any change). */
function syncState(state: PanelState): void {
  const { model } = state;
  if (state.mode === "list") {
    const entries = visibleTabEntries(model, currentTabId(state));
    state.selection = clampTo(state.selection, entries.length);
    if (entries.length === 0) {
      state.scrollOffset = 0;
      return;
    }
    const activeGroup = entries[state.selection]?.group ?? "";
    const groupEntries = entries.filter(entry => entry.group === activeGroup);
    const indexInGroup = groupEntries.indexOf(entries[state.selection]!);
    state.scrollOffset = keepVisible(indexInGroup, state.scrollOffset, entryWindow(state));
  } else if (state.mode === "search") {
    const items = searchDisplayItems(model, state.query);
    const resultCount = items.filter(item => item.kind === "entry").length;
    state.selection = clampTo(state.selection, resultCount);
    const displayIndex = items.findIndex(
      item => item.kind === "entry" && item.resultIndex === state.selection,
    );
    state.scrollOffset = keepVisible(
      displayIndex === -1 ? 0 : displayIndex,
      state.scrollOffset,
      state.pageSize,
    );
  } else if (state.mode === "submenu") {
    const options = state.submenu?.options ?? [];
    const index = clampTo(state.submenu?.index ?? 0, options.length);
    if (state.submenu) state.submenu.index = index;
    state.scrollOffset = keepVisible(index, state.scrollOffset, entryWindow(state));
  } else if (state.mode === "reset") {
    state.selection = clampTo(state.selection, 2);
  }
}

function commitValue(state: PanelState, entry: PanelEntry, value: unknown): boolean {
  try {
    state.model.store.write(entry.id, value);
  } catch {
    return false;
  }
  try {
    state.model.onCommit?.(entry.id, value);
  } catch {
    // Side effects are best-effort.
  }
  return true;
}

function toggleBoolean(state: PanelState, entry: PanelEntry): void {
  commitValue(state, entry, safeRead(state, entry.id) !== true);
}

function initialEditorText(state: PanelState, entry: PanelEntry): string {
  if (entry.isCredential) return ""; // never prefill a stored credential
  const value = safeRead(state, entry.id) ?? entry.defaultValue;
  if (entry.type === "array" || entry.type === "record") {
    const fallback = entry.type === "array" ? [] : {};
    const text = JSON.stringify(value ?? fallback);
    return typeof text === "string" ? text : "";
  }
  return value === null || value === undefined ? "" : String(value);
}

function activateEntry(state: PanelState, entry: PanelEntry, origin: "list" | "search"): void {
  if (entry.type === "boolean") {
    toggleBoolean(state, entry);
    return;
  }
  if (entry.options && entry.options.length > 0) {
    const current = String(safeRead(state, entry.id) ?? "");
    const index = Math.max(
      0,
      entry.options.findIndex(option => option.value === current),
    );
    state.submenu = { entryId: entry.id, options: entry.options, index, origin };
    state.scrollOffset = 0;
    state.mode = "submenu";
    return;
  }
  state.editor = { entryId: entry.id, text: initialEditorText(state, entry), origin };
  state.mode = "editor";
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function commitEditor(state: PanelState): void {
  const editor = state.editor;
  if (!editor) return;
  const entry = state.model.entriesById.get(editor.entryId);
  if (!entry) {
    state.editor = undefined;
    state.mode = editor.origin;
    return;
  }
  // An empty submit unsets the setting (reset to default), like the host
  // builtin panel; this takes precedence over writing an empty string.
  if (editor.text.trim() === "") {
    try {
      state.model.store.unset(entry.id);
    } catch (error) {
      editor.error = errorMessage(error);
      return;
    }
    try {
      state.model.onCommit?.(entry.id, safeRead(state, entry.id));
    } catch {
      // Side effects are best-effort.
    }
    state.editor = undefined;
    state.mode = editor.origin;
    return;
  }
  let value: unknown;
  try {
    value = state.model.store.parseText(entry.id, editor.text);
  } catch (error) {
    editor.error = errorMessage(error);
    return;
  }
  if (entry.id === "providers.maxInFlightRequests") {
    try {
      value = validateProviderLimits(value);
    } catch (error) {
      editor.error = `값 오류: ${errorMessage(error)}`;
      return;
    }
  }
  try {
    state.model.store.write(entry.id, value);
  } catch (error) {
    editor.error = errorMessage(error);
    return;
  }
  try {
    state.model.onCommit?.(entry.id, value);
  } catch {
    // Side effects are best-effort.
  }
  state.editor = undefined;
  state.mode = editor.origin;
}

/**
 * Absolute paths the factory reset deletes, built only from the agent dir
 * (and the verified stats root). Pure and guarded: returns [] when the agent
 * dir is unusable. User-authored code dirs (extensions, commands, themes)
 * and the plugins directory are deliberately excluded.
 */
export function factoryWipeTargets(input: FactoryWipeInput): string[] {
  try {
    const rawAgentDir = input?.agentDir;
    if (typeof rawAgentDir !== "string" || rawAgentDir.length === 0 || !isAbsolute(rawAgentDir)) return [];
    const agentDir = resolve(rawAgentDir);
    if (agentDir === "/" || basename(agentDir) !== "agent") return [];
    const home = process.env.HOME;
    if (typeof home === "string" && home.length > 0 && resolve(home) === agentDir) return [];

    const out: string[] = [];
    const seen = new Set<string>();
    const push = (target: string): void => {
      if (!seen.has(target)) {
        seen.add(target);
        out.push(target);
      }
    };
    const insideAgent = (candidate: string | undefined): string | undefined => {
      if (typeof candidate !== "string" || candidate.length === 0 || !isAbsolute(candidate)) return undefined;
      const resolvedCandidate = resolve(candidate);
      return resolvedCandidate.startsWith(agentDir + sep) ? resolvedCandidate : undefined;
    };
    const pushDb = (dbPath: string): void => {
      push(dbPath);
      push(dbPath + "-wal");
      push(dbPath + "-shm");
      push(dbPath + ".lock");
    };
    const child = (name: string): string => join(agentDir, name);
    const overrideOrChild = (provided: string | undefined, name: string): string | undefined =>
      provided !== undefined ? insideAgent(provided) : child(name);

    push(child("config.yml"));
    push(child("models.yml"));
    push(child("models.json"));
    const mcp = overrideOrChild(input.mcpConfigPath, "mcp.json");
    if (mcp) push(mcp);

    const agentDb = overrideOrChild(input.agentDbPath, "agent.db");
    if (agentDb) pushDb(agentDb);
    const historyDb = overrideOrChild(input.historyDbPath, "history.db");
    if (historyDb) pushDb(historyDb);
    const modelDb = overrideOrChild(input.modelDbPath, "models.db");
    if (modelDb) pushDb(modelDb);
    pushDb(child("skill-descriptions.db"));

    const dirs: Array<[string | undefined, string]> = [
      [input.sessionsDir, "sessions"],
      [input.customSessionFilesDir, "custom-session-files"],
      [input.blobsDir, "blobs"],
      [input.memoriesDir, "memories"],
      [input.predictStateDir, "predict"],
    ];
    for (const [provided, name] of dirs) {
      const target = overrideOrChild(provided, name);
      if (target) push(target);
    }
    push(child("cache"));
    push(child("skills"));
    push(child("managed-skills"));

    if (
      typeof input.statsDbPath === "string" &&
      input.statsDbPath.length > 0 &&
      isAbsolute(input.statsDbPath)
    ) {
      const statsDb = resolve(input.statsDbPath);
      const homeResolved = typeof home === "string" && home.length > 0 ? resolve(home) : "";
      if (statsDb !== "/" && statsDb !== homeResolved && statsDb !== agentDir && basename(statsDb).startsWith("stats.db")) {
        push(statsDb);
        push(statsDb + "-wal");
        push(statsDb + "-shm");
      }
    }
    return out;
  } catch {
    return [];
  }
}

/** Delete each existing target (recursively). Missing paths are skipped uncounted. Never throws. */
export function runFactoryWipe(targets: readonly string[]): { ok: number; failed: number } {
  let ok = 0;
  let failed = 0;
  try {
    for (const target of targets) {
      try {
        if (!existsSync(target)) continue;
        rmSync(target, { recursive: true, force: true });
        ok += 1;
      } catch {
        failed += 1;
      }
    }
  } catch {
    // The wipe never throws into the host.
  }
  return { ok, failed };
}

/** Factory reset: unset every registered setting, then wipe data files. Never throws. */
function executeResetAll(state: PanelState): void {
  let settingsOk = 0;
  let settingsFailed = 0;
  for (const id of state.model.allSettingIds) {
    try {
      state.model.store.unset(id);
      settingsOk += 1;
    } catch {
      settingsFailed += 1;
    }
  }
  const targets = factoryWipeTargets(state.model.factoryDirs ?? {});
  const files = runFactoryWipe(targets);
  try {
    state.model.onCommit?.("defaultThinkingLevel", safeRead(state, "defaultThinkingLevel"));
  } catch {
    // Side effects are best-effort.
  }
  state.resetResult = {
    settingsOk,
    settingsFailed,
    filesOk: files.ok,
    filesFailed: files.failed,
    filesSkipped: targets.length === 0,
  };
  state.resetArmed = false;
  state.mode = "resetdone";
}

function dropLastCodePoint(text: string): string {
  const points = [...text];
  points.pop();
  return points.join("");
}

/** Apply one parsed key to the panel state. Never throws. */
export function handlePanelKey(state: PanelState, key: PanelKey): void {
  try {
    if (state.closed) return;
    syncState(state);

    if (key.type === "escape") {
      if (state.mode === "reset") {
        state.mode = "list";
        state.resetArmed = false;
      } else if (state.mode === "resetdone") {
        // Data is already wiped; the only way forward is restart. Stay here.
      } else if (state.mode === "list") {
        state.closed = true;
      } else if (state.mode === "search") {
        state.mode = "list";
        state.tabIndex = state.searchTabIndex;
        state.selection = state.savedSelection;
        state.query = "";
        state.scrollOffset = 0;
      } else if (state.mode === "submenu" && state.submenu) {
        state.mode = state.submenu.origin;
        state.submenu = undefined;
        state.scrollOffset = 0;
      } else if (state.mode === "editor" && state.editor) {
        state.mode = state.editor.origin;
        state.editor = undefined;
        state.scrollOffset = 0;
      }
      syncState(state);
      return;
    }

    if (state.mode === "list") {
      const entries = visibleTabEntries(state.model, currentTabId(state));
      const tabCount = state.model.tabs.length;
      switch (key.type) {
        case "up":
          state.selection -= 1;
          break;
        case "down":
          state.selection += 1;
          break;
        case "pageup":
          state.selection -= state.pageSize;
          break;
        case "pagedown":
          state.selection += state.pageSize;
          break;
        case "home":
          state.selection = 0;
          break;
        case "end":
          state.selection = entries.length - 1;
          break;
        case "tab":
        case "right":
          if (tabCount > 0) {
            state.tabIndex = (state.tabIndex + 1) % tabCount;
            state.selection = 0;
            state.scrollOffset = 0;
          }
          break;
        case "shift-tab":
        case "left":
          if (tabCount > 0) {
            state.tabIndex = (state.tabIndex - 1 + tabCount) % tabCount;
            state.selection = 0;
            state.scrollOffset = 0;
          }
          break;
        case "enter": {
          const entry = entries[state.selection];
          if (entry) activateEntry(state, entry, "list");
          break;
        }
        case "text": {
          if (key.text.startsWith("/")) {
            state.searchTabIndex = state.tabIndex;
            state.savedSelection = state.selection;
            state.query = key.text.slice(1);
            state.selection = 0;
            state.scrollOffset = 0;
            state.mode = "search";
          } else if (key.text === "r" || key.text === "R") {
            state.mode = "reset";
            state.resetArmed = false;
            state.selection = 0;
          } else if (key.text.trim() === "" && key.text.includes(" ")) {
            const entry = entries[state.selection];
            if (entry?.type === "boolean") toggleBoolean(state, entry);
          }
          break;
        }
        default:
          break;
      }
    } else if (state.mode === "search") {
      const results = searchEntries(state.model, state.query);
      switch (key.type) {
        case "up":
          state.selection -= 1;
          break;
        case "down":
          state.selection += 1;
          break;
        case "pageup":
          state.selection -= state.pageSize;
          break;
        case "pagedown":
          state.selection += state.pageSize;
          break;
        case "home":
          state.selection = 0;
          break;
        case "end":
          state.selection = results.length - 1;
          break;
        case "enter": {
          const entry = results[state.selection];
          if (entry) activateEntry(state, entry, "search");
          break;
        }
        case "backspace":
          state.query = dropLastCodePoint(state.query);
          state.selection = 0;
          state.scrollOffset = 0;
          break;
        case "clear-line":
          state.query = "";
          state.selection = 0;
          state.scrollOffset = 0;
          break;
        case "text":
          state.query += key.text;
          state.selection = 0;
          state.scrollOffset = 0;
          break;
        default:
          break; // tab/shift-tab ignored while searching
      }
    } else if (state.mode === "submenu" && state.submenu) {
      const submenu = state.submenu;
      switch (key.type) {
        case "up":
          submenu.index -= 1;
          break;
        case "down":
          submenu.index += 1;
          break;
        case "pageup":
          submenu.index -= state.pageSize;
          break;
        case "pagedown":
          submenu.index += state.pageSize;
          break;
        case "home":
          submenu.index = 0;
          break;
        case "end":
          submenu.index = submenu.options.length - 1;
          break;
        case "enter": {
          const option = submenu.options[submenu.index];
          const entry = state.model.entriesById.get(submenu.entryId);
          if (option && entry) commitValue(state, entry, option.value);
          state.mode = submenu.origin;
          state.submenu = undefined;
          state.scrollOffset = 0;
          break;
        }
        default:
          break;
      }
    } else if (state.mode === "editor" && state.editor) {
      const editor = state.editor;
      switch (key.type) {
        case "enter":
          commitEditor(state);
          break;
        case "backspace":
          editor.text = dropLastCodePoint(editor.text);
          editor.error = undefined;
          break;
        case "clear-line":
          editor.text = "";
          editor.error = undefined;
          break;
        case "text":
          editor.text += key.text;
          editor.error = undefined;
          break;
        default:
          break;
      }
    } else if (state.mode === "reset") {
      switch (key.type) {
        case "up":
          state.selection = Math.max(0, state.selection - 1);
          break;
        case "down":
          state.selection = Math.min(1, state.selection + 1);
          break;
        case "enter":
          if (state.selection === 1) {
            state.mode = "list";
            state.resetArmed = false;
          } else if (!state.resetArmed) {
            state.resetArmed = true;
          } else {
            executeResetAll(state);
          }
          break;
        default:
          break;
      }
    } else if (state.mode === "resetdone") {
      // Enter requests omp shutdown (handled by the factory wrapper); every
      // other key is ignored. Escape is handled above and likewise stays.
      if (key.type === "enter") state.requestShutdown = true;
    }
    syncState(state);
  } catch {
    // The panel never throws into the host.
  }
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

interface PanelThemeLike {
  bold?: (text: string) => string;
  inverse?: (text: string) => string;
  fg?: (color: string, text: string) => string;
  [key: string]: unknown;
}

function stripAnsi(text: string): string {
  return text.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?/g, "");
}

function plainWidth(text: string): number {
  return displayWidth(stripAnsi(text));
}

/** Truncate plain text to a display width, ending with an ellipsis. */
function truncate(text: string, maxWidth: number): string {
  if (maxWidth <= 0) return "";
  if (displayWidth(text) <= maxWidth) return text;
  const budget = Math.max(0, maxWidth - 1);
  let out = "";
  let width = 0;
  for (const ch of text) {
    const w = displayWidth(ch);
    if (width + w > budget) break;
    out += ch;
    width += w;
  }
  return out + "…";
}

function padEndVisible(text: string, width: number): string {
  const missing = width - plainWidth(text);
  return missing > 0 ? text + " ".repeat(missing) : text;
}

/** Greedy width wrap (space-preferring, hard break for long words). */
function wrapPlain(text: string, width: number, maxLines: number): string[] {
  const w = Math.max(1, width);
  const lines: string[] = [];
  let rest = text.replace(/\s+/g, " ").trim();
  while (rest.length > 0 && lines.length < maxLines) {
    if (displayWidth(rest) <= w) {
      lines.push(rest);
      rest = "";
      break;
    }
    let used = 0;
    let cutUnits = 0;
    let lastSpaceUnits = -1;
    for (const ch of rest) {
      const cw = displayWidth(ch);
      if (used + cw > w) break;
      used += cw;
      cutUnits += ch.length;
      if (ch === " ") lastSpaceUnits = cutUnits - 1;
    }
    if (cutUnits === 0) {
      // A single glyph wider than the budget: force one char to make progress.
      cutUnits = [...rest][0]!.length;
    }
    const breakAt = lastSpaceUnits > 0 ? lastSpaceUnits : cutUnits;
    lines.push(rest.slice(0, breakAt).trimEnd());
    rest = rest.slice(breakAt).trimStart();
  }
  if (rest.length > 0 && lines.length > 0) {
    lines[lines.length - 1] = truncate(lines[lines.length - 1]!, w);
  }
  return lines;
}

function formatValue(entry: PanelEntry, value: unknown): string {
  if (entry.isCredential) {
    return typeof value === "string" && value.length > 0 ? "••••" : "없음";
  }
  if (entry.type === "boolean") return value === true ? "켜짐(on)" : "꺼짐(off)";
  if (value === null || value === undefined) return "없음";
  if (entry.options && entry.options.length > 0) {
    const found = entry.options.find(option => option.value === String(value));
    return found ? found.label : String(value);
  }
  if (Array.isArray(value)) return `${value.length}개`;
  if (typeof value === "object") return JSON.stringify(value) ?? "";
  return String(value);
}

const FOOTER_HINTS: Record<PanelMode, string> = {
  list: "↑↓ 이동 · Tab 탭 전환 · Enter 편집 · / 검색 · Esc 닫기 · R 공장 초기화",
  search: "검색어 입력 중 · ↑↓ 이동 · Enter 편집 · Esc 목록으로",
  submenu: "↑↓ 선택 · Enter 적용 · Esc 취소",
  editor: "Enter 저장 · Esc 취소",
  reset: "Enter 확인 · Esc 취소",
  resetdone: "Enter를 눌러 omp 종료",
};

/**
 * Render the panel as plain rows at `width`. Pure apart from scroll/selection
 * clamping on `state`. Never throws.
 */
export function renderPanel(state: PanelState, width: number, theme?: PanelThemeLike): readonly string[] {
  try {
    return renderPanelInner(state, width, theme);
  } catch {
    return ["설정", "설정 패널을 표시할 수 없음"];
  }
}

function renderPanelInner(state: PanelState, width: number, theme?: PanelThemeLike): string[] {
  const { model } = state;
  syncState(state);
  const W = Math.max(10, Math.floor(width) || 80);
  const styled = (fn: ((text: string) => string) | undefined, text: string): string => {
    try {
      return typeof fn === "function" ? fn(text) : text;
    } catch {
      return text;
    }
  };
  const bold = (text: string) => styled(theme?.bold, text);
  const inverse = (text: string) => styled(theme?.inverse, text);
  const dim = (text: string): string => {
    try {
      return typeof theme?.fg === "function" ? theme.fg("dim", text) : text;
    } catch {
      return text;
    }
  };
  const red = (text: string): string => {
    try {
      return typeof theme?.fg === "function" ? theme.fg("red", text) : text;
    } catch {
      return text;
    }
  };

  const twoCol = W >= 90;
  const sidebarW = twoCol ? 26 : 0;
  const rightW = twoCol ? W - sidebarW - 3 : W;
  const pageSize = state.pageSize;
  const lines: string[] = [];

  // Title line.
  const inSearch =
    state.mode === "search" ||
    (state.mode === "submenu" && state.submenu?.origin === "search") ||
    (state.mode === "editor" && state.editor?.origin === "search");
  const titleSuffix = inSearch ? `  검색: ${state.query}▌` : "";
  const baseTitle =
    state.mode === "reset" ? "공장 초기화" : state.mode === "resetdone" ? "초기화 완료" : "설정";
  const titlePlain = baseTitle + titleSuffix;
  lines.push(
    plainWidth(titlePlain) <= W ? bold(baseTitle) + titleSuffix : truncate(titlePlain, W),
  );

  // Tab strip.
  const tabLabels = model.tabs.map(tab => model.tabLabel(tab));
  const activeTab = state.mode === "search" ? state.searchTabIndex : state.tabIndex;
  const tabPlain = tabLabels.join("  ");
  if (tabLabels.length > 0 && plainWidth(tabPlain) <= W) {
    lines.push(
      tabLabels.map((label, i) => (i === activeTab ? inverse(label) : label)).join("  "),
    );
  } else if (tabLabels.length > 0) {
    lines.push(truncate(`◀ ${tabLabels[clampTo(activeTab, tabLabels.length)]} ▶`, W));
  } else {
    lines.push("");
  }

  // Body: sidebar + main pane, each at most pageSize lines.
  let sidebarLines: string[] = [];
  let mainLines: string[] = [];

  const labelColumn = (labels: readonly string[]): number => {
    let max = 0;
    for (const label of labels) max = Math.max(max, displayWidth(label));
    return Math.max(8, Math.min(36, max, Math.max(8, rightW - 12)));
  };

  const settingRow = (
    entry: PanelEntry,
    isSelected: boolean,
    col: number,
  ): string => {
    const valueCol = Math.max(4, rightW - 2 - col - 1);
    const plain =
      `${isSelected ? "❯" : " "} ` +
      padEndVisible(truncate(entry.label, col), col) +
      " " +
      truncate(formatValue(entry, safeRead(state, entry.id)), valueCol);
    const padded = padEndVisible(truncate(plain, rightW), rightW);
    return isSelected ? inverse(padded) : padded;
  };

  const windowSidebar = (rows: string[], activeIndex: number): string[] => {
    if (rows.length <= pageSize) return rows;
    const start = Math.max(
      0,
      Math.min(activeIndex - Math.floor(pageSize / 2), rows.length - pageSize),
    );
    return rows.slice(start, start + pageSize);
  };

  const groupSidebar = (tab: string, activeGroup: string): string[] => {
    const entries = visibleTabEntries(model, tab);
    const names = groupOrder(model, tab, entries).filter(group => group !== "");
    const rows = names.map(group => {
      const plain = truncate(
        `${group === activeGroup ? "❯ " : "  "}${model.groupLabel(group)}`,
        sidebarW,
      );
      return group === activeGroup ? bold(plain) : plain;
    });
    return windowSidebar(rows, Math.max(0, names.indexOf(activeGroup)));
  };

  /** Sidebar rows for search-origin modes: result tabs in encounter order. */
  const searchTabsSidebar = (entry: PanelEntry): string[] => {
    const seen: string[] = [];
    for (const e of searchEntries(model, state.query)) {
      if (!seen.includes(e.tab)) seen.push(e.tab);
    }
    const rows = seen.map(tab => {
      const plain = truncate(
        `${tab === entry.tab ? "❯ " : "  "}${model.tabLabel(tab)}`,
        sidebarW,
      );
      return tab === entry.tab ? bold(plain) : plain;
    });
    return windowSidebar(rows, Math.max(0, seen.indexOf(entry.tab)));
  };

  const listContext = (tab: string, group: string) => {
    const entries = visibleTabEntries(model, tab);
    const selEntry = entries[state.selection];
    const activeGroup = selEntry?.group ?? group;
    return { entries, activeGroup };
  };

  if (state.mode === "list") {
    const tab = currentTabId(state);
    const { entries, activeGroup } = listContext(tab, "");
    if (twoCol) sidebarLines = groupSidebar(tab, activeGroup);
    const heading = activeGroup
      ? twoCol
        ? model.groupLabel(activeGroup)
        : `${model.tabLabel(tab)} · ${model.groupLabel(activeGroup)}`
      : model.tabLabel(tab);
    const groupEntries = entries.filter(entry => entry.group === activeGroup);
    const col = labelColumn(entries.map(entry => entry.label));
    mainLines = [bold(truncate(heading, rightW))];
    if (groupEntries.length === 0) {
      mainLines.push("항목 없음");
    } else {
      for (const entry of groupEntries.slice(state.scrollOffset, state.scrollOffset + entryWindow(state))) {
        mainLines.push(settingRow(entry, entry === entries[state.selection], col));
      }
    }
  } else if (state.mode === "search") {
    const items = searchDisplayItems(model, state.query);
    const resultEntries = items.flatMap(item => (item.kind === "entry" ? [item.entry] : []));
    if (twoCol) {
      const seen: string[] = [];
      for (const entry of resultEntries) if (!seen.includes(entry.tab)) seen.push(entry.tab);
      const selectedTab = resultEntries[state.selection]?.tab;
      const rows = seen.map(tab => {
        const plain = truncate(
          `${tab === selectedTab ? "❯ " : "  "}${model.tabLabel(tab)}`,
          sidebarW,
        );
        return tab === selectedTab ? bold(plain) : plain;
      });
      sidebarLines = windowSidebar(rows, Math.max(0, seen.indexOf(selectedTab ?? "")));
    }
    const col = labelColumn(resultEntries.map(entry => entry.label));
    if (items.length === 0) {
      mainLines = ["검색 결과 없음"];
    } else {
      for (const item of items.slice(state.scrollOffset, state.scrollOffset + pageSize)) {
        if (item.kind === "header") {
          mainLines.push(bold(truncate(model.tabLabel(item.tab), rightW)));
        } else {
          mainLines.push(settingRow(item.entry, item.resultIndex === state.selection, col));
        }
      }
    }
  } else if (state.mode === "submenu" && state.submenu) {
    const entry = model.entriesById.get(state.submenu.entryId);
    if (twoCol && entry) {
      sidebarLines =
        state.submenu.origin === "search"
          ? searchTabsSidebar(entry)
          : groupSidebar(currentTabId(state), entry.group);
    }
    const options = state.submenu.options;
    const col = labelColumn(options.map(option => option.label));
    mainLines = [bold(truncate(entry?.label ?? "", rightW))];
    options.slice(state.scrollOffset, state.scrollOffset + entryWindow(state)).forEach((option, i) => {
      const isSelected = state.scrollOffset + i === state.submenu!.index;
      const marker = isSelected ? "❯" : " ";
      const labelPart = padEndVisible(truncate(option.label, col), col);
      const descBudget = Math.max(0, rightW - 2 - col - 2);
      const descPart = option.description ? truncate(option.description, descBudget) : "";
      const plain = `${marker} ${labelPart}${descPart ? "  " + descPart : ""}`;
      const line = isSelected
        ? inverse(padEndVisible(truncate(plain, rightW), rightW))
        : `${marker} ${labelPart}${descPart ? "  " + dim(descPart) : ""}`;
      mainLines.push(line);
    });
    if (options.length === 0) mainLines.push("항목 없음");
  } else if (state.mode === "editor" && state.editor) {
    const entry = model.entriesById.get(state.editor.entryId);
    if (twoCol && entry) {
      sidebarLines =
        state.editor.origin === "search"
          ? searchTabsSidebar(entry)
          : groupSidebar(currentTabId(state), entry.group);
    }
    mainLines = [bold(truncate(entry?.label ?? "", rightW))];
    const buffer = state.editor.text + "▌";
    const budget = Math.max(1, rightW - 2);
    let shown = buffer;
    while (displayWidth(shown) > budget && [...shown].length > 1) shown = [...shown].slice(1).join("");
    mainLines.push(truncate(`❯ ${shown}`, rightW));
  } else if (state.mode === "reset") {
    const explanations = [
      "모든 설정을 처음 설치 상태(기본값)로 되돌리고, 저장된 데이터를 지웁니다.",
      "삭제 대상: 전체 설정값, 인증 정보, 세션 기록, 통계와 캐시, 설치된 스킬.",
      "직접 만든 확장·명령 파일과 설치된 플러그인, 프로젝트 설정(.omp), 환경 변수 값은 그대로 적용될 수 있습니다.",
      "되돌릴 수 없습니다. 완료 후 omp가 종료되며, 다시 실행하면 처음 설치한 것처럼 시작합니다.",
    ];
    for (const text of explanations) {
      for (const line of wrapPlain(text, rightW, 3)) mainLines.push(truncate(line, rightW));
    }
    mainLines.push("");
    const options = ["공장 초기화 실행", "취소"];
    options.forEach((label, index) => {
      const isSelected = state.selection === index;
      const plain = `${isSelected ? "❯" : " "} ${truncate(label, Math.max(0, rightW - 2))}`;
      const line = truncate(plain, rightW);
      mainLines.push(isSelected ? inverse(padEndVisible(line, rightW)) : line);
    });
    if (state.resetArmed) {
      mainLines.push("");
      mainLines.push(red(truncate("정말로 초기화하려면 Enter를 다시 누르세요.", rightW)));
    }
  } else if (state.mode === "resetdone") {
    const result = state.resetResult ?? {
      settingsOk: 0,
      settingsFailed: 0,
      filesOk: 0,
      filesFailed: 0,
      filesSkipped: true,
    };
    const doneLines = [
      `${result.settingsOk}개 설정을 기본값으로 리셋했습니다.`,
      result.filesSkipped ? "데이터 파일은 지우지 못했습니다." : `데이터 파일 ${result.filesOk}개를 지웠습니다.`,
    ];
    if (result.settingsFailed + result.filesFailed > 0) {
      doneLines.push(`실패 ${result.settingsFailed + result.filesFailed}개`);
    }
    for (const text of doneLines) {
      for (const line of wrapPlain(text, rightW, 3)) mainLines.push(truncate(line, rightW));
    }
  }

  while (mainLines.length < pageSize) mainLines.push("");
  while (sidebarLines.length < pageSize) sidebarLines.push("");

  // Reset bodies can exceed pageSize when explanations wrap at narrow widths;
  // never let the armed warning be cut off by the fixed-size body loop.
  const bodyRows =
    state.mode === "reset" || state.mode === "resetdone"
      ? Math.max(pageSize, mainLines.length)
      : pageSize;
  for (let i = 0; i < bodyRows; i++) {
    lines.push(
      twoCol
        ? `${padEndVisible(sidebarLines[i] ?? "", sidebarW)} │ ${mainLines[i] ?? ""}`
        : (mainLines[i] ?? ""),
    );
  }

  // Description block for the selected entry.
  lines.push("");
  const descEntry = selectedEntry(state);
  if (descEntry) {
    const plain = `${descEntry.label} · ${descEntry.description}`;
    const wrapped = wrapPlain(plain, W, 3);
    wrapped.forEach((line, i) => {
      if (i === 0 && displayWidth(descEntry.label) <= displayWidth(line) && line.startsWith(descEntry.label)) {
        lines.push(bold(descEntry.label) + line.slice(descEntry.label.length));
      } else {
        lines.push(line);
      }
    });
  }

  // Editor error line sits above the footer.
  if (state.mode === "editor" && state.editor?.error) {
    lines.push(red(truncate(state.editor.error, W)));
  }

  lines.push(truncate(FOOTER_HINTS[state.mode], W));
  return lines;
}

// ---------------------------------------------------------------------------
// Panel entry point
// ---------------------------------------------------------------------------

export interface OpenSettingsOptions {
  /** The extension API surface (the `pi` object handed to the extension). */
  pi: unknown;
  /** Handler/command context: needs `ui`, `mode`, and optionally `models`, `cwd`. */
  ctx: unknown;
  /** Loaded Korean data (chrome + per-setting translations). */
  data: SettingsKoData;
  /** Notification sink (never throws). */
  notify?: (message: string, type?: "info" | "warning" | "error") => void;
}

let panelOpen = false;

async function loadThemeNames(ctx: AnyRecord): Promise<string[]> {
  try {
    const list = await ctx?.ui?.getAllThemes?.();
    const names: string[] = [];
    for (const item of Array.isArray(list) ? list : []) {
      const name = typeof item === "string" ? item : item?.name;
      if (typeof name === "string" && name.length > 0 && !names.includes(name)) names.push(name);
    }
    return names;
  } catch {
    return [];
  }
}

function modelEfforts(ctx: AnyRecord): string[] | null {
  try {
    const model = ctx?.model ?? ctx?.models?.current?.();
    const efforts = model?.thinking?.efforts;
    if (Array.isArray(efforts)) {
      const values = efforts.filter((value: unknown): value is string => typeof value === "string" && value.length > 0);
      if (values.length > 0) return values;
    }
  } catch {
    // fall through to the declared options
  }
  return null;
}

/** Mirror of the host's settings-change side effects (thinking level only). */
function onChangeEffect(pi: AnyRecord, path: string, value: unknown): void {
  if (path !== "defaultThinkingLevel") return;
  if (typeof value !== "string" || value === "auto" || value.length === 0) return;
  try {
    pi.setThinkingLevel?.(value);
  } catch {
    // Setting the session thinking level is best-effort.
  }
}

/**
 * Open the Korean settings overlay. Returns true when the overlay was shown
 * and closed by the user; false when it could not be opened.
 */
export async function openSettingsPanel(options: OpenSettingsOptions): Promise<boolean> {
  const pi = options.pi as AnyRecord;
  const ctx = options.ctx as AnyRecord;
  const data = options.data;
  const notify = (message: string, type?: "info" | "warning" | "error"): void => {
    try {
      options.notify?.(message, type);
    } catch {
      // Best-effort.
    }
  };

  if (panelOpen) return false;
  if (ctx?.mode !== "tui" || typeof ctx?.ui?.custom !== "function") {
    notify("한국어 설정 패널은 대화형(TUI) 모드 전용", "warning");
    return false;
  }

  const loaded = await loadSettingsModules();
  if (!loaded.ok) {
    notify(`한국어 설정 패널 로드 실패 → /settings(영문) 사용 (${loaded.error})`, "warning");
    return false;
  }
  const mods = modules!;

  const scope = mods.settingsMod.settings;
  if (!scope) {
    notify("설정 저장소 없음 → /settings(영문) 사용", "warning");
    return false;
  }

  try {
    const lookup = mods.registry.lookup as ((id: string) => AnyRecord | undefined) | undefined;
    const store: PanelStore = {
      read: (id: string) => lookup?.(id)?.layered?.(scope),
      write: (id: string, value: unknown) => {
        lookup?.(id)?.set?.(scope, value);
      },
      unset: (id: string) => {
        lookup?.(id)?.unset?.(scope);
      },
      parseText: (id: string, text: string) => {
        const setting = lookup?.(id);
        if (!setting) throw new Error(`Unknown setting: ${id}`);
        if (setting.type === "array" || setting.type === "record") {
          const parsed = JSON.parse(text) as unknown;
          if (typeof setting.accepts === "function" && !setting.accepts(parsed)) {
            throw new Error(`Invalid ${setting.type} value`);
          }
          return parsed;
        }
        return setting.parse(text);
      },
    };

    const runtimeOptions = new Map<string, PanelOption[]>();
    const themeNames = await loadThemeNames(ctx);
    if (themeNames.length > 0) {
      const optionsForThemes = themeNames.map(name => ({ value: name, label: name }));
      runtimeOptions.set("theme.dark", optionsForThemes);
      runtimeOptions.set("theme.light", optionsForThemes);
    }

    const all = typeof mods.allSettings.orderedSettings === "function"
      ? mods.allSettings.orderedSettings()
      : [];
    const entries = buildPanelEntries(Array.isArray(all) ? all : [], data, runtimeOptions);

    // Thinking levels the current model supports, when the host exposes them.
    const efforts = modelEfforts(ctx);
    if (efforts) {
      const entry = entries.find(e => e.id === "defaultThinkingLevel");
      if (entry?.options) {
        const rest = entry.options.filter(option => option.value !== "auto" && efforts.includes(option.value));
        const auto = entry.options.find(option => option.value === "auto");
        entry.options = [...(auto ? [auto] : []), ...rest];
      }
    }

    const allSettingIds = (Array.isArray(all) ? all : [])
      .map((setting: AnyRecord) => setting?.id)
      .filter((id: unknown): id is string => typeof id === "string" && id.length > 0);
    const dirsMod = mods.dirs;
    const resolvePath = (fn: unknown, ...args: unknown[]): string | undefined => {
      try {
        const value =
          typeof fn === "function" ? (fn as (...a: unknown[]) => unknown)(...args) : undefined;
        return typeof value === "string" && value.length > 0 ? value : undefined;
      } catch {
        return undefined;
      }
    };
    const agentDir =
      resolvePath(dirsMod?.getAgentDir) ?? resolvePath(() => scope.getAgentDir?.());
    const factoryDirs: FactoryDirs = {
      agentDir,
      sessionsDir: resolvePath(dirsMod?.getSessionsDir),
      statsDbPath: resolvePath(dirsMod?.getStatsDbPath),
      customSessionFilesDir: resolvePath(dirsMod?.getCustomSessionFilesDir),
      blobsDir: resolvePath(dirsMod?.getBlobsDir),
      memoriesDir: resolvePath(dirsMod?.getMemoriesDir),
      predictStateDir: resolvePath(dirsMod?.getPredictStateDir, agentDir),
      historyDbPath: resolvePath(dirsMod?.getHistoryDbPath),
      agentDbPath: resolvePath(dirsMod?.getAgentDbPath),
      modelDbPath: resolvePath(dirsMod?.getModelDbPath),
      mcpConfigPath: resolvePath(dirsMod?.getMCPConfigPath),
    };

    const model = createPanelModel(entries, {
      data,
      conditions: buildConditions(mods, scope),
      store,
      tabs: Array.isArray(mods.defs.SETTING_TABS) ? [...mods.defs.SETTING_TABS] : undefined,
      tabGroups: (mods.defs.TAB_GROUPS ?? {}) as Record<string, readonly string[]>,
      onCommit: (path, value) => onChangeEffect(pi, path, value),
      allSettingIds,
      factoryDirs,
    });
    const state = createPanelState(model);

    panelOpen = true;
    try {
      await ctx.ui.custom(
        (ui: AnyRecord, theme: unknown, _keybindings: unknown, done: (result: unknown) => void) => {
          let finished = false;
          const finish = (): void => {
            if (finished) return;
            finished = true;
            try {
              done(undefined);
            } catch {
              // Already closed.
            }
          };
          return {
            render: (width: number): readonly string[] => {
              try {
                const size = ui.size?.();
                if (size && typeof size.rows === "number") {
                  state.uiSize = size;
                  state.pageSize = Math.max(5, Math.floor(size.rows) - 8);
                }
              } catch {
                // Size is best-effort; keep the previous page size.
              }
              return renderPanel(state, width, theme as PanelThemeLike | undefined);
            },
            handleInput: (input: string): void => {
              handlePanelKey(state, parseKey(input));
              if (state.requestShutdown) {
                finish();
                try {
                  ctx.shutdown?.();
                } catch {
                  // Shutdown is best-effort.
                }
              } else if (state.closed) {
                finish();
              } else {
                try {
                  ui.requestRender?.();
                } catch {
                  // Repaint is best-effort.
                }
              }
            },
            dispose: (): void => {
              panelOpen = false;
            },
          };
        },
        { overlay: true, fullscreen: true },
      );
    } finally {
      panelOpen = false;
    }
    return true;
  } catch (error) {
    panelOpen = false;
    const message = error instanceof Error ? error.message : String(error);
    notify(`한국어 설정 패널 오류: ${message} → /settings(영문) 사용`, "error");
    return false;
  }
}
