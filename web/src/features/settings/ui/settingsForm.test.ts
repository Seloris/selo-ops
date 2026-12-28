import { describe, expect, it } from "vitest";
import { DEFAULT_EDITOR } from "../../../shared/lib/codeEditor.ts";
import { t } from "../../../shared/lib/i18n/index.ts";
import { effortLabel, effortOptions, FLOW, INHERIT, isBranchName, outputStyleLabel, outputStyleOptions, shownOutputStyleOf, QUESTIONS, REVIEW_CHOICES, shownChoiceOf, shownAutoArchiveOf, shownFlowOf, shownTestQueueOf, worktreeDefaultOf, type ProjectChoice, archivedDaysOf, quotaThresholdOf, canChooseBugMonitor, changesOf, choicesOf, isCliLaunchOn, newSessionBlock, presetSummary, previewOf, refusedPaths, refusedVault, roleModel, vaultFoldersOf, type Catalog, type SeloSettings, type SettingValues } from "./settingsForm.ts";

const catalog: Catalog = {
  defaultPreset: "standard",
  presets: [
    { id: "standard", models: { planner: "opus", implementer: "opus", reviewer: "opus", runner: "haiku", explorer: "haiku" } },
    { id: "lean", models: { planner: "opus", implementer: "sonnet", reviewer: "opus", runner: "haiku", explorer: "haiku" } },
  ],
  roles: ["planner", "implementer", "reviewer", "runner", "explorer"],
  models: ["opus", "sonnet", "haiku", "fable"],
  efforts: ["low", "medium", "high", "xhigh", "max"],
};

const empty: SettingValues = {
  SELO_MODELS: null,
  SELO_MODEL_PLANNER: null,
  SELO_MODEL_IMPLEMENTER: null,
  SELO_MODEL_REVIEWER: null,
  SELO_MODEL_RUNNER: null,
  SELO_MODEL_EXPLORER: null,
  SELO_EFFORT_PLANNER: null,
  SELO_EFFORT_IMPLEMENTER: null,
  SELO_EFFORT_REVIEWER: null,
  SELO_EFFORT_RUNNER: null,
  SELO_EFFORT_EXPLORER: null,
  SELO_ROUTING: null,
  SELO_SINGLE_COMMIT: null,
  SELO_QUESTIONS: null,
  SELO_COMMITS: null,
  SELO_COMMIT_MESSAGE: null,
  SELO_WORKTREE: null,
  SELO_REVIEW: null,
  SELO_CODE_REVIEW: null,
  SELO_MERGE: null,
  SELO_REFLECTION: null,
};

// `settings` BR-05: Selo Ops' own settings, at their defaults (`settings` BR-06: 570 s).
const off = { cliLaunch: false, bugMonitor: false, phone: true, whisperProgram: null, whisperModel: null, sessionModel: "opus" as const, orchestratorModel: "default" as const, switchShortcut: null, dashboardShortcut: null, ticketModel: "haiku" as const, autoCleanup: true, sounds: { waiting: { on: true, sound: "alert" as const }, review: { on: true, sound: "alert" as const }, failed: { on: true, sound: "low" as const }, volume: 60, quiet: false }, editor: DEFAULT_EDITOR, archivedDays: 3, quotaThreshold: 90, vault: null as string | null };

describe("roleModel", () => {
  it("follows the preset when the role is not set", () => {
    const choices = choicesOf({ ...empty, SELO_MODELS: "lean" }, catalog, off, null);
    expect(roleModel(choices, "implementer", catalog)).toEqual({ model: "sonnet", isCustom: false });
  });

  it("reads an unknown preset as the default one", () => {
    const choices = choicesOf({ ...empty, SELO_MODELS: "turbo" }, catalog, off, null);
    expect(choices.preset).toBe("standard");
    expect(roleModel(choices, "implementer", catalog).model).toBe("opus");
  });

  it("marks a role pinned to its preset's model as custom", () => {
    const choices = choicesOf({ ...empty, SELO_MODEL_PLANNER: "opus" }, catalog, off, null);
    expect(roleModel(choices, "planner", catalog)).toEqual({ model: "opus", isCustom: true });
  });

  it("keeps a model the menu does not offer as the role's choice", () => {
    const choices = choicesOf({ ...empty, SELO_MODEL_RUNNER: " gpt " }, catalog, off, null);
    expect(roleModel(choices, "runner", catalog)).toEqual({ model: "gpt", isCustom: true });
  });

  it("reads an empty value as not set", () => {
    const choices = choicesOf({ ...empty, SELO_MODEL_RUNNER: " " }, catalog, off, null);
    expect(roleModel(choices, "runner", catalog)).toEqual({ model: "haiku", isCustom: false });
  });
});

describe("a role's effort (settings BR-02, BR-39)", () => {
  const efforts = (values: Partial<SettingValues>) => choicesOf({ ...empty, ...values }, catalog, off, null);

  it("reads each role's effort, absent or blank as « Selon Claude Code » whatever the preset, an unknown one as is", () => {
    const none = { planner: "", implementer: "", reviewer: "", runner: "", explorer: "" };
    expect(efforts({}).efforts).toEqual(none);
    expect(efforts({ SELO_MODELS: "lean" }).efforts).toEqual(none);
    expect(efforts({ SELO_EFFORT_PLANNER: " high ", SELO_EFFORT_REVIEWER: " ", SELO_EFFORT_RUNNER: "turbo" }).efforts).toEqual({ ...none, planner: "high", runner: "turbo" });
  });

  it("writes an effort that moved, and removes its key back on « Selon Claude Code »", () => {
    const initial = efforts({ SELO_EFFORT_RUNNER: "low" });
    expect(changesOf(initial, { ...initial, efforts: { ...initial.efforts, planner: "high", runner: "" } }, catalog)).toEqual({ SELO_EFFORT_PLANNER: "high", SELO_EFFORT_RUNNER: null });
    expect(changesOf(initial, { ...initial, efforts: { ...initial.efforts } }, catalog)).toEqual({});
  });

  it("leaves an unknown effort untouched while another setting moves", () => {
    const initial = efforts({ SELO_EFFORT_RUNNER: "turbo" });
    expect(changesOf(initial, { ...initial, efforts: { ...initial.efforts, planner: "max" } }, catalog)).toEqual({ SELO_EFFORT_PLANNER: "max" });
  });

  it("keeps the effort when the role's model goes back to the preset, and marks no role as custom (app FR-09)", () => {
    const initial = efforts({ SELO_MODEL_PLANNER: "fable", SELO_EFFORT_PLANNER: "high" });
    const reset = { ...initial, roles: { ...initial.roles, planner: "" } };
    expect(changesOf(initial, reset, catalog)).toEqual({ SELO_MODEL_PLANNER: null });
    expect(roleModel(reset, "planner", catalog)).toEqual({ model: "opus", isCustom: false });
  });

  it("offers the five levels in French, and the file's own when it is another, under its name", () => {
    expect(effortOptions("", catalog)).toEqual(["low", "medium", "high", "xhigh", "max"]);
    expect(effortOptions("high", catalog)).toEqual(["low", "medium", "high", "xhigh", "max"]);
    expect(effortOptions("turbo", catalog)).toEqual(["low", "medium", "high", "xhigh", "max", "turbo"]);
    expect(["low", "medium", "high", "xhigh", "max", "turbo"].map((e) => effortLabel(e, catalog))).toEqual(["Faible", "Moyen", "Élevé", "Très élevé", "Maximal", "turbo"]);
  });
});

describe("changesOf", () => {
  it("has no change while nothing moved", () => {
    const initial = choicesOf({ ...empty, SELO_MODELS: "turbo", SELO_ROUTING: "ON" }, catalog, off, null);
    expect(changesOf(initial, { ...initial }, catalog)).toEqual({});
  });

  it("writes what moved and removes what came back to its default", () => {
    const initial = choicesOf({ ...empty, SELO_COMMITS: "auto", SELO_MODEL_RUNNER: "sonnet" }, catalog, off, null);
    const current = { ...initial, preset: "lean", isRouting: true, flow: { ...initial.flow, SELO_COMMITS: "ask" }, roles: { ...initial.roles, reviewer: "fable", runner: "" } };
    expect(changesOf(initial, current, catalog)).toEqual({
      SELO_MODELS: "lean",
      SELO_MODEL_REVIEWER: "fable",
      SELO_MODEL_RUNNER: null,
      SELO_ROUTING: "on",
      SELO_COMMITS: null,
    });
  });

  it("reads one commit per work as on only for `on`, and removes its key when switched off (settings BR-02, BR-03)", () => {
    expect(choicesOf({ ...empty, SELO_SINGLE_COMMIT: "on" }, catalog, off, null).isSingleCommit).toBe(true);
    expect(choicesOf({ ...empty, SELO_SINGLE_COMMIT: "ON" }, catalog, off, null).isSingleCommit).toBe(false);
    const initial = choicesOf(empty, catalog, off, null);
    expect(changesOf(initial, { ...initial, isSingleCommit: true }, catalog)).toEqual({ SELO_SINGLE_COMMIT: "on" });
    const on = choicesOf({ ...empty, SELO_SINGLE_COMMIT: "on" }, catalog, off, null);
    expect(changesOf(on, { ...on, isSingleCommit: false }, catalog)).toEqual({ SELO_SINGLE_COMMIT: null });
  });

  it("reads each flow setting, an unknown or absent value as its default (settings BR-32)", () => {
    const set = { ...empty, SELO_QUESTIONS: "business", SELO_COMMITS: "auto", SELO_COMMIT_MESSAGE: "subject", SELO_WORKTREE: "always", SELO_REVIEW: "always", SELO_CODE_REVIEW: "no", SELO_MERGE: "auto", SELO_REFLECTION: "off" };
    expect(choicesOf(set, catalog, off, null).flow).toEqual({ SELO_QUESTIONS: "business", SELO_COMMITS: "auto", SELO_COMMIT_MESSAGE: "subject", SELO_WORKTREE: "always", SELO_REVIEW: "always", SELO_CODE_REVIEW: "no", SELO_MERGE: "auto", SELO_REFLECTION: "off" });
    const defaults = { SELO_QUESTIONS: "all", SELO_COMMITS: "ask", SELO_COMMIT_MESSAGE: "detailed", SELO_WORKTREE: "never", SELO_REVIEW: "useful", SELO_CODE_REVIEW: "useful", SELO_MERGE: "ask", SELO_REFLECTION: "notes" };
    expect(choicesOf(empty, catalog, off, null).flow).toEqual(defaults);
    const unknown = { ...empty, SELO_QUESTIONS: "some", SELO_COMMITS: "yes", SELO_COMMIT_MESSAGE: "Short", SELO_WORKTREE: "ALWAYS", SELO_REVIEW: "", SELO_CODE_REVIEW: "maybe", SELO_MERGE: "x", SELO_REFLECTION: "y" };
    expect(choicesOf(unknown, catalog, off, null).flow).toEqual(defaults);
  });

  it("offers the questions from the fewest to the most (settings BR-02)", () => {
    expect(QUESTIONS).toEqual(["none", "unforeseen", "business", "all"]);
  });

  it("writes a flow setting that moved, and removes it when set back to its default (settings BR-03)", () => {
    const initial = choicesOf({ ...empty, SELO_MERGE: "auto" }, catalog, off, null);
    const moved = { ...initial.flow, SELO_QUESTIONS: "none", SELO_COMMIT_MESSAGE: "short", SELO_WORKTREE: "always", SELO_CODE_REVIEW: "always", SELO_REFLECTION: "propose" };
    expect(changesOf(initial, { ...initial, flow: moved }, catalog)).toEqual({ SELO_QUESTIONS: "none", SELO_COMMIT_MESSAGE: "short", SELO_WORKTREE: "always", SELO_CODE_REVIEW: "always", SELO_REFLECTION: "propose" });
    expect(changesOf(initial, { ...initial, flow: { ...initial.flow, SELO_MERGE: "ask" } }, catalog)).toEqual({ SELO_MERGE: null });
    const business = choicesOf({ ...empty, SELO_QUESTIONS: "business" }, catalog, off, null);
    expect(changesOf(business, { ...business, flow: { ...business.flow, SELO_QUESTIONS: "all" } }, catalog)).toEqual({ SELO_QUESTIONS: null });
    // « Relecture du code »: « Si utile » is its default (settings BR-32).
    const open = choicesOf({ ...empty, SELO_CODE_REVIEW: "open" }, catalog, off, null);
    expect(changesOf(open, { ...open, flow: { ...open.flow, SELO_CODE_REVIEW: "useful" } }, catalog)).toEqual({ SELO_CODE_REVIEW: null });
  });

  it("writes « Verbosité des agents » once moved, its default as null, a style of the person's own kept (settings BR-38)", () => {
    const styled = (style: string | null) => choicesOf(empty, catalog, off, style);
    expect([null, "", "default", "Concise", "Mine"].map((s) => styled(s).outputStyle)).toEqual(["default", "default", "default", "Concise", "Mine"]);
    expect(changesOf(styled(null), { ...styled(null), outputStyle: "Concise" }, catalog)).toEqual({ outputStyle: "Concise" });
    expect(changesOf(styled("Mine"), { ...styled("Mine"), outputStyle: "default" }, catalog)).toEqual({ outputStyle: null });
    expect(changesOf(styled("Mine"), { ...styled("Mine"), isRouting: true }, catalog)).toEqual({ SELO_ROUTING: "on" });
  });

  it("offers the three styles, and the file's own when it is another, under its name (settings BR-38)", () => {
    expect(outputStyleOptions("Concise")).toEqual(["Concise", "default", "Explanatory"]);
    expect(outputStyleOptions(INHERIT)).toEqual(["Concise", "default", "Explanatory"]);
    expect(outputStyleOptions("Mine")).toEqual(["Concise", "default", "Explanatory", "Mine"]);
    expect(["default", "Mine"].map(outputStyleLabel)).toEqual(["Normale", "Mine"]);
  });

  it("removes the preset's key when it is set back to the default", () => {
    const initial = choicesOf({ ...empty, SELO_MODELS: "lean" }, catalog, off, null);
    expect(changesOf(initial, { ...initial, preset: "standard" }, catalog)).toEqual({ SELO_MODELS: null });
  });

  it("saves « Lancer les sessions en CLI » apart from the SELO_ keys (app FR-13)", () => {
    const initial = choicesOf(empty, catalog, off, null);
    expect(initial.isCliLaunch).toBe(false);
    expect(changesOf(initial, { ...initial, isCliLaunch: true }, catalog)).toEqual({ seloOps: { cliLaunch: true } });
    const on = choicesOf(empty, catalog, { ...off, cliLaunch: true }, null);
    expect(changesOf(on, { ...on, isCliLaunch: false }, catalog)).toEqual({ seloOps: { cliLaunch: false } });
  });

  it("saves « Moniteur de bugs : écoute des sessions » with Selo Ops' own settings (app FR-13)", () => {
    const initial = choicesOf(empty, catalog, { ...off, cliLaunch: true }, null);
    expect(initial.isBugMonitor).toBe(false);
    expect(changesOf(initial, { ...initial, isBugMonitor: true }, catalog)).toEqual({ seloOps: { bugMonitor: true } });
    const on = choicesOf(empty, catalog, { ...off, cliLaunch: true, bugMonitor: true }, null);
    expect(on.isBugMonitor).toBe(true);
    expect(changesOf(on, { ...on, isBugMonitor: false }, catalog)).toEqual({ seloOps: { bugMonitor: false } });
  });

  it("saves « Nettoyer les worktrees mergés automatiquement » with Selo Ops' own settings, on as read (app FR-13, `settings` BR-20)", () => {
    const initial = choicesOf(empty, catalog, off, null);
    expect(initial.isAutoCleanup).toBe(true);
    expect(changesOf(initial, { ...initial, isAutoCleanup: false }, catalog)).toEqual({ seloOps: { autoCleanup: false } });
    const offNow = choicesOf(empty, catalog, { ...off, autoCleanup: false }, null);
    expect(changesOf(offNow, { ...offNow, isAutoCleanup: true }, catalog)).toEqual({ seloOps: { autoCleanup: true } });
  });

  it("saves « Archivées récentes » once it reads as whole days from 0 to 365, nothing otherwise (app FR-34, `settings` BR-18)", () => {
    const initial = choicesOf(empty, catalog, off, null);
    expect(initial.archivedDays).toBe("3");
    expect(changesOf(initial, { ...initial, archivedDays: " 10 " }, catalog)).toEqual({ seloOps: { archivedDays: 10 } });
    expect(changesOf(initial, { ...initial, archivedDays: "0" }, catalog)).toEqual({ seloOps: { archivedDays: 0 } });
    expect(["", "366", "1.5", "-1", "7"].map(archivedDaysOf)).toEqual([null, null, null, null, 7]);
    for (const typed of ["", "366", "1.5", "-1", "3"]) expect(changesOf(initial, { ...initial, archivedDays: typed }, catalog), typed).toEqual({});
  });

  // `settings` BR-19: « Seuil de quota ».
  it("saves « Seuil de quota » once it reads as a whole percent from 1 to 100", () => {
    const initial = choicesOf(empty, catalog, off, null);
    expect(initial.quotaThreshold).toBe("90");
    expect(changesOf(initial, { ...initial, quotaThreshold: " 75 " }, catalog)).toEqual({ seloOps: { quotaThreshold: 75 } });
    expect(["", "0", "101", "80.5", "100"].map(quotaThresholdOf)).toEqual([null, null, null, null, 100]);
    for (const typed of ["", "0", "101", "90"]) expect(changesOf(initial, { ...initial, quotaThreshold: typed }, catalog), typed).toEqual({});
  });

  it("saves « Sons » whole once one of its choices moved, nothing while none did (app FR-32, `settings` BR-17)", () => {
    const initial = choicesOf(empty, catalog, off, null);
    expect(changesOf(initial, { ...initial, sounds: { ...initial.sounds } }, catalog)).toEqual({});
    const quiet = { ...initial.sounds, quiet: true };
    expect(changesOf(initial, { ...initial, sounds: quiet }, catalog)).toEqual({ seloOps: { sounds: quiet } });
  });

  it("saves « Éditeur de code » whole once one of its choices moved, nothing while none did (app FR-42, `settings` BR-36)", () => {
    const initial = choicesOf(empty, catalog, off, null);
    expect(initial.editor).toEqual(DEFAULT_EDITOR);
    expect(changesOf(initial, { ...initial, editor: { ...initial.editor } }, catalog)).toEqual({});
    const vim = { ...initial.editor, keys: "vim" as const, tabSize: 4 as const };
    expect(changesOf(initial, { ...initial, editor: vim }, catalog)).toEqual({ seloOps: { editor: vim } });
  });

  it("words « Moniteur de bugs : écoute des sessions » as the listening it is (app FR-13, `bug-monitor` BR-03)", () => {
    expect(t("settings.bugMonitor.label")).toBe("Moniteur de bugs : écoute des sessions");
    expect(t("settings.bugMonitor.desc")).toBe("Le moniteur de bugs analyse chaque session « Terminé » et note les bugs trouvés ; éteint, il ne fait rien.");
  });

  it("saves « Modèle des sessions » and « Modèle des orchestrateurs », « Selon Claude Code » as null (app FR-13)", () => {
    const initial = choicesOf(empty, catalog, off, null);
    expect(initial).toMatchObject({ sessionModel: "opus", orchestratorModel: "default" });
    expect(changesOf(initial, { ...initial, sessionModel: null, orchestratorModel: "haiku" }, catalog)).toEqual({ seloOps: { sessionModel: null, orchestratorModel: "haiku" } });
    expect(changesOf(initial, { ...initial }, catalog)).toEqual({});
  });

  it("saves « Modèle de saisie » (`settings` BR-14)", () => {
    const initial = choicesOf(empty, catalog, off, null);
    expect(initial.ticketModel).toBe("haiku");
    expect(changesOf(initial, { ...initial, ticketModel: "sonnet" }, catalog)).toEqual({ seloOps: { ticketModel: "sonnet" } });
  });

  it("saves the swap's combination, its default Ctrl+Tab as null (app FR-26, `settings` BR-13)", () => {
    const initial = choicesOf(empty, catalog, off, null);
    expect(initial.switchShortcut).toBe("Ctrl+Tab");
    expect(changesOf(initial, { ...initial, switchShortcut: "Alt+S" }, catalog)).toEqual({ seloOps: { switchShortcut: "Alt+S" } });
    const set = choicesOf(empty, catalog, { ...off, switchShortcut: "Alt+S" }, null);
    expect(set.switchShortcut).toBe("Alt+S");
    expect(changesOf(set, { ...set, switchShortcut: "Ctrl+Tab" }, catalog)).toEqual({ seloOps: { switchShortcut: null } });
  });

  it("saves the Dashboard Projet's combination, its default Ctrl+D as null (app FR-26, `settings` BR-16)", () => {
    const initial = choicesOf(empty, catalog, off, null);
    expect(initial.dashboardShortcut).toBe("Ctrl+D");
    expect(changesOf(initial, { ...initial, dashboardShortcut: "Alt+D" }, catalog)).toEqual({ seloOps: { dashboardShortcut: "Alt+D" } });
    const set = choicesOf(empty, catalog, { ...off, dashboardShortcut: "Alt+D" }, null);
    expect(set.dashboardShortcut).toBe("Alt+D");
    expect(changesOf(set, { ...set, dashboardShortcut: "Ctrl+D" }, catalog)).toEqual({ seloOps: { dashboardShortcut: null } });
  });

  it("lets « Moniteur de bugs » be chosen only while « Lancer les sessions en CLI » is on (app FR-13)", () => {
    const initial = choicesOf(empty, catalog, off, null);
    expect(canChooseBugMonitor(initial)).toBe(false);
    expect(canChooseBugMonitor({ ...initial, isCliLaunch: true })).toBe(true);
  });

  it("saves the phone mode with Selo Ops' own settings, in one part, no delay (app FR-18)", () => {
    const initial = choicesOf(empty, catalog, off, null);
    expect(changesOf(initial, { ...initial, isPhone: false }, catalog)).toEqual({ seloOps: { phone: false } });
    expect(changesOf(initial, { ...initial, isCliLaunch: true, isPhone: false }, catalog)).toEqual({ seloOps: { cliLaunch: true, phone: false } });
  });

  it("saves a Whisper path typed, trimmed, and counts the same path as no change (app FR-21)", () => {
    const initial = choicesOf(empty, catalog, { ...off, whisperModel: "D:/models/ggml.bin" }, null);
    expect(initial).toMatchObject({ whisperProgram: "", whisperModel: "D:/models/ggml.bin" });
    expect(changesOf(initial, { ...initial, whisperProgram: "  D:/whisper/whisper-cli.exe  " }, catalog)).toEqual({ seloOps: { whisperProgram: "D:/whisper/whisper-cli.exe" } });
    expect(changesOf(initial, { ...initial, whisperModel: " D:/models/ggml.bin " }, catalog)).toEqual({});
    expect(changesOf(initial, { ...initial, whisperProgram: "   " }, catalog)).toEqual({});
  });

  it("removes a saved Whisper path once its field is emptied (app FR-21)", () => {
    const initial = choicesOf(empty, catalog, { ...off, whisperProgram: "D:/whisper/whisper-cli.exe" }, null);
    expect(changesOf(initial, { ...initial, whisperProgram: " " }, catalog)).toEqual({ seloOps: { whisperProgram: null } });
  });

  it("names the Whisper paths the API refused, from its field errors (app FR-21)", () => {
    const sent = { SELO_COMMITS: "auto" as const, seloOps: { whisperProgram: "whisper-cli.exe", whisperModel: "D:/models/absent.bin" } };
    expect(refusedPaths({ errors: { "body.seloOps.whisperModel": ["File not found: D:/models/absent.bin"] } }, sent)).toEqual({ whisperModel: "D:/models/absent.bin" });
    expect(refusedPaths({ errors: { "body.seloOps.whisperProgram": ["File not found"], "body.SELO_COMMITS": ["bad"] } }, sent)).toEqual({ whisperProgram: "whisper-cli.exe" });
    expect(refusedPaths({ detail: "The settings file could not be written" }, sent)).toEqual({});
    expect(refusedPaths(undefined, undefined)).toEqual({});
  });

  it("sends « Dossier du coffre » only when changed, trimmed, and null once emptied (app FR-43, `settings` BR-37)", () => {
    const none = choicesOf(empty, catalog, off, null);
    expect(none.vault).toBe("");
    expect(changesOf(none, { ...none, vault: "  C:\\vault  " }, catalog)).toEqual({ seloOps: { vault: "C:\\vault" } });
    expect(changesOf(none, { ...none, vault: "   " }, catalog)).toEqual({});
    const set = choicesOf(empty, catalog, { ...off, vault: "C:\\vault" }, null);
    expect(set.vault).toBe("C:\\vault");
    expect(changesOf(set, { ...set, vault: " C:\\vault " }, catalog)).toEqual({});
    expect(changesOf(set, { ...set, vault: "" }, catalog)).toEqual({ seloOps: { vault: null } });
    expect(changesOf(set, { ...set, vault: "D:\\other" }, catalog)).toEqual({ seloOps: { vault: "D:\\other" } });
  });

  it("names why the API refused the vault's folder, with the path sent (app FR-43)", () => {
    const sent = { seloOps: { vault: "C:\\absent" } };
    expect(refusedVault({ errors: { "body.seloOps.vault": ["vault_missing"] } }, sent)).toEqual({ path: "C:\\absent", code: "vault_missing" });
    expect(refusedVault({ errors: { "body.seloOps.vault": ["vault_not_git"], "body.seloOps.whisperModel": ["File not found"] } }, sent)).toEqual({ path: "C:\\absent", code: "vault_not_git" });
    expect(refusedVault({ errors: { "body.seloOps.vault": ["vault_no_origin"] } }, sent)).toEqual({ path: "C:\\absent", code: "vault_no_origin" });
    expect(refusedVault({ code: "settings_write_failed", detail: "disk full" }, sent)).toBeNull();
    expect(refusedVault({ errors: { "body.seloOps.vault": ["Too big"] } }, sent)).toBeNull();
    expect(refusedVault({ errors: { "body.seloOps.whisperModel": ["File not found"] } }, sent)).toBeNull();
    expect(refusedVault({ errors: { "body.seloOps.vault": ["vault_missing"] } }, { seloOps: { phone: false } })).toBeNull();
    expect(refusedVault({ errors: { "body.seloOps.vault": ["vault_missing"] } }, { seloOps: { vault: null } })).toBeNull();
    expect(refusedVault(undefined, undefined)).toBeNull();
  });

  it("gives the vault's LifeOS and Artefacts folders under its path's separator (app FR-43)", () => {
    expect(vaultFoldersOf("C:\\Users\\me\\vault")).toEqual({ lifeOS: "C:\\Users\\me\\vault\\LifeOS", artefacts: "C:\\Users\\me\\vault\\Artefacts" });
    expect(vaultFoldersOf("  C:\\vault\\\\ ")).toEqual({ lifeOS: "C:\\vault\\LifeOS", artefacts: "C:\\vault\\Artefacts" });
    expect(vaultFoldersOf("/home/me/vault/")).toEqual({ lifeOS: "/home/me/vault/LifeOS", artefacts: "/home/me/vault/Artefacts" });
    expect(vaultFoldersOf("C:/vault")).toEqual({ lifeOS: "C:/vault/LifeOS", artefacts: "C:/vault/Artefacts" });
    expect(vaultFoldersOf("  ")).toBeNull();
  });

  it("counts a setting moved and moved back as no change", () => {
    const initial = choicesOf({ ...empty, SELO_MODELS: "turbo" }, catalog, off, null);
    const moved = { ...initial, preset: "lean" };
    expect(changesOf(initial, { ...moved, preset: "standard" }, catalog)).toEqual({});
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
    const values = { ...empty, SELO_MODELS: "lean", SELO_COMMITS: "auto", SELO_MODEL_EXPLORER: "gpt" };
    const preview = previewOf(values, { SELO_MODELS: null, SELO_MODEL_REVIEWER: "fable", SELO_COMMITS: "auto", SELO_ROUTING: "on", SELO_SINGLE_COMMIT: "on", SELO_QUESTIONS: "none" });
    expect(preview).toEqual([
      { key: "SELO_MODEL_REVIEWER", value: "fable", mark: "add" },
      { key: "SELO_MODEL_EXPLORER", value: "gpt", mark: "same" },
      { key: "SELO_ROUTING", value: "on", mark: "add" },
      { key: "SELO_SINGLE_COMMIT", value: "on", mark: "add" },
      { key: "SELO_QUESTIONS", value: "none", mark: "add" },
      { key: "SELO_COMMITS", value: "auto", mark: "same" },
    ]);
  });

  it("lists the roles' efforts after their models (settings BR-39)", () => {
    const values = { ...empty, SELO_EFFORT_PLANNER: "low", SELO_EFFORT_RUNNER: "turbo", SELO_EFFORT_EXPLORER: "max" };
    expect(previewOf(values, { SELO_MODEL_PLANNER: "fable", SELO_EFFORT_PLANNER: "high", SELO_EFFORT_REVIEWER: "xhigh", SELO_EFFORT_EXPLORER: null })).toEqual([
      { key: "SELO_MODEL_PLANNER", value: "fable", mark: "add" },
      { key: "SELO_EFFORT_PLANNER", value: "high", mark: "change" },
      { key: "SELO_EFFORT_REVIEWER", value: "xhigh", mark: "add" },
      { key: "SELO_EFFORT_RUNNER", value: "turbo", mark: "same" },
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

describe("a project's flow settings (projects FR-26)", () => {
  const flow = (key: string) => FLOW.find((f) => f.key === key)!;
  const levels = { SELO_QUESTIONS: "all", SELO_COMMITS: "ask", SELO_SINGLE_COMMIT: "off", SELO_COMMIT_MESSAGE: "detailed", SELO_WORKTREE: "never", SELO_REVIEW: "useful", SELO_CODE_REVIEW: "useful", SELO_MERGE: "ask", SELO_TARGET: null, SELO_REFLECTION: "notes" } as const;
  const none = { SELO_QUESTIONS: null, SELO_COMMITS: null, SELO_SINGLE_COMMIT: null, SELO_COMMIT_MESSAGE: null, SELO_WORKTREE: null, SELO_REVIEW: null, SELO_CODE_REVIEW: null, SELO_MERGE: null, SELO_REFLECTION: null, SELO_TARGET: null };
  const project = (values: Partial<Record<keyof typeof none, string>>, choice: ProjectChoice = "custom") => ({ path: "p", state: "ok" as const, error: null, values: { ...none, ...values }, inherited: levels, effective: levels, outputStyle: { value: null as string | null, inherited: "Concise" }, isTestQueueOn: false, isAutoArchiveOn: false, choice, warning: null });

  it("shows « Hérité » for a key the file lacks, its value, and an unknown or empty one as the default (settings BR-08, BR-32)", () => {
    expect(shownFlowOf(flow("SELO_MERGE"), project({}), undefined)).toBe(INHERIT);
    expect(shownFlowOf(flow("SELO_MERGE"), project({ SELO_MERGE: "auto" }), undefined)).toBe("auto");
    expect(shownFlowOf(flow("SELO_MERGE"), project({ SELO_MERGE: "turbo" }), undefined)).toBe("ask");
    expect(shownFlowOf(flow("SELO_REVIEW"), project({ SELO_REVIEW: "" }), undefined)).toBe("useful");
    expect(shownFlowOf(flow("SELO_REVIEW"), project({ SELO_REVIEW: " always" }), undefined)).toBe("useful");
  });

  it("shows « File de test » as the file holds it, a save in flight its choice at once (settings BR-41)", () => {
    const on = { ...project({}), isTestQueueOn: true };
    expect(shownTestQueueOf(project({}), undefined)).toBe("off");
    expect(shownTestQueueOf(on, undefined)).toBe("on");
    expect(shownTestQueueOf(on, { SELO_TEST_QUEUE: null })).toBe("off");
    expect(shownTestQueueOf(project({}), { SELO_TEST_QUEUE: "on" })).toBe("on");
    expect(shownTestQueueOf(on, { SELO_MERGE: "auto" })).toBe("on");
  });

  it("shows « Archivage des sessions mergées » as the file holds it, a save in flight its choice at once (settings BR-42)", () => {
    const on = { ...project({}), isAutoArchiveOn: true };
    expect(shownAutoArchiveOf(project({}), undefined)).toBe("off");
    expect(shownAutoArchiveOf(on, { SELO_MERGE: "auto" })).toBe("on");
    expect(shownAutoArchiveOf(on, { SELO_AUTO_ARCHIVE: null })).toBe("off");
    expect(shownAutoArchiveOf(project({}), { SELO_AUTO_ARCHIVE: "on" })).toBe("on");
  });

  it("shows a choice being saved at once, « Hérité » for a key being removed", () => {
    expect(shownFlowOf(flow("SELO_COMMITS"), project({ SELO_COMMITS: "ask" }), { SELO_COMMITS: "auto" })).toBe("auto");
    expect(shownFlowOf(flow("SELO_COMMITS"), project({ SELO_COMMITS: "ask" }), { SELO_COMMITS: null })).toBe(INHERIT);
    expect(shownFlowOf(flow("SELO_COMMITS"), project({ SELO_COMMITS: "ask" }), { SELO_MERGE: "auto" })).toBe("ask");
  });

  it("shows « Verbosité des agents » as the file holds it, a choice being saved at once (settings BR-38)", () => {
    const styled = (value: string | null) => ({ ...project({}), outputStyle: { value, inherited: "Concise" } });
    expect(shownOutputStyleOf(styled(null), undefined)).toBe(INHERIT);
    expect(shownOutputStyleOf(styled("default"), undefined)).toBe("default");
    expect(shownOutputStyleOf(styled(""), undefined)).toBe("default");
    expect(shownOutputStyleOf(styled("Mine"), { SELO_MERGE: "auto" })).toBe("Mine");
    expect(shownOutputStyleOf(styled("Mine"), { outputStyle: "Concise" })).toBe("Concise");
    expect(shownOutputStyleOf(styled("Mine"), { outputStyle: null })).toBe(INHERIT);
  });

  it("shows the choice read, a choice being saved at once, and keeps the read one while a row saves (settings BR-34)", () => {
    expect(shownChoiceOf(project({}, "functionalDev"), undefined)).toBe("functionalDev");
    expect(shownChoiceOf(project({}, "custom"), { choice: "functional" })).toBe("functional");
    // A row of « Avancé » being saved: the answer derives the choice, « Personnalisé » or not.
    expect(shownChoiceOf(project({}, "functional"), { SELO_CODE_REVIEW: "always" })).toBe("functional");
    expect(REVIEW_CHOICES).toEqual(["functional", "functionalDev"]);
  });
});

describe("isBranchName (projects FR-26)", () => {
  it("takes a git branch name, refuses what the API refuses", () => {
    for (const name of ["develop", "release/2.0", "feat/user-x_1"]) expect(isBranchName(name)).toBe(true);
    for (const name of ["a b", "-f", "a..b", "main.lock", "feat/", "a;rm", ""]) expect(isBranchName(name)).toBe(false);
  });
});

describe("worktreeDefaultOf (sessions-live FR-222)", () => {
  it("follows the project's file, then the user's, else leaves FR-49's last choice", () => {
    expect(worktreeDefaultOf("always", null)).toBe(true);
    expect(worktreeDefaultOf("never", "always")).toBe(false);
    expect(worktreeDefaultOf(null, "always")).toBe(true);
    expect(worktreeDefaultOf(null, "never")).toBe(false);
    expect(worktreeDefaultOf(null, null)).toBeNull();
    expect(worktreeDefaultOf(null, undefined)).toBeNull();
  });

  it("reads the project's empty or unknown value as « Jamais », whatever the user's (settings BR-32)", () => {
    expect(worktreeDefaultOf(" ", "always")).toBe(false);
    expect(worktreeDefaultOf(null, " ")).toBe(false);
    expect(worktreeDefaultOf("sometimes", null)).toBe(false);
    // The raw value, as the plugin reads it: a padded « always » is unknown.
    expect(worktreeDefaultOf(" always ", null)).toBe(false);
  });
});
