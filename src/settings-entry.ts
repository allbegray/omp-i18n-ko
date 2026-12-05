/**
 * Isolated second entry point — the only file with a static host literal.
 *
 * Registers the host settings registry `all()` into the shared patch state
 * (`./ko/settings-patch`) via `provideRegistry`, and the host `TAB_GROUPS`
 * ordering table via `provideTabGroups` (dynamic import in its own
 * try/catch, so one failing provision never blocks the other). The omp 19.x
 * loader resolves literal specifiers at load time and isolates entries: if
 * either subpath ever disappears, this entry fails alone and the main
 * entry's slash-menu translation keeps working (the built-in panel then
 * simply stays English).
 */
import { all } from "@oh-my-pi/pi-coding-agent/config/registry";
import { provideRegistry, provideTabGroups } from "./ko/settings-patch";

export default async function ompI18nKoSettingsEntry(_pi: unknown): Promise<void> {
  try {
    provideRegistry(all as unknown as () => unknown);
  } catch {
    // Registry unavailable: the built-in panel stays English.
  }
  try {
    const defs = await import("@oh-my-pi/pi-coding-agent/config/settings-defs").catch(() => null);
    if (defs?.TAB_GROUPS) provideTabGroups(defs.TAB_GROUPS);
  } catch {
    // TAB_GROUPS unavailable: section names stay English, labels still patch.
  }
}
