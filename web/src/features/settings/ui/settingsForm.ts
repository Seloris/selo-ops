import type { components } from "../../../api/schema.d.ts";
import type { AgentModel, LaunchModel } from "./launchModels.ts";
import { DEFAULT_DASHBOARD_SHORTCUT, DEFAULT_SHORTCUT, shortcutOf } from "./shortcut.ts";

export type SeloSettings = components["schemas"]["SeloSettings"];
export type SettingValues = SeloSettings["values"];
export type SettingChanges = components["schemas"]["SeloSettingChanges"];
export type SettingKey = keyof SettingValues;
export type Catalog = SeloSettings["catalog"];
export type Role = Catalog["roles"][number];

export type SeloOpsSettings = SeloSettings["seloOps"];

// `settings` BR-02: the approvals and the questions during the work, in the order the choices show them.
type Levels = components["schemas"]["ProjectSeloSettings"]["effective"];
export type Mode = Levels["mode"];
export type Questions = Levels["questions"];
export const MODES: Mode[] = ["manual", "supervised", "auto"];
export const QUESTIONS: Questions[] = ["none", "unforeseen", "business", "all"];

// The window's choices: the preset, each role's model ("" follows the preset), routing, one commit per work, the mode and questions, then Selo Ops' own.
export interface SettingsChoices {
  preset: string;
  roles: Record<Role, string>;
  isRouting: boolean;
  isSingleCommit: boolean;
  mode: Mode;
  questions: Questions;
  // app FR-13: « Lancer les sessions en CLI » (`settings` BR-05).
  isCliLaunch: boolean;
  // app FR-13: « Moniteur de bugs : écoute des sessions » (`bug-monitor` BR-03).
  isBugMonitor: boolean;
  // app FR-13: « Forcer pilot en fastlane » (`settings` BR-15).
  isFastlaneForced: boolean;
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

export const roleKey = (role: Role) => `SELO_MODEL_${role.toUpperCase()}` as SettingKey;

// As the selo plugin reads a value: trimmed, empty as absent.
const set = (v: string | null) => (v !== null && v.trim() !== "" ? v.trim() : null);

// `settings` BR-02: an unknown mode or questions value reads as its default.
export const modeOf = (value: string | null): Mode => MODES.find((m) => m === set(value)) ?? "manual";
export const questionsOf = (value: string | null): Questions => QUESTIONS.find((q) => q === set(value)) ?? "all";

// `settings` BR-02: an unknown preset reads as the default one.
export function presetOf(value: string | null, catalog: Catalog): string {
  const preset = set(value);
  return preset !== null && catalog.presets.some((p) => p.id === preset) ? preset : catalog.defaultPreset;
}

export function choicesOf(values: SettingValues, catalog: Catalog, seloOps: SeloOpsSettings): SettingsChoices {
  return {
    preset: presetOf(values.SELO_MODELS, catalog),
    roles: Object.fromEntries(catalog.roles.map((role) => [role, set(values[roleKey(role)]) ?? ""])) as Record<Role, string>,
    isRouting: values.SELO_ROUTING === "on",
    isSingleCommit: values.SELO_SINGLE_COMMIT === "on",
    mode: modeOf(values.SELO_MODE),
    questions: questionsOf(values.SELO_QUESTIONS),
    isCliLaunch: seloOps.cliLaunch,
    isBugMonitor: seloOps.bugMonitor,
    isFastlaneForced: seloOps.forceFastlane,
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
    archivedDays: String(seloOps.archivedDays),
    quotaThreshold: String(seloOps.quotaThreshold),
  };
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
  }
  if (current.isRouting !== initial.isRouting) changes.SELO_ROUTING = current.isRouting ? "on" : null;
  if (current.isSingleCommit !== initial.isSingleCommit) changes.SELO_SINGLE_COMMIT = current.isSingleCommit ? "on" : null;
  // `settings` BR-03: « Manuel » and « Toutes » leave `env`.
  if (current.mode !== initial.mode) changes.SELO_MODE = current.mode === "manual" ? null : current.mode;
  if (current.questions !== initial.questions) changes.SELO_QUESTIONS = current.questions === "all" ? null : current.questions;
  // `settings` BR-05: kept by Selo Ops, not in `env`.
  const seloOps: NonNullable<SettingChanges["seloOps"]> = {};
  if (current.isCliLaunch !== initial.isCliLaunch) seloOps.cliLaunch = current.isCliLaunch;
  if (current.isBugMonitor !== initial.isBugMonitor) seloOps.bugMonitor = current.isBugMonitor;
  if (current.isFastlaneForced !== initial.isFastlaneForced) seloOps.forceFastlane = current.isFastlaneForced;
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
