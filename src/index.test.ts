import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ompI18nKo, { readSettingsDataDir } from "./index";

type Handler = (event: unknown, ctx: unknown) => unknown;

const ITEM = {
  label: "#12",
  description: "GitHub pull request",
  nativeDetail: "GitHub pull request",
  state: "commit",
};

function pickerItem() {
  return { id: "row", label: "#12", detail: "current branch", facts: { right: "commit" } };
}

function mentionItem() {
  return { ...ITEM, pickerItem: pickerItem() };
}

function suggestions() {
  return { items: [mentionItem()], prefix: "@" };
}

function snapshot() {
  return {
    ...suggestions(),
    mention: {
      pickerItems: [pickerItem()],
      scopes: [],
      order: ["row"],
      loading: false,
      query: "",
      prefix: "@",
      trigger: "@",
      typed: "",
      columns: [],
    },
    query: { trigger: "@", prefix: "@", query: "", raw: "@" },
    hasAsyncPending: false,
  };
}

function baseProvider(syncSuggestions = false) {
  return {
    getSuggestions: syncSuggestions
      ? (...args: unknown[]) => {
          const frame = suggestions();
          const onPartial = args[4];
          if (typeof onPartial === "function") onPartial(frame);
          return frame;
        }
      : async (...args: unknown[]) => {
          const frame = suggestions();
          const onPartial = args[4];
          if (typeof onPartial === "function") onPartial(frame);
          return frame;
        },
    trySyncSlashCompletion: () => suggestions(),
    trySyncMentionCompletion: () => snapshot(),
    getMentionSuggestions: async (...args: unknown[]) => {
      const frame = snapshot();
      const onPartial = args[4];
      if (typeof onPartial === "function") onPartial(frame);
      return frame;
    },
    trySyncModelMentionCompletion: () => ({ kind: "matched", suggestions: suggestions() }),
    getForceFileSuggestions: async () => suggestions(),
    applyCompletion: () => ({ lines: [], cursorLine: 0, cursorCol: 0 }),
  };
}

function expectTranslated(row: any): void {
  expect(row.description).toBe("GitHub 풀 리퀘스트");
  expect(row.nativeDetail).toBe("GitHub 풀 리퀘스트");
  expect(row.state).toBe("커밋");
}

function expectPicker(row: any): void {
  expect(row.detail).toBe("현재 브랜치");
  expect(row.facts.right).toBe("커밋");
}

async function makeHarness(syncSuggestions = false): Promise<{
  provider: any;
  commandHandler: (args: string, ctx: any) => unknown;
  commandDescription?: string;
  notifications: string[];
  ctx: any;
}> {
  const handlers: Record<string, Handler[]> = {};
  let factory: ((current: any) => any) | undefined;
  let commandHandler: ((args: string, ctx: any) => unknown) | undefined;
  let commandDescription: string | undefined;
  const notifications: string[] = [];
  const ui = {
    addAutocompleteProvider(next: (current: any) => any) {
      factory = next;
    },
    setWorkingMessage() {},
    notify(message: string) {
      notifications.push(message);
    },
  };
  const ctx = { ui, mode: "tui" };
  const pi = {
    on(event: string, handler: Handler) {
      (handlers[event] ??= []).push(handler);
    },
    registerCommand(
      _name: string,
      options: { description?: string; handler: (args: string, ctx: any) => unknown },
    ) {
      commandHandler = options.handler;
      commandDescription = options.description;
    },
  };

  ompI18nKo(pi as any);
  const start = handlers.session_start?.[0];
  expect(start).toBeDefined();
  await start!({}, ctx);
  expect(factory).toBeDefined();
  expect(commandHandler).toBeDefined();
  return {
    provider: factory!(baseProvider(syncSuggestions)),
    commandHandler: commandHandler!,
    commandDescription,
    notifications,
    ctx,
  };
}

async function makeProvider(syncSuggestions = false): Promise<any> {
  return (await makeHarness(syncSuggestions)).provider;
}

describe("autocomplete provider translation", () => {
  test("translates every item-bearing completion path", async () => {
    const provider = await makeProvider();

    const suggestion = await provider.getSuggestions();
    expectTranslated(suggestion.items[0]);
    expectPicker(suggestion.items[0].pickerItem);

    const slash = provider.trySyncSlashCompletion();
    expectTranslated(slash.items[0]);
    expectPicker(slash.items[0].pickerItem);

    const syncMention = provider.trySyncMentionCompletion();
    expectTranslated(syncMention.items[0]);
    expectPicker(syncMention.mention.pickerItems[0]);

    const asyncMention = await provider.getMentionSuggestions();
    expectTranslated(asyncMention.items[0]);
    expectPicker(asyncMention.mention.pickerItems[0]);

    const model = provider.trySyncModelMentionCompletion();
    expectTranslated(model.suggestions.items[0]);

    const files = await provider.getForceFileSuggestions();
    expectTranslated(files.items[0]);
    expectPicker(files.items[0].pickerItem);
  });

  test("translates streaming frames for suggestions and unified mentions", async () => {
    const provider = await makeProvider();
    const suggestionFrames: any[] = [];
    const suggestion = await provider.getSuggestions([], 0, 0, undefined, (frame: any) => suggestionFrames.push(frame));
    expectTranslated(suggestion.items[0]);
    expect(suggestionFrames).toHaveLength(1);
    expectTranslated(suggestionFrames[0].items[0]);
    expectPicker(suggestionFrames[0].items[0].pickerItem);

    const mentionFrames: any[] = [];
    const mention = await provider.getMentionSuggestions([], 0, 0, undefined, (frame: any) => mentionFrames.push(frame));
    expectTranslated(mention.items[0]);
    expectPicker(mention.mention.pickerItems[0]);
    expect(mentionFrames).toHaveLength(1);
    expectTranslated(mentionFrames[0].items[0]);
    expectPicker(mentionFrames[0].mention.pickerItems[0]);
  });

  test("preserves a synchronous getSuggestions result", async () => {
    const provider = await makeProvider(true);
    const out = provider.getSuggestions();
    expect(out).not.toBeInstanceOf(Promise);
    expectTranslated(out.items[0]);
    expectPicker(out.items[0].pickerItem);
  });

  test("passes item-bearing paths through when disabled", async () => {
    const { provider, commandHandler, ctx } = await makeHarness();
    await commandHandler("off", ctx);
    try {
      expect(provider.trySyncSlashCompletion().items[0].description).toBe("GitHub pull request");
      expect(provider.trySyncMentionCompletion().mention.pickerItems[0].detail).toBe("current branch");
    } finally {
      await commandHandler("on", ctx);
    }
    expect(provider.trySyncSlashCompletion().items[0].description).toBe("GitHub 풀 리퀘스트");
    expect(provider.trySyncMentionCompletion().mention.pickerItems[0].detail).toBe("현재 브랜치");
  });

  test("does not register the removed factoryreset subcommand", async () => {
    const { commandHandler, commandDescription, notifications, ctx } = await makeHarness();
    expect(commandDescription).not.toContain("factoryreset");
    await commandHandler("factoryreset", ctx);
    expect(notifications.at(-1)).toContain("사용법: /ko");
    expect(notifications.at(-1)).not.toContain("factoryreset");
  });
});

describe("settings data loading", () => {
  test("strict mode rejects a partially broken directory", async () => {
    const root = mkdtempSync(join(tmpdir(), "omp-settings-data-"));
    try {
      const dir = join(root, "ko-data");
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        join(dir, "a.json"),
        JSON.stringify({ "a.setting": { label: "에이", description: "설명" } }),
      );
      writeFileSync(join(dir, "b.json"), "{");

      const lenient = await readSettingsDataDir(dir, false);
      expect(lenient?.settings?.["a.setting"]?.label).toBe("에이");
      expect(await readSettingsDataDir(dir, true)).toBeNull();

      writeFileSync(
        join(dir, "b.json"),
        JSON.stringify({ "b.setting": { label: "비", description: "설명" } }),
      );
      const strict = await readSettingsDataDir(dir, true);
      expect(strict?.settings?.["a.setting"]?.label).toBe("에이");
      expect(strict?.settings?.["b.setting"]?.label).toBe("비");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
