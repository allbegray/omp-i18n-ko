import { describe, expect, test } from "bun:test";
import { annotateValueLabel, applyPatches, planPatches } from "./settings-registry";

function fakeSettings() {
  return [
    {
      id: "display.mode",
      ui: {
        tab: "appearance",
        group: "Display",
        label: "Display Mode",
        description: "How rows render",
        options: [
          { value: "local", label: "Local", description: "This machine" },
          { value: "remote", label: "Remote" },
        ],
      },
    },
    { id: "untranslated", ui: { label: "Keep Me", description: "English" } },
  ];
}

const data = {
  "display.mode": {
    label: "표시 모드",
    description: "행 표시 방식",
    options: { local: { label: "로컬", description: "이 컴퓨터" }, remote: "원격" },
  },
};

describe("planPatches + applyPatches", () => {
  test("on swaps labels, descriptions and option labels; off restores English", () => {
    const settings = fakeSettings();
    const patches = planPatches(settings, data);
    const ui = settings[0].ui;

    applyPatches(patches, true);
    expect(ui.label).toBe("표시 모드");
    expect(ui.description).toBe("행 표시 방식");
    expect(ui.options[0]).toEqual({ value: "local", label: "로컬(local)", description: "이 컴퓨터" });
    expect(ui.options[1].label).toBe("원격(remote)");
    expect(ui.group).toBe("Display");
    expect(settings[1].ui.label).toBe("Keep Me");

    applyPatches(patches, false);
    expect(ui.label).toBe("Display Mode");
    expect(ui.description).toBe("How rows render");
    expect(ui.options[0].label).toBe("Local");
    expect(ui.options[1].label).toBe("Remote");
  });

  test("replanning after a revert does not stack translations", () => {
    const settings = fakeSettings();
    const first = planPatches(settings, data);
    applyPatches(first, true);
    applyPatches(first, false);
    const second = planPatches(settings, data);
    applyPatches(second, true);
    applyPatches(second, false);
    expect(settings[0].ui.label).toBe("Display Mode");
  });

  test("non-string host values and frozen definitions stay untouched", () => {
    const dynamicDescription = () => "dynamic";
    const frozen = Object.freeze({ label: "Frozen", description: dynamicDescription });
    const patches = planPatches([{ id: "display.mode", ui: frozen }], data);
    expect(patches).toHaveLength(1);
    expect(applyPatches(patches, true)).toBe(0);
    expect(frozen.label).toBe("Frozen");
    expect(frozen.description).toBe(dynamicDescription);
  });

  test("getter-only descriptions and numeric option values are swapped and restored", () => {
    const ui = {
      label: "Display Mode",
      get description() {
        return "Press ⎋ to leave";
      },
      options: [{ value: 300, label: "5 minutes" }],
    };
    const patches = planPatches([{ id: "display.mode", ui }], {
      "display.mode": { description: "⎋로 나가기", options: { "300": "5분" } },
    });
    expect(applyPatches(patches, true)).toBe(2);
    expect(ui.description).toBe("⎋로 나가기");
    expect(ui.options[0].label).toBe("5분(300)");
    applyPatches(patches, false);
    expect(ui.description).toBe("Press ⎋ to leave");
    expect(ui.options[0].label).toBe("5 minutes");
  });

  test("an enum without ui.options gets a Korean option list, removed again on off", () => {
    const ui: Record<string, unknown> = { label: "Interrupt Mode" };
    const patches = planPatches([{ id: "interruptMode", ui, enumValues: ["immediate", "wait"] }], {
      interruptMode: { options: { immediate: { label: "즉시", description: "바로 중단" } } },
    });
    applyPatches(patches, true);
    expect(ui.options).toEqual([
      { value: "immediate", label: "즉시(immediate)", description: "바로 중단" },
      { value: "wait", label: "wait" },
    ]);
    applyPatches(patches, false);
    expect("options" in ui).toBe(false);
  });
});

describe("annotateValueLabel", () => {
  test("keeps the raw value checkable", () => {
    expect(annotateValueLabel("local", "로컬")).toBe("로컬(local)");
    expect(annotateValueLabel("ascii", "ASCII")).toBe("ASCII");
    expect(annotateValueLabel("x", "값 (기본)")).toBe("값 (기본) (x)");
  });
});
