import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  annotateValueLabel,
  applySettingsPatch,
  provideRegistry,
  provideTabGroups,
  restoreSettingsPatch,
  settingsPatchStatus,
  type SettingsKoData,
} from "./settings-patch";
import { factoryWipeTargets, runFactoryReset, runFactoryWipe } from "./factory-reset";

type AnyRecord = Record<string, any>;

function fakeSetting(id: string, ui: AnyRecord, extra: AnyRecord = {}): AnyRecord {
  return { id, type: extra.type ?? "string", enumValues: extra.enumValues, ui };
}

function installRegistry(settings: AnyRecord[]): void {
  provideRegistry(() => settings);
}

afterEach(() => {
  restoreSettingsPatch();
  provideTabGroups(null);
});

describe("annotateValueLabel", () => {
  test("annotates as 한국어(value), skips labels equal to the value", () => {
    expect(annotateValueLabel("local", "로컬")).toBe("로컬(local)");
    expect(annotateValueLabel("local", "Local")).toBe("Local");
    expect(annotateValueLabel("x", "이름)")).toBe("이름) (x)");
    expect(annotateValueLabel("x", "")).toBe("");
  });
});

describe("applySettingsPatch", () => {
  test("patches label, description and array options; restore brings originals back", () => {
    const ui: AnyRecord = {
      tab: "appearance",
      group: "Icons",
      label: "Icon Set",
      description: "Choose the icon set",
      options: [
        { value: "unicode", label: "Unicode", description: "Standard symbols" },
        { value: "nerd", label: "Nerd" },
        { value: "ascii", label: "ASCII" },
      ],
    };
    installRegistry([fakeSetting("symbolPreset", ui, { type: "enum" })]);
    const data: SettingsKoData = {
      settings: {
        symbolPreset: {
          label: "심볼 프리셋",
          description: "아이콘 글리프 세트",
          options: {
            unicode: { label: "유니코드", description: "표준 심볼" },
            nerd: "Nerd Font",
          },
        },
      },
    };

    const count = applySettingsPatch(data);
    // label 1 + description 1 + unicode(label+description) 2 + nerd label 1
    expect(count).toBe(5);
    expect(ui.label).toBe("심볼 프리셋");
    expect(ui.description).toBe("아이콘 글리프 세트");
    expect(ui.group).toBe("Icons");
    expect(ui.options[0]).toEqual({ value: "unicode", label: "유니코드(unicode)", description: "표준 심볼" });
    expect(ui.options[1].label).toBe("Nerd Font(nerd)");
    expect(ui.options[1].description).toBeUndefined();
    expect(ui.options[2].label).toBe("ASCII");
    expect(settingsPatchStatus()).toEqual({ applied: true, count: 5, registryAvailable: true });

    restoreSettingsPatch();
    expect(ui.label).toBe("Icon Set");
    expect(ui.description).toBe("Choose the icon set");
    expect(ui.options[0]).toEqual({ value: "unicode", label: "Unicode", description: "Standard symbols" });
    expect(settingsPatchStatus()).toEqual({ applied: false, count: 0, registryAvailable: true });
  });

  test("getter-defined description is patched as a value and the getter returns on restore", () => {
    let calls = 0;
    const ui: AnyRecord = {
      tab: "model",
      label: "Model",
      get description() {
        calls += 1;
        return `dynamic description ${calls}`;
      },
    };
    installRegistry([fakeSetting("some.model", ui)]);
    applySettingsPatch({ settings: { "some.model": { label: "모델", description: "모델 설명" } } });
    expect(ui.description).toBe("모델 설명");
    expect(calls).toBe(0);

    restoreSettingsPatch();
    expect(ui.description).toBe("dynamic description 1");
    expect(calls).toBe(1);
  });

  test("synthesizes enum options from enumValues; restore deletes the property", () => {
    const ui: AnyRecord = { tab: "interaction", label: "Confirm Clear", description: "Ask before clearing" };
    installRegistry([fakeSetting("input.confirmClear", ui, { type: "enum", enumValues: ["off", "on"] })]);
    const count = applySettingsPatch({
      settings: {
        "input.confirmClear": {
          options: {
            off: "끔",
            on: { label: "켬", description: "지우기 전 확인" },
          },
        },
      },
    });
    // synthesized option off 1 + on 1 + on description 1
    expect(count).toBe(3);
    expect(ui.options).toEqual([
      { value: "off", label: "끔(off)" },
      { value: "on", label: "켬(on)", description: "지우기 전 확인" },
    ]);

    restoreSettingsPatch();
    expect(Object.prototype.hasOwnProperty.call(ui, "options")).toBe(false);
    expect("options" in ui).toBe(false);
  });

  test("applying twice restores first, so annotations never stack and originals survive", () => {
    const ui: AnyRecord = {
      tab: "appearance",
      label: "Icon Set",
      description: "Choose",
      options: [{ value: "unicode", label: "Unicode" }],
    };
    installRegistry([fakeSetting("symbolPreset", ui, { type: "enum" })]);
    const data: SettingsKoData = {
      settings: { symbolPreset: { label: "심볼 프리셋", options: { unicode: "유니코드" } } },
    };
    const first = applySettingsPatch(data);
    const second = applySettingsPatch(data);
    expect(second).toBe(first);
    expect(ui.options[0].label).toBe("유니코드(unicode)");

    restoreSettingsPatch();
    expect(ui.label).toBe("Icon Set");
    expect(ui.options).toEqual([{ value: "unicode", label: "Unicode" }]);
  });

  test("no synthesis without ko options, and never for runtime-options strings", () => {
    const enumUi: AnyRecord = { tab: "interaction", label: "Enum No Ko", description: "d" };
    const runtimeUi: AnyRecord = { tab: "model", label: "Theme", description: "d", options: "runtime" };
    const emptyUi: AnyRecord = { tab: "interaction", label: "Enum Empty", description: "d" };
    installRegistry([
      fakeSetting("enum.noKo", enumUi, { type: "enum", enumValues: ["a", "b"] }),
      fakeSetting("theme.dark", runtimeUi),
      fakeSetting("enum.empty", emptyUi, { type: "enum", enumValues: ["a"] }),
    ]);
    const count = applySettingsPatch({
      settings: {
        "enum.noKo": { label: "라벨만" },
        "theme.dark": { label: "테마", options: { dark: "다크" } },
        "enum.empty": { options: {} },
      },
    });
    // two labels only
    expect(count).toBe(2);
    expect(Object.prototype.hasOwnProperty.call(enumUi, "options")).toBe(false);
    expect(runtimeUi.options).toBe("runtime");
    expect(Object.prototype.hasOwnProperty.call(emptyUi, "options")).toBe(false);
    expect(enumUi.label).toBe("라벨만");
  });

  test("no registry available: count 0, never throws", () => {
    provideRegistry(null);
    expect(applySettingsPatch({ settings: { x: { label: "엑스" } } })).toBe(0);
    expect(settingsPatchStatus()).toEqual({ applied: false, count: 0, registryAvailable: false });
  });

  test("mid-way failure restores partial patches and reports count 0", () => {
    const goodUi: AnyRecord = { tab: "model", label: "Good", description: "good" };
    const sealedUi: AnyRecord = { tab: "model", label: "Sealed", description: "sealed" };
    Object.defineProperty(sealedUi, "label", { value: "Sealed", configurable: false, writable: false });
    installRegistry([fakeSetting("good.one", goodUi), fakeSetting("sealed.two", sealedUi)]);
    const count = applySettingsPatch({
      settings: {
        "good.one": { label: "좋음" },
        "sealed.two": { label: "봉인" },
      },
    });
    expect(count).toBe(0);
    expect(goodUi.label).toBe("Good");
    expect(settingsPatchStatus().applied).toBe(false);
  });

  test("patches section names on both TAB_GROUPS and ui.group; restore brings both back", () => {
    const tabGroups = { appearance: ["Theme", "Composer"] };
    provideTabGroups(tabGroups);
    const themeUi: AnyRecord = { tab: "appearance", group: "Theme", label: "Theme", description: "d" };
    const composerUi: AnyRecord = { tab: "appearance", group: "Composer", label: "Composer", description: "d" };
    installRegistry([fakeSetting("theme.main", themeUi), fakeSetting("composer.main", composerUi)]);

    applySettingsPatch({
      settings: { "theme.main": { label: "테마 라벨" } },
      groups: { Theme: "테마" },
    });
    expect(tabGroups.appearance).toEqual(["테마 (Theme)", "Composer"]);
    expect(themeUi.group).toBe("테마 (Theme)");
    expect(composerUi.group).toBe("Composer");
    // Host sections are keyed by an ASCII-only slugify(group): the mixed
    // form must keep the same slug as the English original (never "").
    const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    expect(slug(themeUi.group)).toBe(slug("Theme"));
    expect(slug(themeUi.group)).not.toBe("");
    expect(themeUi.group).toContain("(Theme)");

    restoreSettingsPatch();
    expect(tabGroups.appearance).toEqual(["Theme", "Composer"]);
    expect(themeUi.group).toBe("Theme");
    expect(themeUi.label).toBe("Theme");
  });

  test("frozen TAB_GROUPS array skips section patching entirely, labels still patch", () => {
    const frozen = Object.freeze(["Theme", "Composer"]);
    provideTabGroups({ appearance: frozen });
    const themeUi: AnyRecord = { tab: "appearance", group: "Theme", label: "Theme", description: "d" };
    installRegistry([fakeSetting("theme.main", themeUi)]);

    applySettingsPatch({
      settings: { "theme.main": { label: "테마 라벨" } },
      groups: { Theme: "테마" },
    });
    expect(themeUi.label).toBe("테마 라벨");
    expect(themeUi.group).toBe("Theme");
    expect(frozen[0]).toBe("Theme");

    restoreSettingsPatch();
    expect(themeUi.label).toBe("Theme");
  });

  test("no TAB_GROUPS provided: ui.group unchanged even with a groups map", () => {
    provideTabGroups(null);
    const themeUi: AnyRecord = { tab: "appearance", group: "Theme", label: "Theme", description: "d" };
    installRegistry([fakeSetting("theme.main", themeUi)]);

    applySettingsPatch({
      settings: { "theme.main": { label: "테마 라벨" } },
      groups: { Theme: "테마" },
    });
    expect(themeUi.label).toBe("테마 라벨");
    expect(themeUi.group).toBe("Theme");
  });

  test("count includes section replacements and re-apply stays idempotent", () => {
    const tabGroups = { appearance: ["Theme", "Composer"] };
    provideTabGroups(tabGroups);
    const themeUi: AnyRecord = { tab: "appearance", group: "Theme", label: "Theme", description: "d" };
    installRegistry([fakeSetting("theme.main", themeUi)]);
    const data: SettingsKoData = {
      settings: { "theme.main": { label: "테마 라벨" } },
      groups: { Theme: "테마" },
    };

    const first = applySettingsPatch(data);
    // label 1 + TAB_GROUPS element 1 + ui.group 1
    expect(first).toBe(3);
    expect(settingsPatchStatus()).toEqual({ applied: true, count: 3, registryAvailable: true });

    const second = applySettingsPatch(data);
    expect(second).toBe(3);
    expect(tabGroups.appearance).toEqual(["테마 (Theme)", "Composer"]);
    expect(themeUi.group).toBe("테마 (Theme)");

    restoreSettingsPatch();
    expect(tabGroups.appearance).toEqual(["Theme", "Composer"]);
    expect(themeUi.group).toBe("Theme");
    expect(themeUi.label).toBe("Theme");
  });

  test("identity translation keeps the plain English section name, no duplicated parens", () => {
    const tabGroups = { shell: ["Bash", "Eval & Runtimes"] };
    provideTabGroups(tabGroups);
    const bashUi: AnyRecord = { tab: "shell", group: "Bash", label: "Bash", description: "d" };
    installRegistry([fakeSetting("shell.bash", bashUi)]);

    applySettingsPatch({
      settings: { "shell.bash": { label: "배시" } },
      groups: { Bash: "Bash" },
    });
    expect(bashUi.group).toBe("Bash");
    expect(tabGroups.shell[0]).toBe("Bash");

    restoreSettingsPatch();
    expect(bashUi.group).toBe("Bash");
    expect(tabGroups.shell[0]).toBe("Bash");
  });
});

describe("factory wipe", () => {
  test("factoryWipeTargets guards reject unusable agent dirs", () => {
    expect(factoryWipeTargets({})).toEqual([]);
    expect(factoryWipeTargets({ agentDir: "/" })).toEqual([]);
    expect(factoryWipeTargets({ agentDir: process.env.HOME ?? "" })).toEqual([]);
    expect(factoryWipeTargets({ agentDir: join(tmpdir(), "notagent") })).toEqual([]);
    expect(factoryWipeTargets({ agentDir: "relative/agent" })).toEqual([]);
  });

  test("factoryWipeTargets lists data targets and excludes plugins and user code dirs", () => {
    const root = mkdtempSync(join(tmpdir(), "omp-factory-targets-"));
    try {
      const agentDir = join(root, "agent");
      const statsDb = join(root, "stats.db");
      const pluginsSibling = join(root, "plugins");
      const input = { agentDir, statsDbPath: statsDb, pluginsDir: pluginsSibling } as any;
      const targets = factoryWipeTargets(input);
      expect(targets).toContain(join(agentDir, "config.yml"));
      expect(targets).toContain(join(agentDir, "agent.db"));
      expect(targets).toContain(join(agentDir, "agent.db-wal"));
      expect(targets).toContain(join(agentDir, "sessions"));
      expect(targets).toContain(join(agentDir, "cache"));
      expect(targets).toContain(join(agentDir, "skills"));
      expect(targets).toContain(join(agentDir, "managed-skills"));
      expect(targets).toContain(statsDb);
      expect(targets).toContain(statsDb + "-shm");
      expect(targets).not.toContain(pluginsSibling);
      expect(targets).not.toContain(join(agentDir, "plugins"));
      expect(targets).not.toContain(join(agentDir, "extensions"));
      expect(targets).not.toContain(join(agentDir, "commands"));
      expect(targets).not.toContain(join(agentDir, "themes"));
      for (const target of targets) expect(target.includes("/plugins/")).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("runFactoryWipe removes existing targets, skips missing ones, never throws", () => {
    const root = mkdtempSync(join(tmpdir(), "omp-factory-wipe-"));
    try {
      const agentDir = join(root, "agent");
      mkdirSync(join(agentDir, "sessions", "sub"), { recursive: true });
      writeFileSync(join(agentDir, "config.yml"), "x");
      writeFileSync(join(agentDir, "sessions", "sub", "file.txt"), "x");
      const result = runFactoryWipe([
        join(agentDir, "config.yml"),
        join(agentDir, "sessions"),
        join(agentDir, "missing.db"),
      ]);
      expect(result).toEqual({ ok: 2, failed: 0 });
      expect(existsSync(join(agentDir, "config.yml"))).toBe(false);
      expect(existsSync(join(agentDir, "sessions"))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("runFactoryReset unsets every setting and wipes files (injected host modules)", async () => {
    const root = mkdtempSync(join(tmpdir(), "omp-factory-reset-"));
    try {
      const agentDir = join(root, "agent");
      mkdirSync(agentDir, { recursive: true });
      writeFileSync(join(agentDir, "config.yml"), "x");
      const unsetIds: string[] = [];
      const handles: AnyRecord[] = ["a.b", "c.d"].map(id => ({
        id,
        unset: (_scope: unknown) => {
          unsetIds.push(id);
        },
      }));
      const result = await runFactoryReset({
        registryMod: {
          all: () => handles,
          lookup: (id: string) => handles.find(h => h.id === id),
        },
        settingsMod: { settings: { getAgentDir: () => agentDir } },
        dirsMod: { getAgentDir: () => agentDir },
      });
      expect(unsetIds).toEqual(["a.b", "c.d"]);
      expect(result.settingsOk).toBe(2);
      expect(result.settingsFailed).toBe(0);
      expect(result.filesOk).toBe(1);
      expect(result.filesFailed).toBe(0);
      expect(result.filesSkipped).toBe(false);
      expect(existsSync(join(agentDir, "config.yml"))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
