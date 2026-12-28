import type { components } from "../../../api/schema.d.ts";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import type { AgentModel, LaunchModel } from "./launchModels.ts";
import { DEFAULT_DASHBOARD_SHORTCUT, DEFAULT_SHORTCUT, shortcutOf } from "./shortcut.ts";

export type SeloSettings = components["schemas"]["SeloSettings"];
export type SettingValues = SeloSettings["values"];
export type SettingChanges = components["schemas"]["SeloSettingChanges"];
export type SettingKey = keyof SettingValues;
export type Catalog = SeloSettings["catalog"];
export type Role = Catalog["roles"][number];

export type SeloOpsSettings = SeloSettings["seloOps"];

// `settings` BR-32: the flow settings chosen among values, in the order they show, each with its values in the order
// the choices show them, its default and the name of its words (`settings.flow.{name}.…`).
type Levels = components["schemas"]["FlowLevels"];
export type FlowKey = Exclude<keyof Levels, "SELO_TARGET">;
export type Questions = Levels["SELO_QUESTIONS"];
export interface FlowSetting {
  key: FlowKey;
  name: string;
  values: readonly string[];
  fallback: string;
}
export const FLOW: readonly FlowSetting[] = [
  { key: "SELO_QUESTIONS", name: "questions", values: ["none", "unforeseen", "business", "all"], fallback: "all" },
  { key: "SELO_COMMITS", name: "commits", values: ["auto", "ask"], fallback: "ask" },
  { key: "SELO_SINGLE_COMMIT", name: "singleCommit", values: ["on", "off"], fallback: "off" },
  { key: "SELO_COMMIT_MESSAGE", name: "commitMessage", values: ["subject", "short", "detailed"], fallback: "detailed" },
  { key: "SELO_WORKTREE", name: "worktree", values: ["always", "never"], fallback: "never" },
  { key: "SELO_REVIEW", name: "review", values: ["useful", "always"], fallback: "useful" },
  { key: "SELO_CODE_REVIEW", name: "codeReview", values: ["no", "open", "useful", "always"], fallback: "useful" },
  { key: "SELO_MERGE", name: "merge", values: ["auto", "ask"], fallback: "ask" },
  { key: "SELO_REFLECTION", name: "reflection", values: ["notes", "propose", "off"], fallback: "notes" },
];
export const QUESTIONS: Questions[] = ["none", "unforeseen", "business", "all"];
// app FR-08: « Un seul commit par travail » keeps its switch; the others are choices.
export const USER_FLOW = FLOW.filter((f) => f.key !== "SELO_SINGLE_COMMIT");
type UserFlowKey = Exclude<FlowKey, "SELO_SINGLE_COMMIT">;

// `settings` BR-38: « Verbosité des agents », Claude Code's output styles offered, from the shortest answers to the longest.
export const OUTPUT_STYLES = ["Concise", "default", "Explanatory"] as const;
export type OutputStyle = (typeof OUTPUT_STYLES)[number];
export const isOutputStyle = (style: string): style is OutputStyle => (OUTPUT_STYLES as readonly string[]).includes(style);
// Absent or empty, no style is chosen: Claude Code's default; any other name as is.
const outputStyleOf = (value: string | null) => value || "default";
// A style Selo Ops does not offer goes by its own name.
export const outputStyleLabel = (style: string) => (isOutputStyle(style) ? t(`settings.outputStyle.${style}`) : style);
// The styles offered, then the one the file holds when it is another, so that it shows and can be chosen back.
export const outputStyleOptions = (held: string): string[] => (held === INHERIT || isOutputStyle(held) ? [...OUTPUT_STYLES] : [...OUTPUT_STYLES, held]);

// The window's choices: the preset, each role's model ("" follows the preset) and effort ("" follows Claude Code), routing, one commit per work, the flow settings, then Selo Ops' own.
export interface SettingsChoices {
  preset: string;
  roles: Record<Role, string>;
  efforts: Record<Role, string>;
  isRouting: boolean;
  isSingleCommit: boolean;
  flow: Record<UserFlowKey, string>;
  outputStyle: string;
  // app FR-13: « Lancer les sessions en CLI » (`settings` BR-05).
  isCliLaunch: boolean;
  // app FR-13: « Moniteur de bugs : écoute des sessions » (`bug-monitor` BR-03).
  isBugMonitor: boolean;
  isAutoCleanup: boolean;
  // app FR-13: « Modèle des sessions » and « Modèle des orchestrateurs » (`settings` BR-11, BR-12).
  sessionModel: LaunchModel;
  orchestratorModel: AgentModel;
  // `settings` BR-14: « Modèle de saisie ».
  ticketModel: SeloOpsSettings["ticketModel"];
  // app FR-18: « Répondre dans Selo Ops » (`session` BR-32).
  isPhone: boolean;
  // app FR-21: the program and the model of « Dictée » as typed, "" while not set (`settings` BR-07).
  whisperProgram: string;
  whisperModel: string;
  // app FR-26: the swap's combination (`settings` BR-13).
  switchShortcut: string;
  // app FR-26: the combination that opens the last Dashboard Projet (`settings` BR-16).
  dashboardShortcut: string;
  // app FR-32: « Sons » (`settings` BR-17), saved whole.
  sounds: SeloOpsSettings["sounds"];
  // app FR-42: « Éditeur de code » (`settings` BR-36), saved whole.
  editor: SeloOpsSettings["editor"];
  // app FR-43: « Dossier du coffre » as typed, "" while not set (`settings` BR-37).
  vault: string;
  // app FR-34: « Archivées récentes » as typed (`settings` BR-18).
  archivedDays: string;
  // `settings` BR-19: « Seuil de quota » as typed.
  quotaThreshold: string;
}

export const WHISPER_PATHS = ["whisperProgram", "whisperModel"] as const;
export type WhisperPath = (typeof WHISPER_PATHS)[number];

// app FR-21: the paths a failed save refused, from the API's field errors (`body.seloOps.{path}`), each with the
// path that save sent, so that a field edited since never shows a path nobody checked.
export function refusedPaths(problem: unknown, sent: SettingChanges | undefined): Partial<Record<WhisperPath, string>> {
  const errors = typeof problem === "object" && problem !== null ? (problem as { errors?: Record<string, unknown> }).errors : undefined;
  return Object.fromEntries(WHISPER_PATHS.filter((which) => errors?.[`body.seloOps.${which}`] !== undefined).map((which) => [which, sent?.seloOps?.[which] ?? ""]));
}

// app FR-43: why a save refused « Dossier du coffre » (`settings` BR-37), with the path it sent; null when the save did
// not refuse the folder.
export const VAULT_REFUSALS = ["vault_missing", "vault_not_git", "vault_no_origin"] as const;
export type VaultRefusal = (typeof VAULT_REFUSALS)[number];
export function refusedVault(problem: unknown, sent: SettingChanges | undefined): { path: string; code: VaultRefusal } | null {
  const path = sent?.seloOps?.vault;
  if (typeof path !== "string" || typeof problem !== "object" || problem === null) return null;
  const reasons = (problem as { errors?: Record<string, unknown> }).errors?.["body.seloOps.vault"];
  const reason = Array.isArray(reasons) ? reasons[0] : undefined;
  const known = VAULT_REFUSALS.find((r) => r === reason);
  return known === undefined ? null : { path, code: known };
}

// app FR-43: the two folders a vault's path gives, LifeOS's and the artefacts' (`settings` BR-37), under the path's
// own separator; null while the field is empty.
export function vaultFoldersOf(path: string): { lifeOS: string; artefacts: string } | null {
  const root = path.trim().replace(/[\\/]+$/u, "");
  if (root === "") return null;
  const sep = root.includes("/") && !root.includes("\\") ? "/" : "\\";
  return { lifeOS: `${root}${sep}LifeOS`, artefacts: `${root}${sep}Artefacts` };
}

export const roleKey = (role: Role) => `SELO_MODEL_${role.toUpperCase()}` as SettingKey;

const effortKey = (role: Role) => `SELO_EFFORT_${role.toUpperCase()}` as SettingKey;

// `settings` BR-02: an effort's name; a level the menu does not offer goes by its own.
export const effortLabel = (effort: string, catalog: Pick<Catalog, "efforts">) => ((catalog.efforts as string[]).includes(effort) ? t(`settings.effort.${effort}` as MessageKey) : effort);
// app FR-09: the levels offered, then the one the file holds when it is another, so that it shows and can be chosen back.
export const effortOptions = (held: string, catalog: Catalog): string[] => (held === "" || (catalog.efforts as string[]).includes(held) ? catalog.efforts : [...catalog.efforts, held]);

// As the selo plugin's manifest reads a model or an effort: trimmed, empty as absent.
const set = (v: string | null) => (v !== null && v.trim() !== "" ? v.trim() : null);

// `settings` BR-32: an unknown or absent value reads as the setting's default; the raw value compared, as the plugin's
// settings.mjs and the API read a flow setting (only "" is absent, " always" unknown).
export const flowOf = (setting: FlowSetting, value: string | null): string => setting.values.find((v) => v === value) ?? setting.fallback;

// `settings` BR-02: an unknown preset reads as the default one.
export function presetOf(value: string | null, catalog: Catalog): string {
  const preset = set(value);
  return preset !== null && catalog.presets.some((p) => p.id === preset) ? preset : catalog.defaultPreset;
}

export function choicesOf(values: SettingValues, catalog: Catalog, seloOps: SeloOpsSettings, outputStyle: string | null): SettingsChoices {
  return {
    preset: presetOf(values.SELO_MODELS, catalog),
    roles: Object.fromEntries(catalog.roles.map((role) => [role, set(values[roleKey(role)]) ?? ""])) as Record<Role, string>,
    efforts: Object.fromEntries(catalog.roles.map((role) => [role, set(values[effortKey(role)]) ?? ""])) as Record<Role, string>,
    isRouting: values.SELO_ROUTING === "on",
    isSingleCommit: values.SELO_SINGLE_COMMIT === "on",
    flow: Object.fromEntries(USER_FLOW.map((f) => [f.key, flowOf(f, values[f.key])])) as Record<UserFlowKey, string>,
    outputStyle: outputStyleOf(outputStyle),
    isCliLaunch: seloOps.cliLaunch,
    isBugMonitor: seloOps.bugMonitor,
    isAutoCleanup: seloOps.autoCleanup,
    sessionModel: seloOps.sessionModel,
    orchestratorModel: seloOps.orchestratorModel,
    ticketModel: seloOps.ticketModel,
    isPhone: seloOps.phone,
    whisperProgram: seloOps.whisperProgram ?? "",
    whisperModel: seloOps.whisperModel ?? "",
    switchShortcut: shortcutOf(seloOps.switchShortcut),
    dashboardShortcut: shortcutOf(seloOps.dashboardShortcut, DEFAULT_DASHBOARD_SHORTCUT),
    sounds: seloOps.sounds,
    editor: seloOps.editor,
    vault: seloOps.vault ?? "",
    archivedDays: String(seloOps.archivedDays),
    quotaThreshold: String(seloOps.quotaThreshold),
  };
}

type ProjectSettings = components["schemas"]["ProjectSeloSettings"];
type ProjectChanges = components["schemas"]["ProjectSeloSettingChanges"];
export type ProjectChoice = ProjectSettings["choice"];
// `settings` BR-34: the two choices « Revue » offers; « Personnalisé » only read.
export const REVIEW_CHOICES = ["functional", "functionalDev"] as const satisfies readonly ProjectChoice[];
export const INHERIT = "inherit";

// projects FR-26: what a row shows, a save in flight its choice at once; « Hérité » while the project's file lacks the
// key, else its value, an unknown or empty one read as the default (`settings` BR-08, BR-32).
export function shownFlowOf(setting: FlowSetting, settings: ProjectSettings, saving: ProjectChanges | undefined): string {
  const pending = saving?.[setting.key];
  if (pending !== undefined) return pending ?? INHERIT;
  const raw = settings.values[setting.key];
  return raw === null ? INHERIT : flowOf(setting, raw);
}

// projects FR-26, `settings` BR-38: as shownFlowOf, a style Selo Ops does not offer shown as the file holds it.
export function shownOutputStyleOf(settings: ProjectSettings, saving: ProjectChanges | undefined): string {
  const style = saving?.outputStyle !== undefined ? saving.outputStyle : settings.outputStyle.value;
  return style === null ? INHERIT : outputStyleOf(style);
}

// projects FR-26, `settings` BR-41, BR-42: « File de test » and « Archivage des sessions mergées », the project's own, never « Hérité ».
export const OFF_ON = ["off", "on"] as const;
export const shownTestQueueOf = (settings: ProjectSettings, saving: ProjectChanges | undefined): (typeof OFF_ON)[number] =>
  (saving?.SELO_TEST_QUEUE !== undefined ? saving.SELO_TEST_QUEUE === "on" : settings.isTestQueueOn) ? "on" : "off";
export const shownAutoArchiveOf = (settings: ProjectSettings, saving: ProjectChanges | undefined): (typeof OFF_ON)[number] =>
  (saving?.SELO_AUTO_ARCHIVE !== undefined ? saving.SELO_AUTO_ARCHIVE === "on" : settings.isAutoArchiveOn) ? "on" : "off";

// projects FR-26: « Branche cible » as the API takes it (the selo plugin's rule), so a refused name is said in French.
export const isBranchName = (name: string) => /^[\w][\w./-]*$/u.test(name) && !name.includes("..") && !name.endsWith(".lock") && !name.endsWith("/");

// projects FR-26: a choice being saved shows at once; any other save keeps the read one until the answer derives it.
export const shownChoiceOf = (settings: ProjectSettings, saving: ProjectChanges | undefined): ProjectChoice => saving?.choice ?? settings.choice;

// sessions-live FR-222: « Nouveau worktree » from « Worktree », the project's file over the user's, any value but
// « Toujours », an empty one included, reading as « Jamais » (BR-32: the session's env takes the project's key whatever
// its value); null while neither holds it, FR-49's last choice then holding.
export function worktreeDefaultOf(projectRaw: string | null, userRaw: string | null | undefined): boolean | null {
  const raw = projectRaw ?? userRaw ?? null;
  return raw === null ? null : raw === "always";
}

// app FR-13: the monitor runs only beside the CLI mode (`bug-monitor` BR-02), so its switch waits for the first one.
export const canChooseBugMonitor = (choices: SettingsChoices) => choices.isCliLaunch;

// sessions-live FR-60: off until the settings are read and say it is on.
export const isCliLaunchOn = (settings: SeloSettings | undefined) => settings?.seloOps.cliLaunch === true;

// sessions-live FR-60: why the « Nouvelle session » buttons are disabled, null while they are not. Settings read
// once win over a later failed read; a read that failed with none read yet means the API cannot be reached.
export function newSessionBlock(settings: SeloSettings | undefined, hasReadFailed: boolean): "cliOff" | "apiDown" | null {
  if (settings === undefined && hasReadFailed) return "apiDown";
  return isCliLaunchOn(settings) ? null : "cliOff";
}

// The model a preset gives a role.
export function presetModel(preset: string, role: Role, catalog: Catalog): string {
  const models = catalog.presets.find((p) => p.id === preset) ?? catalog.presets.find((p) => p.id === catalog.defaultPreset);
  return models?.models[role] ?? "";
}

// app FR-09: a role set by hand is « personnalisé », whatever its model, even its preset's one.
export function roleModel(choices: SettingsChoices, role: Role, catalog: Catalog): { model: string; isCustom: boolean } {
  const pinned = choices.roles[role];
  return pinned !== "" ? { model: pinned, isCustom: true } : { model: presetModel(choices.preset, role, catalog), isCustom: false };
}

// `settings` BR-18: « Archivées récentes » as typed, read as whole days from 0 to 365, null otherwise.
export function archivedDaysOf(typed: string): number | null {
  const days = /^\d{1,3}$/.test(typed.trim()) ? Number(typed.trim()) : NaN;
  return days <= 365 ? days : null;
}

// `settings` BR-19: « Seuil de quota » as typed, read as a whole percent from 1 to 100, null otherwise.
export function quotaThresholdOf(typed: string): number | null {
  const percent = /^\d{1,3}$/.test(typed.trim()) ? Number(typed.trim()) : NaN;
  return percent >= 1 && percent <= 100 ? percent : null;
}

// `settings` BR-03: only the settings whose choice moved; a default choice removes its key (null).
export function changesOf(initial: SettingsChoices, current: SettingsChoices, catalog: Catalog): SettingChanges {
  const changes: Record<string, string | null | SettingChanges["seloOps"]> = {};
  if (current.preset !== initial.preset) changes.SELO_MODELS = current.preset === catalog.defaultPreset ? null : current.preset;
  for (const role of catalog.roles) {
    if (current.roles[role] !== initial.roles[role]) changes[roleKey(role)] = current.roles[role] === "" ? null : current.roles[role];
    if (current.efforts[role] !== initial.efforts[role]) changes[effortKey(role)] = current.efforts[role] === "" ? null : current.efforts[role];
  }
  if (current.isRouting !== initial.isRouting) changes.SELO_ROUTING = current.isRouting ? "on" : null;
  if (current.isSingleCommit !== initial.isSingleCommit) changes.SELO_SINGLE_COMMIT = current.isSingleCommit ? "on" : null;
  // `settings` BR-03: a flow setting's default leaves `env`.
  for (const f of USER_FLOW) {
    const value = current.flow[f.key as UserFlowKey];
    if (value !== initial.flow[f.key as UserFlowKey]) changes[f.key] = value === f.fallback ? null : value;
  }
  // `settings` BR-38: the default leaves the file.
  if (current.outputStyle !== initial.outputStyle) changes.outputStyle = current.outputStyle === "default" ? null : current.outputStyle;
  // `settings` BR-05: kept by Selo Ops, not in `env`.
  const seloOps: NonNullable<SettingChanges["seloOps"]> = {};
  if (current.isCliLaunch !== initial.isCliLaunch) seloOps.cliLaunch = current.isCliLaunch;
  if (current.isBugMonitor !== initial.isBugMonitor) seloOps.bugMonitor = current.isBugMonitor;
  if (current.isAutoCleanup !== initial.isAutoCleanup) seloOps.autoCleanup = current.isAutoCleanup;
  if (current.sessionModel !== initial.sessionModel) seloOps.sessionModel = current.sessionModel;
  if (current.orchestratorModel !== initial.orchestratorModel) seloOps.orchestratorModel = current.orchestratorModel;
  if (current.ticketModel !== initial.ticketModel) seloOps.ticketModel = current.ticketModel;
  if (current.isPhone !== initial.isPhone) seloOps.phone = current.isPhone;
  // app FR-21: a path changed is saved trimmed; an emptied field removes it.
  for (const which of WHISPER_PATHS) {
    const path = current[which].trim();
    if (path !== initial[which].trim()) seloOps[which] = path === "" ? null : path;
  }
  // `settings` BR-13: the default is never written.
  if (current.switchShortcut !== initial.switchShortcut) seloOps.switchShortcut = current.switchShortcut === DEFAULT_SHORTCUT ? null : current.switchShortcut;
  if (current.dashboardShortcut !== initial.dashboardShortcut) seloOps.dashboardShortcut = current.dashboardShortcut === DEFAULT_DASHBOARD_SHORTCUT ? null : current.dashboardShortcut;
  // `settings` BR-17: sent whole once any of its choices moved.
  if (JSON.stringify(current.sounds) !== JSON.stringify(initial.sounds)) seloOps.sounds = current.sounds;
  // `settings` BR-36: as « Sons ».
  if (JSON.stringify(current.editor) !== JSON.stringify(initial.editor)) seloOps.editor = current.editor;
  // `settings` BR-37: sent only when changed, trimmed; an emptied field removes it.
  const vault = current.vault.trim();
  if (vault !== initial.vault.trim()) seloOps.vault = vault === "" ? null : vault;
  // `settings` BR-18: saved once it reads as whole days from 0 to 365, else left as it was.
  const days = archivedDaysOf(current.archivedDays);
  if (days !== null && days !== archivedDaysOf(initial.archivedDays)) seloOps.archivedDays = days;
  // `settings` BR-19: saved once it reads as a whole percent from 1 to 100, else left as it was.
  const threshold = quotaThresholdOf(current.quotaThreshold);
  if (threshold !== null && threshold !== quotaThresholdOf(initial.quotaThreshold)) seloOps.quotaThreshold = threshold;
  if (Object.keys(seloOps).length > 0) changes.seloOps = seloOps;
  return changes as SettingChanges;
}

export type PreviewMark = "add" | "change" | "same";

// app FR-10: the SELO_ keys `env` will hold once saved, in the window's order; a key left out is not in the file.
export function previewOf(values: SettingValues, changes: SettingChanges): { key: SettingKey; value: string; mark: PreviewMark }[] {
  return (Object.keys(values) as SettingKey[]).flatMap((key) => {
    const before = values[key];
    const after = key in changes ? (changes[key] ?? null) : before;
    if (after === null) return [];
    return [{ key, value: after, mark: before === null ? "add" : before === after ? "same" : "change" }];
  });
}

// What a preset sets, from the catalog: its models, each with the roles it runs, in the roles' order.
export function presetSummary(preset: string, catalog: Catalog): { model: string; roles: Role[] }[] {
  const groups: { model: string; roles: Role[] }[] = [];
  for (const role of catalog.roles) {
    const model = presetModel(preset, role, catalog);
    const group = groups.find((g) => g.model === model);
    if (group) group.roles.push(role);
    else groups.push({ model, roles: [role] });
  }
  return groups;
}
