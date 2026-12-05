/**
 * Settings registry patch engine — Koreanizes the built-in omp settings
 * panel by replacing label/description/warning/option strings and section (group)
 * names on the registry's `ui` objects in memory (DECISIONS D21, D22).
 *
 * The built-in panel keeps every host feature (previews, plugins page,
 * editors, mouse, keymaps) because it keeps rendering from the same registry
 * objects; only the strings change. Every replacement goes through
 * `Object.defineProperty` with the previous own descriptor backed up, so
 * `/ko off` and extension removal restore the exact original property
 * (getter-backed descriptions included, absent properties deleted again).
 *
 * This module contains no host imports. The isolated second entry
 * (`src/settings-entry.ts`) feeds the host registry `all()` function in via
 * `provideRegistry` and the host `TAB_GROUPS` ordering table via
 * `provideTabGroups`; state lives in a `Symbol.for` global slot because the
 * two entries may run in separate module graphs.
 *
 * Failure contract: applying never throws. A mid-way failure restores every
 * partial backup and degrades to the English built-in panel.
 */

/** Korean override for one option: a bare label, or label + description. */
export type OptionTranslation = string | { label?: string; description?: string };

/** Korean override for one setting. */
export interface KoSetting {
  label?: string;
  description?: string;
  warning?: string;
  options?: Record<string, OptionTranslation>;
}

/** Settings translation data loaded from `src/ko-data/*.json` by index.ts. */
export interface SettingsKoData {
  settings?: Record<string, KoSetting>;
  /** Section (group) names: English `ui.group` string -> Korean; the patch renders the mixed `한국어 (English)` display form (D22). */
  groups?: Record<string, string>;
}

interface PatchRecord {
  target: object;
  key: string;
  /** Previous own descriptor, or undefined when the property was absent/inherited. */
  descriptor: PropertyDescriptor | undefined;
}

interface GroupElementBackup {
  arr: string[];
  index: number;
  value: string;
}

interface SharedState {
  allFn: (() => unknown) | null;
  backups: PatchRecord[];
  applied: boolean;
  count: number;
  tabGroups: Record<string, readonly string[]> | null;
  groupBackups: GroupElementBackup[];
}

const SLOT = Symbol.for("omp-i18n-ko.settingsPatch.v1");

function state(): SharedState {
  const g = globalThis as Record<symbol, SharedState | undefined>;
  let s = g[SLOT];
  if (!s) {
    s = { allFn: null, backups: [], applied: false, count: 0, tabGroups: null, groupBackups: [] };
    g[SLOT] = s;
  }
  // Hot-reloaded slot from an older module version: fill the newer fields.
  if (s.tabGroups === undefined) s.tabGroups = null;
  if (!Array.isArray(s.groupBackups)) s.groupBackups = [];
  return s;
}

/** Register the host registry `all()` function. Called by the isolated entry. */
export function provideRegistry(allFn: (() => unknown) | null): void {
  try {
    state().allFn = typeof allFn === "function" ? allFn : null;
  } catch {
    // Registration is best-effort; without it the panel stays English.
  }
}

/**
 * Register the host `TAB_GROUPS` ordering table (tab -> ordered group names).
 * Section patching needs it: the panel sorts settings by
 * `TAB_GROUPS[tab].indexOf(ui.group)`, so patching only one side would move
 * every Koreanized section to the unmatched tail. A non-object argument
 * clears the table (group patching is then skipped entirely).
 */
export function provideTabGroups(tabGroups: unknown): void {
  try {
    const valid =
      tabGroups !== null && typeof tabGroups === "object" && !Array.isArray(tabGroups);
    state().tabGroups = valid ? (tabGroups as Record<string, readonly string[]>) : null;
  } catch {
    // Registration is best-effort; without it section names stay English.
  }
}

export function settingsPatchStatus(): { applied: boolean; count: number; registryAvailable: boolean } {
  try {
    const s = state();
    return { applied: s.applied, count: s.applied ? s.count : 0, registryAvailable: typeof s.allFn === "function" };
  } catch {
    return { applied: false, count: 0, registryAvailable: false };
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

function restoreRecords(records: readonly PatchRecord[]): void {
  for (let i = records.length - 1; i >= 0; i--) {
    const record = records[i]!;
    try {
      if (record.descriptor === undefined) {
        delete (record.target as Record<string, unknown>)[record.key];
      } else {
        Object.defineProperty(record.target, record.key, record.descriptor);
      }
    } catch {
      // One unrestorable property never blocks restoring the rest.
    }
  }
}

function restoreGroupElements(records: readonly GroupElementBackup[]): void {
  for (let i = records.length - 1; i >= 0; i--) {
    const record = records[i]!;
    try {
      record.arr[record.index] = record.value;
    } catch {
      // One unrestorable element never blocks restoring the rest.
    }
  }
}

/** Restore every patched property to its original descriptor. Never throws. */
export function restoreSettingsPatch(): void {
  try {
    const s = state();
    restoreRecords(s.backups);
    s.backups = [];
    restoreGroupElements(s.groupBackups);
    s.groupBackups = [];
    s.applied = false;
    s.count = 0;
  } catch {
    // Restore is best-effort; a stuck patch still never breaks the host.
  }
}

function koLabelOf(entry: OptionTranslation | undefined): string | undefined {
  if (typeof entry === "string") return entry;
  return entry && typeof entry === "object" && typeof entry.label === "string" ? entry.label : undefined;
}

function koDescriptionOf(entry: OptionTranslation | undefined): string | undefined {
  return entry && typeof entry === "object" && typeof entry.description === "string" ? entry.description : undefined;
}

/**
 * Apply ko-data translations onto the registry `ui` objects.
 *
 * Idempotent: re-applying first restores the previous patch, so backups
 * always hold the host originals. Returns the number of individual
 * replacements (each label/description/warning, each option label/description, and
 * each synthesized enum option, plus one per synthesized description, plus
 * each section-name replacement on both sides: every patched `ui.group`
 * descriptor and every patched `TAB_GROUPS` element).
 * On a mid-way failure in the label/description/option pass every partial
 * patch (section patches included) is restored and 0 is returned. The
 * section-name pass runs separately afterwards: its failure rolls back only
 * the section patches and leaves the label pass intact, degrading to
 * English section headings.
 */
export function applySettingsPatch(data: SettingsKoData | null | undefined): number {
  const s = state();
  if (s.applied) restoreSettingsPatch();

  const settings =
    data?.settings && typeof data.settings === "object" ? data.settings : undefined;
  const groupsMap: Record<string, string> = {};
  if (data?.groups && typeof data.groups === "object" && !Array.isArray(data.groups)) {
    for (const [english, korean] of Object.entries(data.groups)) {
      if (typeof korean === "string" && korean.length > 0) groupsMap[english] = korean;
    }
  }
  if (typeof s.allFn !== "function") return 0;
  if (!settings && Object.keys(groupsMap).length === 0) return 0;

  const backups: PatchRecord[] = [];
  const groupBackups: GroupElementBackup[] = [];
  let count = 0;

  const define = (target: object, key: string, value: unknown): void => {
    backups.push({ target, key, descriptor: Object.getOwnPropertyDescriptor(target, key) });
    Object.defineProperty(target, key, { value, configurable: true, enumerable: true, writable: true });
  };

  let allList: unknown[] | null = null;
  try {
    const all = s.allFn();
    if (!Array.isArray(all)) return 0;
    allList = all;

    for (const raw of all) {
      if (!raw || typeof raw !== "object") continue;
      const setting = raw as Record<string, unknown>;
      const id = setting.id;
      if (typeof id !== "string") continue;
      const ko = settings?.[id];
      if (!ko || typeof ko !== "object") continue;
      const ui = setting.ui;
      if (!ui || typeof ui !== "object") continue;
      const uiRecord = ui as Record<string, unknown>;

      if (typeof ko.label === "string" && ko.label.length > 0) {
        define(uiRecord, "label", ko.label);
        count += 1;
      }
      if (typeof ko.description === "string" && ko.description.length > 0) {
        define(uiRecord, "description", ko.description);
        count += 1;
      }
      if (
        typeof uiRecord.warning === "string" &&
        uiRecord.warning.length > 0 &&
        typeof ko.warning === "string" &&
        ko.warning.length > 0
      ) {
        define(uiRecord, "warning", ko.warning);
        count += 1;
      }

      const koOptions =
        ko.options && typeof ko.options === "object" && !Array.isArray(ko.options) ? ko.options : undefined;
      if (!koOptions) continue;

      if (Array.isArray(uiRecord.options)) {
        let replacements = 0;
        const next = uiRecord.options.map(option => {
          if (!option || typeof option !== "object") return option;
          const value = (option as Record<string, unknown>).value;
          if (typeof value !== "string") return option;
          const entry = koOptions[value];
          if (entry === undefined) return option;
          const patch: Record<string, unknown> = {};
          const koLabel = koLabelOf(entry);
          if (koLabel !== undefined && koLabel.length > 0) {
            patch.label = annotateValueLabel(value, koLabel);
            replacements += 1;
          }
          const koDescription = koDescriptionOf(entry);
          if (koDescription !== undefined) {
            patch.description = koDescription;
            replacements += 1;
          }
          return Object.keys(patch).length > 0 ? { ...(option as object), ...patch } : option;
        });
        if (replacements > 0) {
          define(uiRecord, "options", next);
          count += replacements;
        }
      } else if (
        uiRecord.options !== "runtime" &&
        setting.type === "enum" &&
        Array.isArray(setting.enumValues) &&
        setting.enumValues.length > 0 &&
        Object.keys(koOptions).length > 0
      ) {
        // Enum setting with no `ui.options` array: synthesize the option
        // list from `enumValues` so the built-in panel opens its submenu
        // editor. Every value is included; untranslated values keep the
        // raw value as the label.
        const synthesized: Array<{ value: string; label: string; description?: string }> = [];
        let replacements = 0;
        for (const value of setting.enumValues) {
          if (typeof value !== "string") continue;
          const entry = koOptions[value];
          const koLabel = koLabelOf(entry);
          const option: { value: string; label: string; description?: string } = {
            value,
            label: koLabel ? annotateValueLabel(value, koLabel) : value,
          };
          const koDescription = koDescriptionOf(entry);
          if (koDescription !== undefined) option.description = koDescription;
          synthesized.push(option);
          replacements += 1; // the synthesized option itself
          if (koDescription !== undefined) replacements += 1;
        }
        if (synthesized.length > 0) {
          define(uiRecord, "options", synthesized);
          count += replacements;
        }
      }
      // Tab chrome stays untouched: tab names, the panel title, and the
      // footer are rendered by the host overlay itself, outside the
      // registry data (D22). Section (`ui.group`) names are patched below.
    }
  } catch {
    restoreRecords(backups);
    return 0;
  }

  // Section-name pass. The panel heading label is the setting's `ui.group`
  // string itself, and rows are sorted by `TAB_GROUPS[tab].indexOf(group)`
  // with unmatched groups ranked last — so both sides must change together
  // or ordering/grouping breaks. The host also keys sections by
  // `slugify(group)` (ASCII-only), so the display form keeps the English
  // name in parentheses to preserve section identity (D22). A failure here
  // rolls back only the section patches; the label pass above stays applied.
  count += patchGroupNames(s, allList ?? [], groupsMap, define, backups, groupBackups);

  s.backups = backups;
  s.groupBackups = groupBackups;
  s.applied = true;
  s.count = count;
  return count;
}

/**
 * Display form for a section name: Korean first with the English original
 * in parentheses, e.g. `테마 (Theme)`. The host keys sections by an
 * ASCII-only `slugify(group)`, so a pure-Korean name would slugify to ""
 * and collapse every section into one; the parenthetical English keeps
 * each section's slug non-empty and distinct (equal to the original slug
 * whenever the Korean text carries no ASCII tokens of its own). Identity translations (proper
 * nouns kept in English) stay plain, with no duplicated parentheses.
 */
function groupDisplay(english: string, korean: string): string {
  return korean === english ? english : `${korean} (${english})`;
}

/**
 * Patch section names on both sides (`TAB_GROUPS` elements in place and
 * `ui.group` descriptors). Returns the number of replacements made, 0 when
 * the pass is skipped or rolled back. Never throws.
 *
 * Skipped entirely when the group map is empty, no `TAB_GROUPS` table was
 * provided, or any tab array that would be touched is frozen.
 */
function patchGroupNames(
  s: SharedState,
  allList: unknown[],
  groupsMap: Record<string, string>,
  define: (target: object, key: string, value: unknown) => void,
  backups: PatchRecord[],
  groupBackups: GroupElementBackup[],
): number {
  try {
    if (Object.keys(groupsMap).length === 0) return 0;
    const tabGroups = s.tabGroups;
    if (!tabGroups || typeof tabGroups !== "object") return 0;

    const touched: Array<{ arr: string[]; index: number; display: string }> = [];
    for (const tabArray of Object.values(tabGroups)) {
      if (!Array.isArray(tabArray)) continue;
      const arr = tabArray as string[];
      let tabTouched = false;
      for (let i = 0; i < arr.length; i++) {
        const current = arr[i];
        if (typeof current !== "string") continue;
        const korean = groupsMap[current];
        if (korean === undefined) continue;
        tabTouched = true;
        touched.push({ arr, index: i, display: groupDisplay(current, korean) });
      }
      if (tabTouched && Object.isFrozen(arr)) return 0;
    }
    if (touched.length === 0) return 0;

    const uiBackupStart = backups.length;
    let replaced = 0;
    try {
      for (const patch of touched) {
        groupBackups.push({ arr: patch.arr, index: patch.index, value: patch.arr[patch.index]! });
        patch.arr[patch.index] = patch.display;
        replaced += 1;
      }
      for (const raw of allList) {
        if (!raw || typeof raw !== "object") continue;
        const ui = (raw as Record<string, unknown>).ui;
        if (!ui || typeof ui !== "object") continue;
        const uiRecord = ui as Record<string, unknown>;
        const current = uiRecord.group;
        if (typeof current !== "string") continue;
        const korean = groupsMap[current];
        if (korean === undefined) continue;
        define(uiRecord, "group", groupDisplay(current, korean));
        replaced += 1;
      }
    } catch {
      // Roll back only this pass: elements by direct assignment, then the
      // `ui.group` descriptors made above, and drop their backup records.
      restoreGroupElements(groupBackups);
      groupBackups.length = 0;
      restoreRecords(backups.slice(uiBackupStart));
      backups.length = uiBackupStart;
      return 0;
    }
    return replaced;
  } catch {
    return 0;
  }
}
