import { describe, expect, it } from "vitest";
import { canChooseWorkerCheck, changesOf, choicesOf, isCliLaunchOn, newSessionBlock, presetSummary, previewOf, refusedPaths, roleModel, waitSecondsOf, type Catalog, type SeloSettings, type SettingValues } from "./settingsForm.ts";

const catalog: Catalog = {
  defaultPreset: "standard",
  presets: [
    { id: "standard", models: { planner: "opus", implementer: "opus", reviewer: "opus", runner: "haiku", explorer: "haiku" } },
    { id: "lean", models: { planner: "opus", implementer: "sonnet", reviewer: "opus", runner: "haiku", explorer: "haiku" } },
  ],
  roles: ["planner", "implementer", "reviewer", "runner", "explorer"],
  models: ["opus", "sonnet", "haiku", "fable"],
};

const empty: SettingValues = {
  SELO_MODELS: null,
  SELO_MODEL_PLANNER: null,
  SELO_MODEL_IMPLEMENTER: null,
  SELO_MODEL_REVIEWER: null,
  SELO_MODEL_RUNNER: null,
  SELO_MODEL_EXPLORER: null,
  SELO_ROUTING: null,
  SELO_COMMIT: null,
  SELO_PILOT: null,
  SELO_LAND: null,
};

// `settings` BR-05: Selo Ops' own settings, at their defaults (`settings` BR-06: 570 s).
const off = { cliLaunch: false, workerCheck: false, phone: true, waitSeconds: 570, whisperProgram: null, whisperModel: null };

describe("roleModel", () => {
  it("follows the preset when the role is not set", () => {
    const choices = choicesOf({ ...empty, SELO_MODELS: "lean" }, catalog, off);
    expect(roleModel(choices, "implementer", catalog)).toEqual({ model: "sonnet", isCustom: false });
  });

  it("reads an unknown preset as the default one", () => {
    const choices = choicesOf({ ...empty, SELO_MODELS: "turbo" }, catalog, off);
    expect(choices.preset).toBe("standard");
    expect(roleModel(choices, "implementer", catalog).model).toBe("opus");
  });

  it("marks a role pinned to its preset's model as custom", () => {
    const choices = choicesOf({ ...empty, SELO_MODEL_PLANNER: "opus" }, catalog, off);
    expect(roleModel(choices, "planner", catalog)).toEqual({ model: "opus", isCustom: true });
  });

  it("keeps a model the menu does not offer as the role's choice", () => {
    const choices = choicesOf({ ...empty, SELO_MODEL_RUNNER: " gpt " }, catalog, off);
    expect(roleModel(choices, "runner", catalog)).toEqual({ model: "gpt", isCustom: true });
  });

  it("reads an empty value as not set", () => {
    const choices = choicesOf({ ...empty, SELO_MODEL_RUNNER: " " }, catalog, off);
    expect(roleModel(choices, "runner", catalog)).toEqual({ model: "haiku", isCustom: false });
  });
});

describe("changesOf", () => {
  it("has no change while nothing moved", () => {
    const initial = choicesOf({ ...empty, SELO_MODELS: "turbo", SELO_ROUTING: "ON" }, catalog, off);
    expect(changesOf(initial, { ...initial }, catalog)).toEqual({});
  });

  it("writes what moved and removes what came back to its default", () => {
    const initial = choicesOf({ ...empty, SELO_COMMIT: "auto", SELO_MODEL_RUNNER: "sonnet" }, catalog, off);
    const current = { ...initial, preset: "lean", isRouting: true, isAutoCommit: false, roles: { ...initial.roles, reviewer: "fable", runner: "" } };
    expect(changesOf(initial, current, catalog)).toEqual({
      SELO_MODELS: "lean",
      SELO_MODEL_REVIEWER: "fable",
      SELO_MODEL_RUNNER: null,
      SELO_ROUTING: "on",
      SELO_COMMIT: null,
    });
  });

  it("writes SELO_PILOT and SELO_LAND as auto, and removes them when set back to ask", () => {
    const initial = choicesOf({ ...empty, SELO_LAND: "auto" }, catalog, off);
    expect(initial).toMatchObject({ isAutoPilot: false, isAutoLand: true });
    expect(changesOf(initial, { ...initial, isAutoPilot: true, isAutoLand: false }, catalog)).toEqual({ SELO_PILOT: "auto", SELO_LAND: null });
  });

  it("removes the preset's key when it is set back to the default", () => {
    const initial = choicesOf({ ...empty, SELO_MODELS: "lean" }, catalog, off);
    expect(changesOf(initial, { ...initial, preset: "standard" }, catalog)).toEqual({ SELO_MODELS: null });
  });

  it("saves « Lancer les sessions en CLI » apart from the SELO_ keys (app FR-13)", () => {
    const initial = choicesOf(empty, catalog, off);
    expect(initial.isCliLaunch).toBe(false);
    expect(changesOf(initial, { ...initial, isCliLaunch: true }, catalog)).toEqual({ seloOps: { cliLaunch: true } });
    const on = choicesOf(empty, catalog, { ...off, cliLaunch: true });
    expect(changesOf(on, { ...on, isCliLaunch: false }, catalog)).toEqual({ seloOps: { cliLaunch: false } });
  });

  it("saves « Worker de vérification » with Selo Ops' own settings (app FR-13)", () => {
    const initial = choicesOf(empty, catalog, { ...off, cliLaunch: true });
    expect(initial.isWorkerCheck).toBe(false);
    expect(changesOf(initial, { ...initial, isWorkerCheck: true }, catalog)).toEqual({ seloOps: { workerCheck: true } });
    const on = choicesOf(empty, catalog, { ...off, cliLaunch: true, workerCheck: true });
    expect(on.isWorkerCheck).toBe(true);
    expect(changesOf(on, { ...on, isWorkerCheck: false }, catalog)).toEqual({ seloOps: { workerCheck: false } });
  });

  it("lets « Worker de vérification » be chosen only while « Lancer les sessions en CLI » is on (app FR-13)", () => {
    const initial = choicesOf(empty, catalog, off);
    expect(canChooseWorkerCheck(initial)).toBe(false);
    expect(canChooseWorkerCheck({ ...initial, isCliLaunch: true })).toBe(true);
  });

  it("saves the phone mode and its delay with Selo Ops' own settings, in one part (app FR-18)", () => {
    const initial = choicesOf(empty, catalog, off);
    expect(changesOf(initial, { ...initial, isPhone: false }, catalog)).toEqual({ seloOps: { phone: false } });
    expect(changesOf(initial, { ...initial, waitChoice: "180" }, catalog)).toEqual({ seloOps: { waitSeconds: 180 } });
    expect(changesOf(initial, { ...initial, isCliLaunch: true, isPhone: false, waitChoice: "other", waitOther: "45" }, catalog)).toEqual({
      seloOps: { cliLaunch: true, phone: false, waitSeconds: 45 },
    });
  });

  it("saves a Whisper path typed, trimmed, and counts the same path as no change (app FR-21)", () => {
    const initial = choicesOf(empty, catalog, { ...off, whisperModel: "D:/models/ggml.bin" });
    expect(initial).toMatchObject({ whisperProgram: "", whisperModel: "D:/models/ggml.bin" });
    expect(changesOf(initial, { ...initial, whisperProgram: "  D:/whisper/whisper-cli.exe  " }, catalog)).toEqual({ seloOps: { whisperProgram: "D:/whisper/whisper-cli.exe" } });
    expect(changesOf(initial, { ...initial, whisperModel: " D:/models/ggml.bin " }, catalog)).toEqual({});
    expect(changesOf(initial, { ...initial, whisperProgram: "   " }, catalog)).toEqual({});
  });

  it("removes a saved Whisper path once its field is emptied (app FR-21)", () => {
    const initial = choicesOf(empty, catalog, { ...off, whisperProgram: "D:/whisper/whisper-cli.exe" });
    expect(changesOf(initial, { ...initial, whisperProgram: " " }, catalog)).toEqual({ seloOps: { whisperProgram: null } });
  });

  it("names the Whisper paths the API refused, from its field errors (app FR-21)", () => {
    const sent = { SELO_COMMIT: "auto" as const, seloOps: { whisperProgram: "whisper-cli.exe", whisperModel: "D:/models/absent.bin" } };
    expect(refusedPaths({ errors: { "body.seloOps.whisperModel": ["File not found: D:/models/absent.bin"] } }, sent)).toEqual({ whisperModel: "D:/models/absent.bin" });
    expect(refusedPaths({ errors: { "body.seloOps.whisperProgram": ["File not found"], "body.SELO_COMMIT": ["bad"] } }, sent)).toEqual({ whisperProgram: "whisper-cli.exe" });
    expect(refusedPaths({ detail: "The settings file could not be written" }, sent)).toEqual({});
    expect(refusedPaths(undefined, undefined)).toEqual({});
  });

  it("counts « Autre » holding the same delay as no change", () => {
    const initial = choicesOf(empty, catalog, { ...off, waitSeconds: 180 });
    expect(changesOf(initial, { ...initial, waitChoice: "other", waitOther: "180" }, catalog)).toEqual({});
  });

  it("leaves out a delay outside 30 to 570 seconds", () => {
    const initial = choicesOf(empty, catalog, off);
    expect(changesOf(initial, { ...initial, waitChoice: "other", waitOther: "20" }, catalog)).toEqual({});
  });

  it("counts a setting moved and moved back as no change", () => {
    const initial = choicesOf({ ...empty, SELO_MODELS: "turbo" }, catalog, off);
    const moved = { ...initial, preset: "lean" };
    expect(changesOf(initial, { ...moved, preset: "standard" }, catalog)).toEqual({});
  });
});

describe("delay before Claude Code (app FR-18, `settings` BR-06)", () => {
  it("opens on its preset when the delay is one", () => {
    const choices = choicesOf(empty, catalog, { ...off, waitSeconds: 300 });
    expect(choices.waitChoice).toBe("300");
    expect(waitSecondsOf(choices)).toBe(300);
  });

  it("opens on « Autre », its seconds in the field, when the delay is no preset", () => {
    const choices = choicesOf(empty, catalog, { ...off, waitSeconds: 120 });
    expect(choices).toMatchObject({ waitChoice: "other", waitOther: "120" });
    expect(waitSecondsOf(choices)).toBe(120);
  });

  it("reads the bounds 30 and 570 as valid", () => {
    const choices = choicesOf(empty, catalog, off);
    expect(waitSecondsOf({ ...choices, waitChoice: "other", waitOther: "30" })).toBe(30);
    expect(waitSecondsOf({ ...choices, waitChoice: "other", waitOther: " 570 " })).toBe(570);
  });

  it.each(["29", "571", "30.5", "", "abc", "1e2", "-60"])("refuses « %s » in « Autre »", (text) => {
    const choices = choicesOf(empty, catalog, off);
    expect(waitSecondsOf({ ...choices, waitChoice: "other", waitOther: text })).toBeNull();
  });
});

describe("presetSummary", () => {
  it("groups a preset's roles by model, in the roles' order", () => {
    expect(presetSummary("lean", catalog)).toEqual([
      { model: "opus", roles: ["planner", "reviewer"] },
      { model: "sonnet", roles: ["implementer"] },
      { model: "haiku", roles: ["runner", "explorer"] },
    ]);
  });
});

describe("previewOf", () => {
  it("lists the keys env will hold, each marked new, changed or kept", () => {
    const values = { ...empty, SELO_MODELS: "lean", SELO_COMMIT: "auto", SELO_MODEL_EXPLORER: "gpt" };
    const preview = previewOf(values, { SELO_MODELS: null, SELO_MODEL_REVIEWER: "fable", SELO_COMMIT: "auto", SELO_ROUTING: "on", SELO_PILOT: "auto", SELO_LAND: "auto" });
    expect(preview).toEqual([
      { key: "SELO_MODEL_REVIEWER", value: "fable", mark: "add" },
      { key: "SELO_MODEL_EXPLORER", value: "gpt", mark: "same" },
      { key: "SELO_ROUTING", value: "on", mark: "add" },
      { key: "SELO_COMMIT", value: "auto", mark: "same" },
      { key: "SELO_PILOT", value: "auto", mark: "add" },
      { key: "SELO_LAND", value: "auto", mark: "add" },
    ]);
  });

  it("marks a value replaced as changed", () => {
    expect(previewOf({ ...empty, SELO_MODEL_RUNNER: "sonnet" }, { SELO_MODEL_RUNNER: "opus" })).toEqual([{ key: "SELO_MODEL_RUNNER", value: "opus", mark: "change" }]);
  });
});

describe("isCliLaunchOn (sessions-live FR-60)", () => {
  const settings = (cliLaunch: boolean) => ({ seloOps: { ...off, cliLaunch } }) as SeloSettings;

  it("is on only once the settings say so", () => {
    expect(isCliLaunchOn(settings(true))).toBe(true);
    expect(isCliLaunchOn(settings(false))).toBe(false);
  });

  it("is off while the settings are not read", () => {
    expect(isCliLaunchOn(undefined)).toBe(false);
  });
});

describe("newSessionBlock (sessions-live FR-60)", () => {
  const settings = (cliLaunch: boolean) => ({ seloOps: { ...off, cliLaunch } }) as SeloSettings;

  it("blocks nothing once the settings say the CLI mode is on", () => {
    expect(newSessionBlock(settings(true), false)).toBeNull();
  });

  it("says the CLI mode is off when the settings say so, or while they are read", () => {
    expect(newSessionBlock(settings(false), false)).toBe("cliOff");
    expect(newSessionBlock(undefined, false)).toBe("cliOff");
  });

  it("says the API is unreachable when the settings could not be read", () => {
    expect(newSessionBlock(undefined, true)).toBe("apiDown");
  });

  it("keeps the settings read before a later failed read", () => {
    expect(newSessionBlock(settings(true), true)).toBeNull();
    expect(newSessionBlock(settings(false), true)).toBe("cliOff");
  });
});
