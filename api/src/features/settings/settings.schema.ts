import { isAbsolute } from "node:path";
import { z } from "zod";
import { problemDetailsSchema } from "../../shared/errors.js";
import { registry } from "../../shared/openapi.js";
import { projectParamsSchema } from "../projects/projects.schema.js";
import { agentModelSchema, archivedDaysSchema, editorSchema, EFFORTS, launchModelSchema, MODELS, quotaThresholdSchema, soundsSchema, ticketModelSchema } from "./settings.models.js";

// Copied from the selo plugin's scripts/manifest.mjs (PRESETS, ROLES): keep in step with it (`settings` BR-02).
export const PRESETS = {
  standard: { planner: "opus", implementer: "opus", reviewer: "opus", runner: "haiku", explorer: "haiku" },
  lean: { planner: "opus", implementer: "sonnet", reviewer: "opus", runner: "haiku", explorer: "haiku" },
} as const;
export const DEFAULT_PRESET = "standard";
export const ROLES = ["planner", "implementer", "reviewer", "runner", "explorer"] as const;

// The `SELO_` keys of the `env` block Selo Ops shows and writes, in the order the window lists them.
export const SETTING_KEYS = [
  "SELO_MODELS",
  "SELO_MODEL_PLANNER",
  "SELO_MODEL_IMPLEMENTER",
  "SELO_MODEL_REVIEWER",
  "SELO_MODEL_RUNNER",
  "SELO_MODEL_EXPLORER",
  "SELO_EFFORT_PLANNER",
  "SELO_EFFORT_IMPLEMENTER",
  "SELO_EFFORT_REVIEWER",
  "SELO_EFFORT_RUNNER",
  "SELO_EFFORT_EXPLORER",
  "SELO_ROUTING",
  "SELO_SINGLE_COMMIT",
  "SELO_QUESTIONS",
  "SELO_COMMITS",
  "SELO_COMMIT_MESSAGE",
  "SELO_WORKTREE",
  "SELO_REVIEW",
  "SELO_CODE_REVIEW",
  "SELO_MERGE",
  "SELO_REFLECTION",
] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];

// `settings` BR-33: the approvals of before, read for SELO_COMMITS while absent (never for SELO_MERGE: BR-35).
export const MODES = ["manual", "supervised", "auto"] as const;
export const QUESTIONS = ["all", "business", "unforeseen", "none"] as const;
// `settings` BR-32: each flow setting's values, its default first. Copied from the selo plugin's scripts/settings.mjs:
// keep in step with it.
export const FLOW_LEVELS = {
  SELO_QUESTIONS: QUESTIONS,
  SELO_COMMITS: ["ask", "auto"],
  SELO_SINGLE_COMMIT: ["off", "on"],
  SELO_COMMIT_MESSAGE: ["detailed", "short", "subject"],
  SELO_WORKTREE: ["never", "always"],
  SELO_REVIEW: ["useful", "always"],
  SELO_CODE_REVIEW: ["useful", "no", "open", "always"],
  SELO_MERGE: ["ask", "auto"],
  SELO_REFLECTION: ["notes", "propose", "off"],
} as const;
export type FlowKey = keyof typeof FLOW_LEVELS;
export const FLOW_KEYS = Object.keys(FLOW_LEVELS) as FlowKey[];
// `settings` BR-34: « Revue », the one choice of a project, and the « Relecture du code » each one writes alone.
export const REVIEW_CHOICES = { functional: "no", functionalDev: "useful" } as const satisfies Record<string, (typeof FLOW_LEVELS)["SELO_CODE_REVIEW"][number]>;
export const CHOICE_IDS = ["functional", "functionalDev"] as const;
// `settings` BR-09: the switches of before, read as the mode and questions they stood for while the new keys are absent.
export const LEGACY_KEYS = ["SELO_COMMIT", "SELO_PILOT", "SELO_LAND"] as const;
// `settings` BR-38: Claude Code's output styles Selo Ops offers, spelt as Claude Code matches them, its default first.
export const OUTPUT_STYLES = ["default", "Concise", "Explanatory"] as const;
// A branch name git takes, never an option (as the plugin's settings.mjs reads SELO_TARGET).
export const isBranchName = (name: string) => /^[\w][\w./-]*$/u.test(name) && !name.includes("..") && !name.endsWith(".lock") && !name.endsWith("/");
const roleSchema = z.enum(ROLES);
const modelSchema = z.enum(MODELS);
const effortSchema = z.enum(EFFORTS);

// As the file holds them: null when absent, a value Selo Ops does not know kept as is.
const valueSchema = z.string().nullable();
export const settingValuesSchema = z
  .object({
    SELO_MODELS: valueSchema,
    SELO_MODEL_PLANNER: valueSchema,
    SELO_MODEL_IMPLEMENTER: valueSchema,
    SELO_MODEL_REVIEWER: valueSchema,
    SELO_MODEL_RUNNER: valueSchema,
    SELO_MODEL_EXPLORER: valueSchema,
    // `settings` BR-39: null is « Selon Claude Code ».
    SELO_EFFORT_PLANNER: valueSchema,
    SELO_EFFORT_IMPLEMENTER: valueSchema,
    SELO_EFFORT_REVIEWER: valueSchema,
    SELO_EFFORT_RUNNER: valueSchema,
    SELO_EFFORT_EXPLORER: valueSchema,
    SELO_ROUTING: valueSchema,
    SELO_SINGLE_COMMIT: valueSchema,
    // `settings` BR-09, BR-33: derived from SELO_MODE and the old keys while the file holds none.
    SELO_QUESTIONS: valueSchema,
    SELO_COMMITS: valueSchema,
    SELO_COMMIT_MESSAGE: valueSchema,
    SELO_WORKTREE: valueSchema,
    SELO_REVIEW: valueSchema,
    SELO_CODE_REVIEW: valueSchema,
    SELO_MERGE: valueSchema,
    SELO_REFLECTION: valueSchema,
  })
  .meta({ id: "SeloSettingValues" });

// `settings` BR-05: Selo Ops' own settings, readable and saved even when the file is unreadable: « Lancer les sessions en CLI »
// and « Moniteur de bugs » (`bug-monitor` BR-02) in its database, the phone mode (`session` BR-32) in the export's folder;
// the program and the model of « Dictée » in its database, full paths, no secret (`settings` BR-07).
// « Modèle des sessions » and « Modèle des orchestrateurs » in its database (`settings` BR-11, BR-12).
export const seloOpsSettingsSchema = z
  .object({
    cliLaunch: z.boolean(),
    // « Moniteur de bugs : écoute des sessions » (`bug-monitor` BR-03), its key kept from when it switched the monitor.
    bugMonitor: z.boolean(),
    phone: z.boolean(),
    whisperProgram: z.string().nullable(),
    whisperModel: z.string().nullable(),
    sessionModel: launchModelSchema,
    orchestratorModel: agentModelSchema,
    // `settings` BR-13: null while never set, which is Ctrl+Tab.
    switchShortcut: z.string().nullable(),
    // `settings` BR-16: null while never set, which is Ctrl+D.
    dashboardShortcut: z.string().nullable(),
    // `settings` BR-14: « Modèle de saisie », Haiku while never set.
    ticketModel: ticketModelSchema,
    // `settings` BR-20: « Nettoyer les worktrees mergés automatiquement », on while never set.
    autoCleanup: z.boolean(),
    // `settings` BR-17: « Sons », the defaults while never set.
    sounds: soundsSchema,
    // `settings` BR-36: « Éditeur de code », each value at its default while never set.
    editor: editorSchema,
    // `settings` BR-18: « Archivées récentes », 3 while never set.
    archivedDays: archivedDaysSchema,
    // `settings` BR-19: « Seuil de quota », 90 while never set.
    quotaThreshold: quotaThresholdSchema,
    // `settings` BR-37: « Coffre », the full path of the vault's folder, null while never set.
    vault: z.string().nullable(),
  })
  .meta({ id: "SeloOpsSettings" });

export const settingsSchema = z
  .object({
    path: z.string(),
    // `settings` BR-04: a missing file reads as the defaults; an unreadable one is never written.
    state: z.enum(["ok", "missing", "unreadable"]),
    // Why the file is unreadable: not JSON, a root or an `env` that is not an object; line and column for the first, when known.
    error: z.object({ reason: z.enum(["json", "root", "env"]), line: z.number().int().nullable(), column: z.number().int().nullable() }).nullable(),
    values: settingValuesSchema,
    catalog: z.object({
      defaultPreset: z.string(),
      presets: z.array(z.object({ id: z.string(), models: z.record(roleSchema, modelSchema) })),
      roles: z.array(roleSchema),
      models: z.array(modelSchema),
      efforts: z.array(effortSchema),
    }),
    seloOps: seloOpsSettingsSchema,
    // `settings` BR-11: the top-level `model` of the user file, for « Selon Claude Code ({model}) »; null when it holds none.
    claudeCodeModel: z.string().nullable(),
    // `settings` BR-38: the top-level `outputStyle` as the file holds it, a style Selo Ops does not know included; null when absent.
    outputStyle: valueSchema,
  })
  .meta({ id: "SeloSettings" });

// `settings` BR-03: only the changed keys; null removes a key, which a setting brought back to its default does.
// A default value itself (`standard`, off, « Manuel », « Toutes ») is never written, so it is not accepted.
const change = <T extends z.ZodType>(schema: T) => schema.nullable().optional();
// `settings` BR-07: the full path of a file on this machine; that it exists is checked when saved.
const NOT_FOUND = "File not found";
const pathChange = change(z.string().trim().min(1, NOT_FOUND).max(500).refine(isAbsolute, NOT_FOUND));
// `settings` BR-13: `{Ctrl+}{Alt+}{Shift+}{Meta+}{key}` in that order, Ctrl, Alt or Meta among them, the key one character
// or a key's name, never a modifier nor a key Selo Ops already takes; the default (Ctrl+Tab, BR-16's Ctrl+D) is never written.
const SHORTCUT = /^(Ctrl\+)?(Alt\+)?(Shift\+)?(Meta\+)?([^+\sa-z]|[A-Z][A-Za-z0-9]+|Plus)$/u;
const TAKEN_KEYS = ["/", "Z", "Escape", "Enter", "Control", "Alt", "Shift", "Meta", "AltGraph"];
const isFreeShortcut = (combo: string) => {
  const match = SHORTCUT.exec(combo);
  return match !== null && (match[1] ?? match[2] ?? match[4]) !== undefined && !TAKEN_KEYS.includes(match[5] ?? "");
};
// `settings` BR-37: a folder checked when saved (`vault_missing`, `vault_not_git`, `vault_no_origin`); null removes it.
const vaultChange = change(z.string().trim().min(1, "vault_missing").max(1_000));
const shortcutChange = (byDefault: string) => change(z.string().max(40).refine((combo) => isFreeShortcut(combo) && combo !== byDefault, "Not a free combination with Ctrl, Alt or Meta"));
export const settingChangesSchema = z
  .strictObject({
    SELO_MODELS: change(z.enum(["standard", "lean"]).exclude([DEFAULT_PRESET])),
    SELO_MODEL_PLANNER: change(modelSchema),
    SELO_MODEL_IMPLEMENTER: change(modelSchema),
    SELO_MODEL_REVIEWER: change(modelSchema),
    SELO_MODEL_RUNNER: change(modelSchema),
    SELO_MODEL_EXPLORER: change(modelSchema),
    SELO_EFFORT_PLANNER: change(effortSchema),
    SELO_EFFORT_IMPLEMENTER: change(effortSchema),
    SELO_EFFORT_REVIEWER: change(effortSchema),
    SELO_EFFORT_RUNNER: change(effortSchema),
    SELO_EFFORT_EXPLORER: change(effortSchema),
    SELO_ROUTING: change(z.literal("on")),
    SELO_SINGLE_COMMIT: change(z.literal("on")),
    SELO_QUESTIONS: change(z.enum(QUESTIONS).exclude(["all"])),
    SELO_COMMITS: change(z.literal("auto")),
    SELO_COMMIT_MESSAGE: change(z.enum(["short", "subject"])),
    SELO_WORKTREE: change(z.literal("always")),
    SELO_REVIEW: change(z.literal("always")),
    SELO_CODE_REVIEW: change(z.enum(["no", "open", "always"])),
    SELO_MERGE: change(z.literal("auto")),
    SELO_REFLECTION: change(z.enum(["propose", "off"])),
    outputStyle: change(z.enum(OUTPUT_STYLES).exclude(["default"])),
    seloOps: z.strictObject({ cliLaunch: z.boolean().optional(), bugMonitor: z.boolean().optional(), phone: z.boolean().optional(), whisperProgram: pathChange, whisperModel: pathChange, sessionModel: launchModelSchema.optional(), orchestratorModel: agentModelSchema.optional(), switchShortcut: shortcutChange("Ctrl+Tab"), dashboardShortcut: shortcutChange("Ctrl+D"), ticketModel: ticketModelSchema.optional(), autoCleanup: z.boolean().optional(), sounds: soundsSchema.optional(), editor: editorSchema.optional(), archivedDays: archivedDaysSchema.optional(), quotaThreshold: quotaThresholdSchema.optional(), vault: vaultChange }).optional(),
  })
  .meta({ id: "SeloSettingChanges" });

// `settings` BR-08, BR-32: a project's ten flow settings, in its `.claude/settings.local.json`.
export const flowLevelsSchema = z
  .object({
    SELO_QUESTIONS: z.enum(FLOW_LEVELS.SELO_QUESTIONS),
    SELO_COMMITS: z.enum(FLOW_LEVELS.SELO_COMMITS),
    SELO_SINGLE_COMMIT: z.enum(FLOW_LEVELS.SELO_SINGLE_COMMIT),
    SELO_COMMIT_MESSAGE: z.enum(FLOW_LEVELS.SELO_COMMIT_MESSAGE),
    SELO_WORKTREE: z.enum(FLOW_LEVELS.SELO_WORKTREE),
    SELO_REVIEW: z.enum(FLOW_LEVELS.SELO_REVIEW),
    SELO_CODE_REVIEW: z.enum(FLOW_LEVELS.SELO_CODE_REVIEW),
    SELO_MERGE: z.enum(FLOW_LEVELS.SELO_MERGE),
    // null: the base branch of `selo.yaml`.
    SELO_TARGET: z.string().nullable(),
    SELO_REFLECTION: z.enum(FLOW_LEVELS.SELO_REFLECTION),
  })
  .meta({ id: "FlowLevels" });
const projectValuesSchema = z.object(Object.fromEntries([...FLOW_KEYS, "SELO_TARGET"].map((key) => [key, valueSchema])) as Record<FlowKey | "SELO_TARGET", typeof valueSchema>);
export const projectSettingsSchema = z
  .object({
    path: z.string(),
    state: z.enum(["ok", "missing", "unreadable"]),
    error: settingsSchema.shape.error,
    // As the project's file holds them, BR-33's SELO_MODE and former « Merge automatique » read for SELO_COMMITS and
    // SELO_MERGE: null when absent (« Hérité »), a value Selo Ops does not know kept as is.
    values: projectValuesSchema,
    // The user file's values (BR-09 included), else the defaults: what « Hérité » stands for.
    inherited: flowLevelsSchema,
    // What a session opened in the checkout reads: the project's file over the user file, as Claude Code lays them.
    effective: flowLevelsSchema,
    // `settings` BR-38: the project file's own style as it holds it, null when absent (« Hérité »), and the user file's, else `default`.
    outputStyle: z.object({ value: valueSchema, inherited: z.string() }),
    // `settings` BR-41: « File de test », the project's file alone, whatever the user file holds.
    isTestQueueOn: z.boolean(),
    // `settings` BR-42: « Archivage des sessions mergées », the project's file alone too.
    isAutoArchiveOn: z.boolean(),
    // `settings` BR-34: « Revue », read from the effective « Relecture du code », never stored.
    choice: z.enum([...CHOICE_IDS, "custom"]),
    // `settings` BR-10: `not_ignored` while the file exists and git does not ignore it; null otherwise.
    warning: z.enum(["not_ignored"]).nullable(),
  })
  .meta({ id: "ProjectSeloSettings" });
// Each key a value or null (« Hérité »: the key removed), absent: unchanged; a default is written, overriding the user
// file. `choice` writes its « Relecture du code » alone (BR-34), a SELO_CODE_REVIEW given winning over it.
const flowChange = <T extends readonly [string, ...string[]]>(levels: T) => z.enum(levels).nullable().optional();
export const projectSettingChangesSchema = z
  .strictObject({
    choice: z.enum(CHOICE_IDS).optional(),
    SELO_QUESTIONS: flowChange(FLOW_LEVELS.SELO_QUESTIONS),
    SELO_COMMITS: flowChange(FLOW_LEVELS.SELO_COMMITS),
    SELO_SINGLE_COMMIT: flowChange(FLOW_LEVELS.SELO_SINGLE_COMMIT),
    SELO_COMMIT_MESSAGE: flowChange(FLOW_LEVELS.SELO_COMMIT_MESSAGE),
    SELO_WORKTREE: flowChange(FLOW_LEVELS.SELO_WORKTREE),
    SELO_REVIEW: flowChange(FLOW_LEVELS.SELO_REVIEW),
    SELO_CODE_REVIEW: flowChange(FLOW_LEVELS.SELO_CODE_REVIEW),
    SELO_MERGE: flowChange(FLOW_LEVELS.SELO_MERGE),
    // A value passed to git: a branch name, never an option.
    SELO_TARGET: z.string().trim().max(200).refine(isBranchName, "Not a branch name").nullable().optional(),
    SELO_REFLECTION: flowChange(FLOW_LEVELS.SELO_REFLECTION),
    outputStyle: flowChange(OUTPUT_STYLES),
    // `settings` BR-41: null is « Non », the key removed.
    SELO_TEST_QUEUE: z.literal("on").nullable().optional(),
    // `settings` BR-42: null is « Non », the key removed.
    SELO_AUTO_ARCHIVE: z.literal("on").nullable().optional(),
  })
  .meta({ id: "ProjectSeloSettingChanges" });

export type SeloSettings = z.infer<typeof settingsSchema>;
export type ProjectSettings = z.infer<typeof projectSettingsSchema>;
export type ProjectSettingChanges = z.infer<typeof projectSettingChangesSchema>;
export type FlowLevels = z.infer<typeof flowLevelsSchema>;
export type SettingValues = z.infer<typeof settingValuesSchema>;
export type SettingChanges = z.infer<typeof settingChangesSchema>;

const problem = (description: string) => ({
  description,
  content: { "application/problem+json": { schema: problemDetailsSchema } },
});
const settingsResponse = { description: "The settings, as the file holds them", content: { "application/json": { schema: settingsSchema } } };

registry.registerPath({
  method: "get",
  path: "/v1/settings",
  summary: "The person's selo settings (the SELO_ keys of the env block of Claude Code's user settings file, and its outputStyle) and Selo Ops' own",
  responses: { 200: settingsResponse },
});

const projectSettingsResponse = { description: "The project's own flow settings, the inherited and the effective ones, the « Revue » choice", content: { "application/json": { schema: projectSettingsSchema } } };

registry.registerPath({
  method: "get",
  path: "/v1/projects/{id}/settings",
  summary: "A project's own flow settings (its .claude/settings.local.json), with what they inherit, the effective values and the « Revue » choice",
  request: { params: projectParamsSchema },
  responses: { 200: projectSettingsResponse, 404: problem("The export lists no such project"), 409: problem("The file, or its .claude folder, is a symbolic link: never read") },
});

registry.registerPath({
  method: "put",
  path: "/v1/projects/{id}/settings",
  summary: "Save a project's own flow settings, or its « Revue » choice: the file read again, only these keys of its env block and its outputStyle written, null removing one, SELO_MODE converted",
  request: { params: projectParamsSchema, body: { content: { "application/json": { schema: projectSettingChangesSchema } } } },
  responses: {
    200: projectSettingsResponse,
    400: problem("An unknown key, or a value not allowed"),
    404: problem("The export lists no such project"),
    409: problem("The file is unreadable, or it or its .claude folder is a symbolic link, or « File de test » turned off while a branch is under test (branch_under_test): nothing written"),
    422: problem("« File de test » turned on while the installed selo-flow is too old for it (plugin_too_old) or none is installed (plugin_missing): nothing written"),
    500: problem("The file could not be written"),
  },
});

registry.registerPath({
  method: "patch",
  path: "/v1/settings",
  summary: "Save the changed settings: the file read again, only these keys of its env block and its outputStyle written; Selo Ops' own in its database and remote.json",
  request: { body: { content: { "application/json": { schema: settingChangesSchema } } } },
  responses: {
    200: settingsResponse,
    400: problem("An unknown key, or a value not allowed (a delay outside 30 to 570 seconds, a Whisper path that is not the full path of an existing file, a vault folder refused: vault_missing, vault_not_git or vault_no_origin)"),
    409: problem("The file is unreadable and a SELO_ key or outputStyle changed: nothing written"),
    500: problem("The file could not be written"),
  },
});
