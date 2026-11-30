/**
 * Second extension entry: the only file that imports an omp internal module.
 *
 * It hands the settings registry to `./ko/settings-registry` and does nothing
 * else; `./index.ts` plans and applies the Korean `/settings` strings. Kept as
 * its own entry (package.json `omp.extensions`) so that if a future omp moves
 * this documented subpath, omp skips this entry only and the slash menu
 * translation in `./index.ts` keeps loading (DECISIONS.md D16).
 */
import { all } from "@oh-my-pi/pi-coding-agent/config/registry";
import { provideRegistry } from "./ko/settings-registry";

export default function ompI18nKoSettings(): void {
  provideRegistry(all);
}
