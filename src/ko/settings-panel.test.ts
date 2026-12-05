import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { displayWidth } from "./line-translate";
import {
  annotateValueLabel,
  buildPanelEntries,
  createPanelModel,
  createPanelState,
  factoryWipeTargets,
  handlePanelKey,
  parseKey,
  renderPanel,
  runFactoryWipe,
  translateOptions,
  type PanelEntry,
  type PanelStore,
  type SettingsKoData,
} from "./settings-panel";

const strip = (s: string) => s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?/g, "");
const plain = (lines: readonly string[]) => lines.map(strip).join("\n");

function entry(partial: Partial<PanelEntry>): PanelEntry {
  return {
    id: "x.y",
    type: "string",
    tab: "appearance",
    group: "",
    label: "레이블",
    labelEn: "Label",
    description: "설명",
    descriptionEn: "Description",
    hasRuntimeOptions: false,
    isCredential: false,
    ...partial,
  };
}

function stubStore(initial: Record<string, unknown>) {
  const values = new Map<string, unknown>(Object.entries(initial));
  const writes: Array<[string, unknown]> = [];
  const unsets: string[] = [];
  const unsetThrows = new Set<string>();
  const types = new Map<string, string>();
  const store: PanelStore = {
    read: id => values.get(id),
    write: (id, value) => {
      writes.push([id, value]);
      values.set(id, value);
    },
    unset: id => {
      unsets.push(id);
      if (unsetThrows.has(id)) throw new Error(`unset failed: ${id}`);
      values.delete(id);
    },
    parseText: (id, text) => {
      const type = types.get(id) ?? "";
      if (type === "number") {
        const n = Number(text);
        if (text.trim() === "" || Number.isNaN(n)) throw new Error("Invalid number");
        return n;
      }
      if (type === "array" || type === "record") return JSON.parse(text) as unknown;
      return text;
    },
  };
  return { store, values, writes, types, unsets, unsetThrows };
}

const data: SettingsKoData = {
  chrome: {
    tabs: [
      ["Appearance", "모양"],
      ["Model", "모델"],
    ],
    groups: [
      ["Theme", "테마"],
      ["Thinking", "사고"],
    ],
  },
};

function fixture() {
  const { store, values, writes, types, unsets, unsetThrows } = stubStore({
    "composer.shape": "native",
    "theme.dark": "titanium",
    symbolPreset: "unicode",
    colorBlindMode: false,
    defaultThinkingLevel: "auto",
    reasoning: true,
  });
  types.set("theme.dark", "string");
  const entries: PanelEntry[] = [
    entry({ id: "composer.shape", label: "컴포저 모양", labelEn: "Composer Shape" }),
    entry({ id: "theme.dark", label: "다크 테마", labelEn: "Dark Theme", group: "Theme", descriptionEn: "Theme used when the terminal has a dark background" }),
    entry({
      id: "symbolPreset",
      type: "enum",
      label: "심볼 프리셋",
      labelEn: "Symbol Preset",
      group: "Theme",
      options: [
        { value: "unicode", label: "유니코드(unicode)" },
        { value: "nerd", label: "Nerd Font(nerd)" },
        { value: "ascii", label: "ASCII(ascii)" },
      ],
    }),
    entry({ id: "colorBlindMode", type: "boolean", label: "색맹 모드", labelEn: "Color Blind Mode", group: "Theme" }),
    entry({
      id: "defaultThinkingLevel",
      type: "enum",
      tab: "model",
      group: "Thinking",
      label: "사고 수준",
      labelEn: "Thinking Level",
      description: "사고 지원 모델의 추론 깊이",
      descriptionEn: "Reasoning depth for thinking-capable models",
      options: [
        { value: "auto", label: "자동(auto)" },
        { value: "low", label: "낮음(low)" },
      ],
    }),
    entry({ id: "reasoning", type: "boolean", tab: "model", group: "Thinking", label: "추론", labelEn: "Reasoning" }),
  ];
  const model = createPanelModel(entries, {
    data,
    store,
    tabs: ["appearance", "model"],
    tabGroups: { appearance: ["Theme"], model: ["Thinking"] },
    // One non-entry internal id, like setupVersion in the real registry.
    allSettingIds: [...entries.map(entry => entry.id), "setupVersion"],
  });
  const state = createPanelState(model, 8);
  return { state, values, writes, unsets, unsetThrows };
}

const key = (state: ReturnType<typeof fixture>["state"], data: string) =>
  handlePanelKey(state, parseKey(data));

describe("renderPanel list mode", () => {
  test("shows Korean title, tab, entry labels and the footer hint", () => {
    const { state } = fixture();
    const out = plain(renderPanel(state, 100));
    expect(out).toContain("설정");
    expect(out).toContain("모양");
    expect(out).toContain("모델");
    expect(out).toContain("컴포저 모양");
    expect(out).toContain("Esc 닫기");
  });

  test("every rendered line fits the requested width (wide and narrow)", () => {
    const { state } = fixture();
    for (const width of [100, 40]) {
      for (const line of renderPanel(state, width)) {
        expect(displayWidth(strip(line))).toBeLessThanOrEqual(width);
      }
    }
  });

  test("renders without a theme (no ANSI) too", () => {
    const { state } = fixture();
    const out = renderPanel(state, 80).join("\n");
    expect(out).not.toContain("\x1b[");
    expect(out).toContain("컴포저 모양");
  });
});

describe("handlePanelKey list mode", () => {
  test("Down moves the selection marker to the next entry", () => {
    const { state } = fixture();
    key(state, "\x1b[B");
    const lines = renderPanel(state, 100).map(strip);
    const selected = lines.find(line => line.includes("❯") && line.includes("다크 테마"));
    expect(selected).toBeDefined();
  });

  test("Tab switches to the next tab", () => {
    const { state } = fixture();
    key(state, "\t");
    const out = plain(renderPanel(state, 100));
    expect(out).toContain("사고 수준");
  });

  test("Enter on a boolean toggles it through the store", () => {
    const { state, writes } = fixture();
    key(state, "\x1b[B");
    key(state, "\x1b[B");
    key(state, "\x1b[B"); // colorBlindMode
    key(state, "\r");
    expect(writes).toEqual([["colorBlindMode", true]]);
  });

  test("Esc in list mode closes the panel", () => {
    const { state } = fixture();
    key(state, "\x1b");
    expect(state.closed).toBe(true);
  });
});

describe("submenu mode", () => {
  test("Enter commits the chosen enum value and returns to the list", () => {
    const { state, writes } = fixture();
    key(state, "\x1b[B");
    key(state, "\x1b[B"); // symbolPreset
    key(state, "\r");
    expect(state.mode).toBe("submenu");
    expect(plain(renderPanel(state, 100))).toContain("유니코드(unicode)");
    key(state, "\x1b[B"); // nerd
    key(state, "\r");
    expect(writes).toEqual([["symbolPreset", "nerd"]]);
    expect(state.mode).toBe("list");
  });

  test("Esc cancels the submenu without writing", () => {
    const { state, writes } = fixture();
    key(state, "\x1b[B");
    key(state, "\x1b[B");
    key(state, "\r");
    key(state, "\x1b[B");
    key(state, "\x1b");
    expect(writes).toEqual([]);
    expect(state.mode).toBe("list");
  });
});

describe("editor mode", () => {
  test("editing a string commits the parsed text", () => {
    const { state, writes } = fixture();
    key(state, "\x1b[B"); // theme.dark
    key(state, "\r");
    expect(state.mode).toBe("editor");
    expect(plain(renderPanel(state, 100))).toContain("titanium▌");
    key(state, "\x15"); // ctrl-u clears
    key(state, "nord");
    key(state, "\r");
    expect(writes).toEqual([["theme.dark", "nord"]]);
    expect(state.mode).toBe("list");
  });

  test("submitting an empty value unsets the setting instead of writing", () => {
    const { state, writes, unsets, values } = fixture();
    key(state, "\x1b[B"); // theme.dark
    key(state, "\r");
    expect(state.mode).toBe("editor");
    key(state, "\x15"); // ctrl-u clears
    key(state, "\r");
    expect(unsets).toEqual(["theme.dark"]);
    expect(writes).toEqual([]);
    expect(values.get("theme.dark")).toBeUndefined();
    expect(state.mode).toBe("list");
  });

  test("a failing unset keeps the editor open with an error", () => {
    const { state, writes, unsetThrows } = fixture();
    unsetThrows.add("theme.dark");
    key(state, "\x1b[B"); // theme.dark
    key(state, "\r");
    key(state, "\x15"); // ctrl-u clears
    key(state, "\r");
    expect(state.mode).toBe("editor");
    expect(state.editor?.error).toContain("unset failed");
    expect(writes).toEqual([]);
  });
});

describe("search mode", () => {
  test("/ enters search, typing filters across tabs, Esc returns", () => {
    const { state } = fixture();
    key(state, "/");
    expect(state.mode).toBe("search");
    key(state, "사고");
    const out = plain(renderPanel(state, 100));
    expect(out).toContain("사고 수준");
    expect(out).toContain("모델");
    key(state, "\x1b");
    expect(state.mode).toBe("list");
    expect(state.closed).toBe(false);
  });
});

describe("reset mode", () => {
  test("list mode 'r' and 'R' enter reset unarmed; search keeps 'r' as query", () => {
    const { state } = fixture();
    key(state, "r");
    expect(state.mode).toBe("reset");
    expect(state.resetArmed).toBeFalsy();
    expect(state.selection).toBe(0);

    const upper = fixture();
    key(upper.state, "R");
    expect(upper.state.mode).toBe("reset");
    expect(upper.state.resetArmed).toBeFalsy();

    const searching = fixture();
    key(searching.state, "/");
    key(searching.state, "r");
    expect(searching.state.mode).toBe("search");
    expect(searching.state.query).toBe("r");
  });

  test("first Enter only arms; second Enter unsets every registered id and counts failures", () => {
    const { state, unsets, unsetThrows } = fixture();
    unsetThrows.add("theme.dark");
    const commits: Array<[string, unknown]> = [];
    state.model.onCommit = (id, value) => commits.push([id, value]);
    key(state, "r");
    key(state, "\r");
    expect(state.mode).toBe("reset");
    expect(state.resetArmed).toBe(true);
    expect(unsets).toEqual([]);

    key(state, "\r");
    expect(state.mode).toBe("resetdone");
    expect(state.resetResult).toEqual({
      settingsOk: 6,
      settingsFailed: 1,
      filesOk: 0,
      filesFailed: 0,
      filesSkipped: true,
    });
    const ids = state.model.allSettingIds;
    expect(ids).toContain("setupVersion");
    expect(unsets).toHaveLength(ids.length);
    expect([...unsets].sort()).toEqual([...ids].sort());
    expect(commits).toEqual([["defaultThinkingLevel", undefined]]);
  });

  test("Esc while armed returns to list without unsetting", () => {
    const { state, unsets } = fixture();
    key(state, "r");
    key(state, "\r");
    expect(state.resetArmed).toBe(true);
    key(state, "\x1b");
    expect(state.mode).toBe("list");
    expect(state.resetArmed).toBe(false);
    expect(state.closed).toBe(false);
    expect(unsets).toEqual([]);
  });

  test("choosing 취소 returns to list without unsetting", () => {
    const { state, unsets } = fixture();
    key(state, "r");
    key(state, "\x1b[B"); // 취소
    expect(state.selection).toBe(1);
    key(state, "\r");
    expect(state.mode).toBe("list");
    expect(unsets).toEqual([]);
  });

  test("resetdone Enter requests shutdown and stays; Esc does nothing", () => {
    const entered = fixture();
    key(entered.state, "r");
    key(entered.state, "\r");
    key(entered.state, "\r");
    expect(entered.state.mode).toBe("resetdone");
    key(entered.state, "\r");
    expect(entered.state.mode).toBe("resetdone");
    expect(entered.state.requestShutdown).toBe(true);
    expect(entered.state.closed).toBe(false);

    const escaped = fixture();
    key(escaped.state, "r");
    key(escaped.state, "\r");
    key(escaped.state, "\r");
    expect(escaped.state.mode).toBe("resetdone");
    key(escaped.state, "\x1b");
    expect(escaped.state.mode).toBe("resetdone");
    expect(escaped.state.requestShutdown).toBeFalsy();
    expect(escaped.state.closed).toBe(false);
  });

  test("renders reset and resetdone titles; list hint advertises R", () => {
    const { state } = fixture();
    expect(plain(renderPanel(state, 100))).toContain("R 공장 초기화");
    key(state, "r");
    const resetOut = plain(renderPanel(state, 100));
    expect(resetOut).toContain("공장 초기화");
    expect(resetOut).toContain("공장 초기화 실행");
    key(state, "\r"); // arm
    expect(plain(renderPanel(state, 100))).toContain("정말로 초기화하려면 Enter를 다시 누르세요.");
    key(state, "\r"); // execute
    const doneOut = plain(renderPanel(state, 100));
    expect(doneOut).toContain("초기화 완료");
    expect(doneOut).toContain("7개 설정을 기본값으로 리셋했습니다.");
    expect(doneOut).toContain("데이터 파일은 지우지 못했습니다.");
    expect(doneOut).toContain("Enter를 눌러 omp 종료");
  });

  test("armed warning survives narrow widths and small page sizes", () => {
    const { state } = fixture();
    key(state, "r");
    key(state, "\r"); // arm
    for (const width of [100, 40]) {
      const lines = renderPanel(state, width);
      for (const line of lines) {
        expect(displayWidth(strip(line))).toBeLessThanOrEqual(width);
      }
      expect(plain(lines)).toContain("정말로 초기화하려면 Enter를 다시");
    }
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
});

describe("parseKey", () => {
  test("maps CSI and control keys, passes printable text through", () => {
    expect(parseKey("\x1b[A").type).toBe("up");
    expect(parseKey("\x1b[6~").type).toBe("pagedown");
    expect(parseKey("\x1b[Z").type).toBe("shift-tab");
    expect(parseKey("\x7f").type).toBe("backspace");
    expect(parseKey("\x03").type).toBe("escape");
    expect(parseKey("abc")).toEqual({ type: "text", text: "abc" });
    expect(parseKey("\x1b[200~hello\x1b[201~")).toEqual({ type: "text", text: "hello" });
    expect(parseKey("\x1b[1;5A").type).toBe("unknown");
  });
});

describe("translateOptions (data layer)", () => {
  const host = [
    { value: "default", label: "Default", description: "Uses the model's policy" },
    { value: "always", label: "Always", description: "Force it" },
    { value: "keep", label: "Keep" },
  ];

  test("object form replaces label and description", () => {
    const out = translateOptions(host, {
      default: { label: "기본", description: "선택된 모델 정책 사용" },
    }) as any[];
    expect(out[0]).toEqual({ value: "default", label: "기본(default)", description: "선택된 모델 정책 사용" });
  });

  test("string form replaces only the label", () => {
    const out = translateOptions(host, { always: "항상" }) as any[];
    expect(out[1]).toEqual({ value: "always", label: "항상(always)", description: "Force it" });
  });

  test("description-only keeps the host label", () => {
    const out = translateOptions(host, { keep: { description: "유지" } }) as any[];
    expect(out[2].value).toBe("keep");
    expect(out[2].label).toBe("Keep");
    expect(out[2].description).toBe("유지");
  });

  test("labels that already read as the value stay unannotated", () => {
    const out = translateOptions(
      [{ value: "mnemopi", label: "Mnemopi" }],
      { mnemopi: "Mnemopi" },
    ) as any[];
    expect(out[0].label).toBe("Mnemopi");
  });

  test("labels ending in a paren get a separating space", () => {
    const out = translateOptions(
      [{ value: "short", label: "짧게 (5분)" }],
      { short: "짧게 (5분)" },
    ) as any[];
    expect(out[0].label).toBe("짧게 (5분) (short)");
    expect(annotateValueLabel("short", "짧게 (5분)")).toBe("짧게 (5분) (short)");
  });
});

describe("buildPanelEntries", () => {
  test("applies Korean overrides, env note, options and condition name", () => {
    const settings = [
      {
        id: "theme.dark",
        type: "string",
        default: "titanium",
        isCredential: false,
        envName: "OMP_THEME",
        envFallback: false,
        envValue: () => "x",
        ui: { tab: "appearance", group: "Theme", label: "Dark Theme", description: "Dark bg theme", options: "runtime" },
      },
      {
        id: "symbolPreset",
        type: "enum",
        default: "unicode",
        isCredential: false,
        ui: {
          tab: "appearance",
          group: "Theme",
          label: "Symbol Preset",
          description: "Glyph set",
          condition: "neverCondition",
          options: [
            { value: "unicode", label: "Unicode", description: "Standard symbols (default)" },
            { value: "ascii", label: "ASCII", description: "Maximum compatibility" },
          ],
        },
      },
      { id: "no.ui", type: "boolean", ui: undefined },
    ];
    const ko: SettingsKoData = {
      settings: {
        "theme.dark": { label: "다크 테마", description: "어두운 배경 테마" },
        symbolPreset: {
          label: "심볼 프리셋",
          options: { unicode: { label: "유니코드", description: "표준 심볼 (기본)" } },
        },
      },
    };
    const entries = buildPanelEntries(settings, ko);
    expect(entries).toHaveLength(2);
    expect(entries[0]!.label).toBe("다크 테마");
    expect(entries[0]!.description).toContain("어두운 배경 테마");
    expect(entries[0]!.description).toContain("$OMP_THEME");
    expect(entries[0]!.hasRuntimeOptions).toBe(true);
    expect(entries[1]!.label).toBe("심볼 프리셋");
    expect(entries[1]!.options?.[0]).toEqual({ value: "unicode", label: "유니코드(unicode)", description: "표준 심볼 (기본)" });
    expect(entries[1]!.conditionName).toBe("neverCondition");
  });

  test("synthesizes options for enumValues-only enums and opens a submenu", () => {
    const settings = [
      {
        id: "input.confirmClear",
        type: "enum",
        enumValues: ["off", "double", "confirm"],
        default: "off",
        ui: { tab: "interaction", label: "Clear Confirmation", description: "How to confirm clearing the input" },
      },
    ];
    const ko: SettingsKoData = {
      settings: {
        "input.confirmClear": {
          options: { double: "두 번 확인", confirm: { label: "확인 대화상자", description: "지우기 전 확인" } },
        },
      },
    };
    const entries = buildPanelEntries(settings, ko);
    expect(entries).toHaveLength(1);
    expect(entries[0]!.options).toHaveLength(3);
    expect(entries[0]!.options?.[0]).toEqual({ value: "off", label: "off" });
    expect(entries[0]!.options?.[1]?.label).toContain("두 번 확인");
    expect(entries[0]!.options?.[1]?.label).toContain("(double)");
    expect(entries[0]!.options?.[2]).toEqual({
      value: "confirm",
      label: "확인 대화상자(confirm)",
      description: "지우기 전 확인",
    });
    expect(entries[0]!.hasRuntimeOptions).toBe(false);

    const { store } = stubStore({ "input.confirmClear": "off" });
    const model = createPanelModel(entries, { data: ko, store, tabs: ["interaction"] });
    const state = createPanelState(model);
    handlePanelKey(state, parseKey("\r"));
    expect(state.mode).toBe("submenu");
    expect(state.submenu?.entryId).toBe("input.confirmClear");
  });

  test("does not synthesize options for runtime enums", () => {
    const settings = [
      {
        id: "theme.dark",
        type: "enum",
        enumValues: ["a", "b"],
        ui: { tab: "appearance", label: "Dark Theme", description: "Theme", options: "runtime" },
      },
    ];
    const entries = buildPanelEntries(settings, {});
    expect(entries[0]!.options).toBeUndefined();
    expect(entries[0]!.hasRuntimeOptions).toBe(true);
  });
});
