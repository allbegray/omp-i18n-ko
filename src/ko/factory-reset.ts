/**
 * Factory reset for `/ko factoryreset` (DECISIONS D18/D21).
 *
 * Unsets every registered setting in the global layer, then wipes data
 * files (auth, sessions, stats, caches, installed skills). User-authored
 * extension/command/theme directories and the plugins directory are
 * deliberately preserved. Host modules are imported dynamically inside
 * functions only (cached, `try/catch`-isolated), so this module has no
 * host literals at the top level and can be loaded lazily by index.ts.
 * Never throws into the host.
 */

import { existsSync, rmSync } from "node:fs";
import { basename, isAbsolute, join, resolve, sep } from "node:path";

type AnyRecord = Record<string, any>;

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

export interface FactoryResetResult {
  settingsOk: number;
  settingsFailed: number;
  filesOk: number;
  filesFailed: number;
  filesSkipped: boolean;
}

/**
 * Host modules for the reset, injectable for tests. When absent, the real
 * modules are imported dynamically (registry + settings singleton cached;
 * a failed import degrades to zero unset counts, never a throw).
 */
export interface FactoryResetDeps {
  registryMod?: AnyRecord;
  settingsMod?: AnyRecord;
  dirsMod?: AnyRecord;
}

interface HostModules {
  registry: AnyRecord;
  settingsMod: AnyRecord;
}

let hostPromise: Promise<HostModules | null> | null = null;

async function loadHostModules(): Promise<HostModules | null> {
  if (!hostPromise) {
    hostPromise = (async (): Promise<HostModules | null> => {
      try {
        const registry = (await import("@oh-my-pi/pi-coding-agent/config/registry")) as AnyRecord;
        const settingsMod = (await import("@oh-my-pi/pi-coding-agent/config/settings")) as AnyRecord;
        return { registry, settingsMod };
      } catch {
        return null;
      }
    })();
  }
  return hostPromise;
}

function resolvePath(fn: unknown, ...args: unknown[]): string | undefined {
  try {
    const value = typeof fn === "function" ? (fn as (...a: unknown[]) => unknown)(...args) : undefined;
    return typeof value === "string" && value.length > 0 ? value : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Factory reset: unset every registered setting from the global layer, then
 * wipe data files. Never throws.
 */
export async function runFactoryReset(deps?: FactoryResetDeps): Promise<FactoryResetResult> {
  let settingsOk = 0;
  let settingsFailed = 0;
  let filesOk = 0;
  let filesFailed = 0;
  let filesSkipped = true;

  try {
    let host: HostModules | null = null;
    if (deps?.registryMod && deps?.settingsMod) {
      host = { registry: deps.registryMod, settingsMod: deps.settingsMod };
    } else {
      try {
        host = await loadHostModules();
      } catch {
        host = null;
      }
    }

    const settingsSingleton: unknown = host?.settingsMod?.settings ?? host?.settingsMod;
    if (host && typeof host.registry.all === "function") {
      let all: unknown;
      try {
        all = host.registry.all();
      } catch {
        all = undefined;
      }
      if (Array.isArray(all)) {
        const lookup = typeof host.registry.lookup === "function" ? host.registry.lookup : undefined;
        for (const setting of all) {
          try {
            const id = (setting as AnyRecord)?.id;
            if (typeof id !== "string" || id.length === 0) continue;
            const handle = (lookup ? lookup(id) : undefined) ?? setting;
            const unset = (handle as AnyRecord)?.unset;
            if (typeof unset !== "function") {
              settingsFailed += 1;
              continue;
            }
            unset.call(handle, settingsSingleton);
            settingsOk += 1;
          } catch {
            settingsFailed += 1;
          }
        }
      }
    }

    let dirsMod: AnyRecord | null = deps?.dirsMod ?? null;
    if (!dirsMod) {
      try {
        dirsMod = (await import("@oh-my-pi/pi-utils/dirs")) as AnyRecord;
      } catch {
        dirsMod = null;
      }
    }
    const agentDir =
      resolvePath(dirsMod?.getAgentDir) ?? resolvePath(() => (settingsSingleton as AnyRecord | undefined)?.getAgentDir?.());
    const targets = factoryWipeTargets({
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
    });
    filesSkipped = targets.length === 0;
    const files = runFactoryWipe(targets);
    filesOk = files.ok;
    filesFailed = files.failed;
  } catch {
    // The reset never throws into the host; partial counts stand.
  }

  return { settingsOk, settingsFailed, filesOk, filesFailed, filesSkipped };
}
