import { AppError, ConflictError, ValidationError } from "../../shared/errors.js";
import { isFile } from "../../shared/files.js";
import type { RemoteService } from "../remote/remote.service.js";
import type { SettingsFile, SettingsRead } from "./settings.file.js";
import type { AppSettingsRepository } from "./settings.repository.js";
import { ARCHIVED_DAYS_KEY, archivedDaysOf, AUTO_CLEANUP_KEY, FORCE_FASTLANE_KEY, isAutoCleanupOf, MODELS, QUOTA_THRESHOLD_KEY, quotaThresholdOf, SOUNDS_KEY, soundsOf, TICKET_MODEL_KEY, ticketModelOf } from "./settings.models.js";
import {
  DEFAULT_PRESET,
  LEGACY_KEYS,
  type Levels,
  MODES,
  PRESETS,
  type ProjectSettingChanges,
  type ProjectSettings,
  QUESTIONS,
  ROLES,
  SETTING_KEYS,
  type SeloSettings,
  type SettingChanges,
  type SettingValues,
} from "./settings.schema.js";

const CATALOG: SeloSettings["catalog"] = {
  defaultPreset: DEFAULT_PRESET,
  presets: Object.entries(PRESETS).map(([id, models]) => ({ id, models })),
  roles: [...ROLES],
  models: [...MODELS],
};

export interface SettingsService {
  read(): Promise<SeloSettings>;
  save(changes: SettingChanges): Promise<SeloSettings>;
  // Without the git check (`settings` BR-10): the effective values only.
  readProject(projectId: string): ProjectSettings;
  showProject(projectId: string): Promise<ProjectSettings>;
  saveProject(projectId: string, changes: ProjectSettingChanges): Promise<ProjectSettings>;
}

type Env = Record<string, unknown>;
const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));
const envOf = (read: SettingsRead) => (read.state === "ok" ? (read.root.env as Env | undefined) : undefined);
// `settings` BR-02: as the file holds them, a value of another type shown as JSON.
const valueOf = (v: unknown) => (v === undefined ? null : typeof v === "string" ? v : JSON.stringify(v));
const levelOf = <T extends string>(known: readonly T[], v: unknown): T | null => (known.find((k) => k === v) ?? null);

// `settings` BR-09: while the user file holds no SELO_MODE (SELO_QUESTIONS), the old keys stand for it; the old keys dropped.
function withDerived(env: Env = {}): Env {
  const rest = Object.fromEntries(Object.entries(env).filter(([key]) => !(LEGACY_KEYS as readonly string[]).includes(key)));
  const mode = env.SELO_MODE ?? (env.SELO_LAND === "auto" ? "auto" : env.SELO_COMMIT === "auto" ? "supervised" : undefined);
  const questions = env.SELO_QUESTIONS ?? (env.SELO_PILOT === "auto" ? "none" : undefined);
  return { ...rest, ...(mode === undefined ? {} : { SELO_MODE: mode }), ...(questions === undefined ? {} : { SELO_QUESTIONS: questions }) };
}

// `settings` BR-02: an unknown value reads as the default.
const levelsOf = (env: Env | undefined): Levels => ({ mode: levelOf(MODES, env?.SELO_MODE) ?? "manual", questions: levelOf(QUESTIONS, env?.SELO_QUESTIONS) ?? "all" });

export function createSettingsService({
  file,
  projectFile,
  isProjectFileIgnored,
  appSettings,
  remote,
}: {
  file: SettingsFile;
  projectFile: (projectId: string) => SettingsFile;
  // `settings` BR-10: whether git ignores the project's file, null when it cannot say.
  isProjectFileIgnored: (projectId: string) => Promise<boolean | null>;
  appSettings: AppSettingsRepository;
  remote: RemoteService;
}): SettingsService {
  // A file that cannot be read at all (rights, a folder): its OS error, not a bare 500; a refusal keeps its own code.
  const readOf = (target: SettingsFile) => {
    try {
      return target.read();
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(500, "settings_read_failed", `The settings file could not be read: ${messageOf(err)}`);
    }
  };
  const readFile = () => readOf(file);
  const toSettings = async (read: SettingsRead): Promise<SeloSettings> => {
    const env = withDerived(envOf(read));
    const values = Object.fromEntries(SETTING_KEYS.map((key) => [key, valueOf(env[key])])) as SettingValues;
    const seloOps = {
      cliLaunch: await appSettings.isCliLaunch(),
      bugMonitor: await appSettings.isBugMonitor(),
      phone: remote.read().phone,
      ...(await appSettings.whisperPaths()),
      sessionModel: await appSettings.sessionModel(),
      orchestratorModel: await appSettings.orchestratorModel(),
      switchShortcut: await appSettings.shortcut("switchShortcut"),
      dashboardShortcut: await appSettings.shortcut("dashboardShortcut"),
      ticketModel: ticketModelOf(await appSettings.read(TICKET_MODEL_KEY)),
      forceFastlane: (await appSettings.read(FORCE_FASTLANE_KEY)) === true,
      autoCleanup: isAutoCleanupOf(await appSettings.read(AUTO_CLEANUP_KEY)),
      sounds: soundsOf(await appSettings.read(SOUNDS_KEY)),
      archivedDays: archivedDaysOf(await appSettings.read(ARCHIVED_DAYS_KEY)),
      quotaThreshold: quotaThresholdOf(await appSettings.read(QUOTA_THRESHOLD_KEY)),
    };
    // `settings` BR-11: read only, never written.
    const model = read.state === "ok" ? read.root.model : undefined;
    const claudeCodeModel = typeof model === "string" ? model : null;
    return { path: file.path, state: read.state, error: read.state === "unreadable" ? read.error : null, values, catalog: CATALOG, seloOps, claudeCodeModel };
  };

  // `settings` BR-03 and BR-04: the file read again, only the changed keys of `env` touched, the rest left as it is;
  // `prepare` gives the `env` the changes apply to.
  const writeEnv = (target: SettingsFile, changes: Record<string, string | null | undefined>, prepare: (env: Env) => Env = (env) => env): SettingsRead => {
    const current = readOf(target);
    // No SELO_ key changed: the file is not even checked, so that Selo Ops' own settings save beside an unreadable one.
    if (Object.values(changes).every((v) => v === undefined)) return current;
    if (current.state === "unreadable") throw new ConflictError("settings_unreadable", "The settings file is unreadable: fix it, then read it again");
    const root = current.state === "ok" ? current.root : {};
    // Spread keeps each key's place: a changed key stays where it was, a new one goes last.
    const env = prepare({ ...(root.env as Env | undefined) });
    // What the file already holds is no change: nothing to write, not even a re-indented file.
    const changed = Object.entries(changes).filter(([key, v]) => v !== undefined && v !== (env[key] ?? null));
    if (changed.length === 0) return current;
    for (const [key, value] of changed) {
      if (value === null) delete env[key];
      else env[key] = value;
    }
    try {
      target.write({ ...root, env });
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(500, "settings_write_failed", `The settings file could not be written: ${messageOf(err)}`);
    }
    return readOf(target);
  };

  // `settings` BR-08: the project's known value, else the user file's, else the default; an unknown one reads as « Hérité ».
  const toProject = (target: SettingsFile, read: SettingsRead): ProjectSettings => {
    const env = envOf(read);
    const inherited = levelsOf(withDerived(envOf(readFile())));
    return {
      path: target.path,
      state: read.state,
      error: read.state === "unreadable" ? read.error : null,
      values: { SELO_MODE: valueOf(env?.SELO_MODE), SELO_QUESTIONS: valueOf(env?.SELO_QUESTIONS) },
      inherited,
      effective: { mode: levelOf(MODES, env?.SELO_MODE) ?? inherited.mode, questions: levelOf(QUESTIONS, env?.SELO_QUESTIONS) ?? inherited.questions },
      warning: null,
    };
  };

  // `settings` BR-10: a project file that exists and that git does not ignore is said, as long as it lasts.
  const withWarning = async (projectId: string, project: ProjectSettings): Promise<ProjectSettings> =>
    project.state !== "missing" && (await isProjectFileIgnored(projectId)) === false ? { ...project, warning: "not_ignored" } : project;
  const readProject = (projectId: string) => {
    const target = projectFile(projectId);
    return toProject(target, readOf(target));
  };

  return {
    read: () => toSettings(readFile()),
    readProject,
    showProject: (projectId) => withWarning(projectId, readProject(projectId)),
    saveProject: (projectId, changes) => {
      const target = projectFile(projectId);
      return withWarning(projectId, toProject(target, writeEnv(target, changes)));
    },
    // `settings` BR-05: Selo Ops' own settings once the file is written, so that a failed write saves nothing.
    save: async ({ seloOps, ...changes }) => {
      // `settings` BR-07: a path to no file refuses the whole save, before the file is written.
      const paths = (["whisperProgram", "whisperModel"] as const).flatMap((which) => {
        const path = seloOps?.[which];
        return path === undefined ? [] : [{ which, path }];
      });
      const missing = paths.filter(({ path }) => path !== null && !isFile(path));
      if (missing.length > 0) throw new ValidationError(Object.fromEntries(missing.map(({ which, path }) => [`body.seloOps.${which}`, [`File not found: ${String(path)}`]])));
      const read = writeEnv(file, changes, withDerived);
      if (seloOps?.phone !== undefined) remote.save({ phone: seloOps.phone });
      if (seloOps?.cliLaunch !== undefined) await appSettings.setCliLaunch(seloOps.cliLaunch);
      if (seloOps?.bugMonitor !== undefined) await appSettings.setBugMonitor(seloOps.bugMonitor);
      for (const { which, path } of paths) await appSettings.setWhisperPath(which, path);
      if (seloOps?.sessionModel !== undefined) await appSettings.setSessionModel(seloOps.sessionModel);
      if (seloOps?.orchestratorModel !== undefined) await appSettings.setOrchestratorModel(seloOps.orchestratorModel);
      if (seloOps?.switchShortcut !== undefined) await appSettings.setShortcut("switchShortcut", seloOps.switchShortcut);
      if (seloOps?.dashboardShortcut !== undefined) await appSettings.setShortcut("dashboardShortcut", seloOps.dashboardShortcut);
      if (seloOps?.ticketModel !== undefined) await appSettings.write(TICKET_MODEL_KEY, seloOps.ticketModel);
      if (seloOps?.forceFastlane !== undefined) await appSettings.write(FORCE_FASTLANE_KEY, seloOps.forceFastlane);
      if (seloOps?.autoCleanup !== undefined) await appSettings.write(AUTO_CLEANUP_KEY, seloOps.autoCleanup);
      if (seloOps?.sounds !== undefined) await appSettings.write(SOUNDS_KEY, seloOps.sounds);
      if (seloOps?.archivedDays !== undefined) await appSettings.write(ARCHIVED_DAYS_KEY, seloOps.archivedDays);
      if (seloOps?.quotaThreshold !== undefined) await appSettings.write(QUOTA_THRESHOLD_KEY, seloOps.quotaThreshold);
      return toSettings(read);
    },
  };
}
