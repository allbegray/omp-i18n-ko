/**
 * Korean `/settings` through the settings registry.
 *
 * omp 19 draws `/settings` with reactive pi-tui nodes, so an extension can no
 * longer wrap or re-render that screen. What the screen shows for each row
 * (label, description, option labels) still comes from the registry
 * definitions' `ui` objects, read every time the screen opens. This module
 * swaps those strings to Korean in memory and can swap them back for
 * `/ko off`. Nothing is written to disk; omp starts in English again without
 * the extension.
 *
 * The registry subpath (`@oh-my-pi/pi-coding-agent/config/registry`) is the
 * one extensions.md documents for settings access. omp resolves it only as a
 * literal import, and refuses to load a module whose literal names a path it
 * no longer provides. So it is imported only by `../settings-extension.ts`, a
 * second extension entry that hands `all` over through `provideRegistry`:
 * if a future omp moves the subpath, that entry fails alone and the slash
 * menu translation keeps working.
 */

type AnyRecord = Record<string, any>;

/** Korean override for one option: a bare label, or label + description. */
export type OptionTranslation = string | { label?: string; description?: string };

export interface SettingTranslation {
  label?: string;
  description?: string;
  options?: Record<string, OptionTranslation>;
}

export type SettingsTranslations = Record<string, SettingTranslation>;

/**
 * One property swap. `original` is the host's own property descriptor
 * (absent when the value comes from the prototype or did not exist); keeping
 * the descriptor, not the value, lets a host getter (descriptions that format
 * key hints) come back intact on `/ko off`, and an added property go away.
 */
export interface Patch {
  target: AnyRecord;
  key: "label" | "description" | "options";
  original: PropertyDescriptor | undefined;
  ko: unknown;
}

// Shared through a global symbol, not a module variable: omp may give each
// extension entry its own copy of this module.
const REGISTRY_KEY = Symbol.for("omp-i18n-ko.registry.all");

/** Called by the settings extension entry with the host registry's `all`. */
export function provideRegistry(all: () => unknown): void {
  (globalThis as AnyRecord)[REGISTRY_KEY] = all;
}

/** Settings definitions from the host registry, or why they are unavailable. */
export function loadRegistrySettings(): unknown[] | string {
  const all = (globalThis as AnyRecord)[REGISTRY_KEY];
  if (typeof all !== "function") return "설정 확장 미로드";
  try {
    const settings = all();
    return Array.isArray(settings) ? settings : Array.from(settings as Iterable<unknown>);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/**
 * Option labels keep the raw value visible, in the slash menu's
 * `한국어(english)` shape: `로컬(local)`. The settings list shows the raw value
 * in each row, so the annotation ties the submenu entry to it. A label that
 * already reads as the value stays as is; one ending in `)` gets a space.
 */
export function annotateValueLabel(value: string, label: string): string {
  const trimmed = label.trim();
  if (!trimmed || trimmed.toLowerCase() === value.toLowerCase()) return label;
  const glue = trimmed.endsWith(")") ? " " : "";
  return `${label}${glue}(${value})`;
}

function addPatch(patches: Patch[], target: AnyRecord, key: Patch["key"], ko: unknown): void {
  const en = target[key];
  // Only string-valued fields: anything else (a future function or node)
  // keeps its host behavior.
  if (typeof en !== "string" || typeof ko !== "string" || ko.length === 0 || en === ko) return;
  if (patches.some(p => p.target === target && p.key === key)) return;
  patches.push({ target, key, original: Object.getOwnPropertyDescriptor(target, key), ko });
}

/**
 * Plan the swaps for every setting the data translates. Group names are left
 * alone: the screen orders sections by their English names.
 */
export function planPatches(settings: Iterable<unknown>, data: SettingsTranslations): Patch[] {
  const patches: Patch[] = [];
  for (const setting of settings) {
    try {
      const id = (setting as AnyRecord)?.id;
      const ui = (setting as AnyRecord)?.ui as AnyRecord | undefined;
      if (typeof id !== "string" || !ui || typeof ui !== "object") continue;
      const translation = data[id];
      if (!translation) continue;
      addPatch(patches, ui, "label", translation.label);
      addPatch(patches, ui, "description", translation.description);
      if (!translation.options) continue;
      if (!("options" in ui)) {
        // An enum without `ui.options` shows its raw values. Giving it an
        // option list turns the row into a menu of Korean labels; the values
        // and their validation stay the host's.
        const values = (setting as AnyRecord).enumValues;
        if (!Array.isArray(values) || !values.some(v => translation.options![String(v)])) continue;
        const options = values.map(raw => {
          const value = String(raw);
          const entry = translation.options![value];
          const label = typeof entry === "string" ? entry : entry?.label;
          const description = typeof entry === "object" ? entry.description : undefined;
          return {
            value: raw,
            label: typeof label === "string" ? annotateValueLabel(value, label) : value,
            ...(typeof description === "string" ? { description } : {}),
          };
        });
        patches.push({ target: ui, key: "options", original: undefined, ko: options });
        continue;
      }
      if (!Array.isArray(ui.options)) continue;
      for (const option of ui.options as unknown[]) {
        if (!option || typeof option !== "object") continue;
        const raw = (option as AnyRecord).value;
        if (typeof raw !== "string" && typeof raw !== "number") continue;
        const value = String(raw);
        const entry = translation.options[value];
        if (!entry) continue;
        const label = typeof entry === "string" ? entry : entry.label;
        if (typeof label === "string") addPatch(patches, option as AnyRecord, "label", annotateValueLabel(value, label));
        if (typeof entry === "object") addPatch(patches, option as AnyRecord, "description", entry.description);
      }
    } catch {
      // A single unreadable setting never blocks the others.
    }
  }
  return patches;
}

/** Show Korean (`on`) or the original English; returns how many swaps took. */
export function applyPatches(patches: readonly Patch[], on: boolean): number {
  let applied = 0;
  for (const patch of patches) {
    try {
      // defineProperty, not assignment: it also replaces getter-only fields.
      if (on) {
        Object.defineProperty(patch.target, patch.key, {
          value: patch.ko,
          writable: true,
          configurable: true,
          enumerable: true,
        });
      } else if (patch.original) {
        Object.defineProperty(patch.target, patch.key, patch.original);
      } else {
        delete patch.target[patch.key];
      }
      applied++;
    } catch {
      // Frozen or non-configurable definition: that row stays English.
    }
  }
  return applied;
}
