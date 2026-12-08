import { isAbsolute } from "node:path";
import { z } from "zod";
import { problemDetailsSchema } from "../../shared/errors.js";
import { registry } from "../../shared/openapi.js";
import { projectParamsSchema } from "../projects/projects.schema.js";
import { agentModelSchema, archivedDaysSchema, launchModelSchema, MODELS, quotaThresholdSchema, soundsSchema, ticketModelSchema } from "./settings.models.js";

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
  "SELO_ROUTING",
  "SELO_SINGLE_COMMIT",
  "SELO_MODE",
  "SELO_QUESTIONS",
] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];

// `settings` BR-02: the approvals and the questions during the work, their default first.
export const MODES = ["manual", "supervised", "auto"] as const;
export const QUESTIONS = ["all", "business", "unforeseen", "none"] as const;
// `settings` BR-09: the switches of before, read as the mode and questions they stood for while the new keys are absent.
export const LEGACY_KEYS = ["SELO_COMMIT", "SELO_PILOT", "SELO_LAND"] as const;
const roleSchema = z.enum(ROLES);
const modelSchema = z.enum(MODELS);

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
    SELO_ROUTING: valueSchema,
    SELO_SINGLE_COMMIT: valueSchema,
    // `settings` BR-09: derived from the old keys while the file holds none.
    SELO_MODE: valueSchema,
    SELO_QUESTIONS: valueSchema,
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
    // `settings` BR-15: « Forcer pilot en fastlane », off while never set.
    forceFastlane: z.boolean(),
    // `settings` BR-20: « Nettoyer les worktrees mergés automatiquement », on while never set.
    autoCleanup: z.boolean(),
    // `settings` BR-17: « Sons », the defaults while never set.
    sounds: soundsSchema,
    // `settings` BR-18: « Archivées récentes », 3 while never set.
    archivedDays: archivedDaysSchema,
    // `settings` BR-19: « Seuil de quota », 90 while never set.
    quotaThreshold: quotaThresholdSchema,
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
    }),
    seloOps: seloOpsSettingsSchema,
    // `settings` BR-11: the top-level `model` of the user file, for « Selon Claude Code ({model}) »; null when it holds none.
    claudeCodeModel: z.string().nullable(),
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
const shortcutChange = (byDefault: string) => change(z.string().max(40).refine((combo) => isFreeShortcut(combo) && combo !== byDefault, "Not a free combination with Ctrl, Alt or Meta"));
export const settingChangesSchema = z
  .strictObject({
    SELO_MODELS: change(z.enum(["standard", "lean"]).exclude([DEFAULT_PRESET])),
    SELO_MODEL_PLANNER: change(modelSchema),
    SELO_MODEL_IMPLEMENTER: change(modelSchema),
    SELO_MODEL_REVIEWER: change(modelSchema),
    SELO_MODEL_RUNNER: change(modelSchema),
    SELO_MODEL_EXPLORER: change(modelSchema),
    SELO_ROUTING: change(z.literal("on")),
    SELO_SINGLE_COMMIT: change(z.literal("on")),
    SELO_MODE: change(z.enum(MODES).exclude(["manual"])),
    SELO_QUESTIONS: change(z.enum(QUESTIONS).exclude(["all"])),
    seloOps: z.strictObject({ cliLaunch: z.boolean().optional(), bugMonitor: z.boolean().optional(), phone: z.boolean().optional(), whisperProgram: pathChange, whisperModel: pathChange, sessionModel: launchModelSchema.optional(), orchestratorModel: agentModelSchema.optional(), switchShortcut: shortcutChange("Ctrl+Tab"), dashboardShortcut: shortcutChange("Ctrl+D"), ticketModel: ticketModelSchema.optional(), forceFastlane: z.boolean().optional(), autoCleanup: z.boolean().optional(), sounds: soundsSchema.optional(), archivedDays: archivedDaysSchema.optional(), quotaThreshold: quotaThresholdSchema.optional() }).optional(),
  })
  .meta({ id: "SeloSettingChanges" });

// `settings` BR-08: a project's own SELO_MODE and SELO_QUESTIONS, in its `.claude/settings.local.json`.
const levelsSchema = z.object({ mode: z.enum(MODES), questions: z.enum(QUESTIONS) });
export const projectSettingsSchema = z
  .object({
    path: z.string(),
    state: z.enum(["ok", "missing", "unreadable"]),
    error: settingsSchema.shape.error,
    // As the project's file holds them: null when absent (« Hérité »), a value Selo Ops does not know kept as is.
    values: z.object({ SELO_MODE: valueSchema, SELO_QUESTIONS: valueSchema }),
    // The user file's values (BR-09 included), else the defaults: what « Hérité » stands for.
    inherited: levelsSchema,
    // The project's value when known, else the inherited one.
    effective: levelsSchema,
    // `settings` BR-10: `not_ignored` while the file exists and git does not ignore it; null otherwise.
    warning: z.enum(["not_ignored"]).nullable(),
  })
  .meta({ id: "ProjectSeloSettings" });
// Both keys, each a value or null (« Hérité »: the key removed); « Manuel » and « Toutes » are written, overriding the user file.
export const projectSettingChangesSchema = z
  .strictObject({ SELO_MODE: z.enum(MODES).nullable(), SELO_QUESTIONS: z.enum(QUESTIONS).nullable() })
  .meta({ id: "ProjectSeloSettingChanges" });

export type SeloSettings = z.infer<typeof settingsSchema>;
export type ProjectSettings = z.infer<typeof projectSettingsSchema>;
export type ProjectSettingChanges = z.infer<typeof projectSettingChangesSchema>;
export type Levels = z.infer<typeof levelsSchema>;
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
  summary: "The person's selo settings (the SELO_ keys of the env block of Claude Code's user settings file) and Selo Ops' own",
  responses: { 200: settingsResponse },
});

const projectSettingsResponse = { description: "The project's own selo settings, the inherited and the effective ones", content: { "application/json": { schema: projectSettingsSchema } } };

registry.registerPath({
  method: "get",
  path: "/v1/projects/{id}/settings",
  summary: "A project's own SELO_MODE and SELO_QUESTIONS (its .claude/settings.local.json), with what they inherit and the effective values",
  request: { params: projectParamsSchema },
  responses: { 200: projectSettingsResponse, 404: problem("The export lists no such project"), 409: problem("The file, or its .claude folder, is a symbolic link: never read") },
});

registry.registerPath({
  method: "put",
  path: "/v1/projects/{id}/settings",
  summary: "Save a project's own SELO_MODE and SELO_QUESTIONS: the file read again, only these keys of its env block written, null removing one",
  request: { params: projectParamsSchema, body: { content: { "application/json": { schema: projectSettingChangesSchema } } } },
  responses: {
    200: projectSettingsResponse,
    400: problem("An unknown key, or a value not allowed"),
    404: problem("The export lists no such project"),
    409: problem("The file is unreadable, or it or its .claude folder is a symbolic link: nothing written"),
    500: problem("The file could not be written"),
  },
});

registry.registerPath({
  method: "patch",
  path: "/v1/settings",
  summary: "Save the changed settings: the file read again, only these keys of its env block written; Selo Ops' own in its database and remote.json",
  request: { body: { content: { "application/json": { schema: settingChangesSchema } } } },
  responses: {
    200: settingsResponse,
    400: problem("An unknown key, or a value not allowed (a delay outside 30 to 570 seconds, a Whisper path that is not the full path of an existing file)"),
    409: problem("The file is unreadable and a SELO_ key changed: nothing written"),
    500: problem("The file could not be written"),
  },
});
