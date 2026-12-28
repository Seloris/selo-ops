import { AppError, BusinessRuleError, ConflictError, ValidationError } from "../../shared/errors.js";
import { isFile } from "../../shared/files.js";
import { automergeProjectsOf, clearAutomerge } from "../projects/projects.automerge.js";
import type { VaultService } from "../life/life.vault.js";
import type { UnderTest } from "../projects/projects.testqueue.js";
import type { RemoteService } from "../remote/remote.service.js";
import { isOlder } from "../servers/servers.runner.js";
import type { SettingsFile, SettingsRead } from "./settings.file.js";
import type { AppSettingsRepository } from "./settings.repository.js";
import { ARCHIVED_DAYS_KEY, archivedDaysOf, AUTO_CLEANUP_KEY, EDITOR_KEY, editorOf, EFFORTS, isAutoCleanupOf, MODELS, QUOTA_THRESHOLD_KEY, quotaThresholdOf, SOUNDS_KEY, soundsOf, TICKET_MODEL_KEY, ticketModelOf } from "./settings.models.js";
import {
  CHOICE_IDS,
  DEFAULT_PRESET,
  FLOW_KEYS,
  FLOW_LEVELS,
  type FlowLevels,
  isBranchName,
  LEGACY_KEYS,
  MODES,
  PRESETS,
  type ProjectSettingChanges,
  type ProjectSettings,
  REVIEW_CHOICES,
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
  efforts: [...EFFORTS],
};

export interface SettingsService {
  read(): Promise<SeloSettings>;
  save(changes: SettingChanges): Promise<SeloSettings>;
  // Without the git check (`settings` BR-10): the effective values only.
  readProject(projectId: string): Promise<ProjectSettings>;
  showProject(projectId: string): Promise<ProjectSettings>;
  // `settings` BR-35: whether Selo Ops lands the project's « Prêt » entries by itself.
  isAutoLanding(projectId: string): Promise<boolean>;
  // `settings` BR-41: a file that cannot be read reads off.
  isTestQueueOn(projectId: string): boolean;
  // `project` BR-56: the same, a file that cannot be read said, so that no merge is started on a guess.
  testQueueOf(projectId: string): "on" | "off" | "unreadable";
  // `settings` BR-42: a file that cannot be read reads off.
  isAutoArchiveOn(projectId: string): boolean;
  saveProject(projectId: string, changes: ProjectSettingChanges): Promise<ProjectSettings>;
}

type Env = Record<string, unknown>;
// `settings` BR-41: the first selo-flow whose `landing.mjs` frees a worktree and puts the main checkout on its branch.
export const MIN_TEST_QUEUE_PLUGIN = "3.28.0";
const isTestQueueIn = (read: SettingsRead) => envOf(read)?.SELO_TEST_QUEUE === "on";
const isAutoArchiveIn = (read: SettingsRead) => envOf(read)?.SELO_AUTO_ARCHIVE === "on";
const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));
const envOf = (read: SettingsRead) => (read.state === "ok" ? (read.root.env as Env | undefined) : undefined);
// `settings` BR-02: as the file holds them, a value of another type shown as JSON.
const valueOf = (v: unknown) => (v === undefined ? null : typeof v === "string" ? v : JSON.stringify(v));
// `settings` BR-38: beside `env`, not in it; a null key reads as absent.
const outputStyleOf = (read: SettingsRead) => (read.state === "ok" ? valueOf(read.root.outputStyle ?? undefined) : null);
const levelOf = <T extends string>(known: readonly T[], v: unknown): T | null => (known.find((k) => k === v) ?? null);
// As the plugin reads a key: absent or empty is unset.
const isSet = (v: unknown) => v !== undefined && v !== null && v !== "";
// `settings` BR-33: the approvals SELO_MODE stood for, an unknown one read as « Manuel »; BR-09: the old keys for it.
const modeOf = (env: Env) => levelOf(MODES, isSet(env.SELO_MODE) ? env.SELO_MODE : env.SELO_LAND === "auto" ? "auto" : env.SELO_COMMIT === "auto" ? "supervised" : "manual") ?? "manual";
const commitsOf = (mode: (typeof MODES)[number]) => (mode === "manual" ? "ask" : "auto");
// `settings` BR-33, BR-35: SELO_MODE never stands for « Merge » here: whatever its value, Selo Ops does not land by itself
// on it, so « Merge » reads « Je le lance » (what really happens), and a save never writes SELO_MERGE auto from it.

// `settings` BR-09, BR-33: while the user file holds no SELO_QUESTIONS, SELO_COMMITS, SELO_MERGE, SELO_MODE and the old
// keys stand for them when not the default; SELO_MODE and the old keys dropped.
function withDerived(env: Env = {}): Env {
  const rest = Object.fromEntries(Object.entries(env).filter(([key]) => key !== "SELO_MODE" && !(LEGACY_KEYS as readonly string[]).includes(key)));
  const mode = modeOf(env);
  const derived: Env = {
    SELO_QUESTIONS: isSet(env.SELO_QUESTIONS) ? env.SELO_QUESTIONS : env.SELO_PILOT === "auto" ? "none" : undefined,
    SELO_COMMITS: isSet(env.SELO_COMMITS) ? env.SELO_COMMITS : mode === "manual" ? undefined : commitsOf(mode),
    SELO_MERGE: isSet(env.SELO_MERGE) ? env.SELO_MERGE : undefined,
  };
  for (const [key, value] of Object.entries(derived)) {
    if (value === undefined) delete rest[key];
    else rest[key] = value;
  }
  return rest;
}

// `settings` BR-32: what the selo plugin's scripts/settings.mjs reads from an env, each absent, empty or unknown value
// as its default, SELO_COMMITS falling back to SELO_MODE (BR-33; SELO_MERGE not: above). Keep in step with it.
export function flowLevelsOf(env: Env = {}): FlowLevels {
  const mode = modeOf(env);
  const pick = <K extends keyof typeof FLOW_LEVELS>(key: K, unset: (typeof FLOW_LEVELS)[K][number] = FLOW_LEVELS[key][0]): (typeof FLOW_LEVELS)[K][number] => {
    const levels: readonly (typeof FLOW_LEVELS)[K][number][] = FLOW_LEVELS[key];
    return isSet(env[key]) ? (levelOf(levels, env[key]) ?? levels[0] ?? unset) : unset;
  };
  const target = typeof env.SELO_TARGET === "string" ? env.SELO_TARGET.trim() : "";
  return {
    SELO_QUESTIONS: pick("SELO_QUESTIONS", env.SELO_PILOT === "auto" ? "none" : "all"),
    SELO_COMMITS: pick("SELO_COMMITS", commitsOf(mode)),
    // The plugin reads `on`, anything else as off.
    SELO_SINGLE_COMMIT: env.SELO_SINGLE_COMMIT === "on" ? "on" : "off",
    SELO_COMMIT_MESSAGE: pick("SELO_COMMIT_MESSAGE"),
    SELO_WORKTREE: pick("SELO_WORKTREE"),
    SELO_REVIEW: pick("SELO_REVIEW"),
    SELO_CODE_REVIEW: pick("SELO_CODE_REVIEW"),
    SELO_MERGE: pick("SELO_MERGE"),
    SELO_TARGET: isBranchName(target) ? target : null,
    SELO_REFLECTION: pick("SELO_REFLECTION"),
  };
}

// `settings` BR-34: « Revue », the choice whose « Relecture du code » this is, « Personnalisé » for any other.
export function choiceOf(levels: FlowLevels): ProjectSettings["choice"] {
  return CHOICE_IDS.find((id) => REVIEW_CHOICES[id] === levels.SELO_CODE_REVIEW) ?? "custom";
}

// `settings` BR-33: a project's env with what its SELO_MODE stood for, per file (the keys the project's file does not
// hold, whatever the user file holds: a user save converting the user's SELO_MODE must not override the project's), and
// its former « Merge automatique » for SELO_MERGE while neither file holds it; its SELO_MODE dropped; a value of the
// project's own written even when the default. Keep in step with the plugin's scripts/settings.mjs.
function projectWithDerived(env: Env, userEnv: Env, isAutomerge: boolean): Env {
  const { SELO_MODE: projectMode, ...rest } = env;
  const mode = isSet(projectMode) ? modeOf({ SELO_MODE: projectMode }) : null;
  if (!isSet(env.SELO_COMMITS) && mode !== null) rest.SELO_COMMITS = commitsOf(mode);
  if (!isSet(env.SELO_MERGE)) {
    if (isAutomerge && !isSet(userEnv.SELO_MERGE)) rest.SELO_MERGE = "auto";
    else if (mode !== null) rest.SELO_MERGE = "ask";
  }
  return rest;
}

// `settings` BR-35: whether Selo Ops lands by itself: an explicit SELO_MERGE auto (the project's file first, then the
// user's) or the former « Merge automatique »; a SELO_MODE auto alone never (it only skips the yes).
function isAutoLandingOf(env: Env, userEnv: Env, isAutomerge: boolean): boolean {
  if (isSet(env.SELO_MERGE)) return env.SELO_MERGE === "auto";
  if (isAutomerge && !isSet(userEnv.SELO_MERGE)) return true;
  if (isSet(env.SELO_MODE)) return false;
  return userEnv.SELO_MERGE === "auto";
}

export function createSettingsService({
  file,
  projectFile,
  isProjectFileIgnored,
  installedPlugin,
  underTest,
  appSettings,
  remote,
  vault,
}: {
  file: SettingsFile;
  projectFile: (projectId: string) => SettingsFile;
  // `settings` BR-10: whether git ignores the project's file, null when it cannot say.
  isProjectFileIgnored: (projectId: string) => Promise<boolean | null>;
  // `settings` BR-41: the selo-flow version a session of the project's checkout loads, null when none is installed.
  installedPlugin: (projectId: string) => string | null;
  underTest: UnderTest;
  appSettings: AppSettingsRepository;
  remote: RemoteService;
  // `settings` BR-37: « Coffre », checked and laid out by LifeOS's vault.
  vault: Pick<VaultService, "folder" | "isFolder" | "refusalOf" | "setFolder">;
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
      autoCleanup: isAutoCleanupOf(await appSettings.read(AUTO_CLEANUP_KEY)),
      sounds: soundsOf(await appSettings.read(SOUNDS_KEY)),
      editor: editorOf(await appSettings.read(EDITOR_KEY)),
      archivedDays: archivedDaysOf(await appSettings.read(ARCHIVED_DAYS_KEY)),
      quotaThreshold: quotaThresholdOf(await appSettings.read(QUOTA_THRESHOLD_KEY)),
      vault: await vault.folder(),
    };
    // `settings` BR-11: read only, never written.
    const model = read.state === "ok" ? read.root.model : undefined;
    const claudeCodeModel = typeof model === "string" ? model : null;
    return { path: file.path, state: read.state, error: read.state === "unreadable" ? read.error : null, values, catalog: CATALOG, seloOps, claudeCodeModel, outputStyle: outputStyleOf(read) };
  };

  // `settings` BR-03 and BR-04: the file read again, only the changed keys of `env` and a changed
  // `outputStyle` (BR-38) touched, the rest left as it is; `prepare` gives the `env` the changes apply to.
  const writeChanges = (target: SettingsFile, { outputStyle, ...changes }: Record<string, string | null | undefined>, prepare: (env: Env) => Env = (env) => env): SettingsRead => {
    const current = readOf(target);
    // Nothing of the file changed: it is not even checked, so that Selo Ops' own settings save beside an unreadable one.
    if (outputStyle === undefined && Object.values(changes).every((v) => v === undefined)) return current;
    if (current.state === "unreadable") throw new ConflictError("settings_unreadable", "The settings file is unreadable: fix it, then read it again");
    const root = current.state === "ok" ? current.root : {};
    // Spread keeps each key's place: a changed key stays where it was, a new one goes last.
    const held = { ...(root.env as Env | undefined) };
    const env = prepare({ ...held });
    // What the file already holds is no change: nothing to write, not even a re-indented file; what `prepare` converted is.
    const changed = Object.entries(changes).filter(([key, v]) => v !== undefined && v !== (env[key] ?? null));
    const isEnvChanged = changed.length > 0 || JSON.stringify(env) !== JSON.stringify(held);
    // Removing takes a key held as null too.
    const isStyleChanged = outputStyle !== undefined && (outputStyle ?? undefined) !== root.outputStyle;
    if (!isEnvChanged && !isStyleChanged) return current;
    for (const [key, value] of changed) {
      if (value === null) delete env[key];
      else env[key] = value;
    }
    const next: Record<string, unknown> = isEnvChanged ? { ...root, env } : { ...root };
    if (isStyleChanged) {
      if (outputStyle === null) delete next.outputStyle;
      else next.outputStyle = outputStyle;
    }
    try {
      target.write(next);
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(500, "settings_write_failed", `The settings file could not be written: ${messageOf(err)}`);
    }
    return readOf(target);
  };

  // `settings` BR-08, BR-32: the project's file laid over the user file, as Claude Code gives a session their env; an
  // unknown value of the project's reads as its default, as the plugin reads it.
  const toProject = (projectId: string, target: SettingsFile, read: SettingsRead, isAutomerge: boolean): ProjectSettings => {
    const user = readFile();
    const userEnv = envOf(user) ?? {};
    const env = projectWithDerived(envOf(read) ?? {}, userEnv, isAutomerge);
    const effective = flowLevelsOf({ ...userEnv, ...env });
    return {
      path: target.path,
      state: read.state,
      error: read.state === "unreadable" ? read.error : null,
      values: Object.fromEntries([...FLOW_KEYS, "SELO_TARGET"].map((key) => [key, valueOf(env[key])])) as ProjectSettings["values"],
      inherited: flowLevelsOf(userEnv),
      effective,
      outputStyle: { value: outputStyleOf(read), inherited: outputStyleOf(user) || "default" },
      isTestQueueOn: isTestQueueIn(read),
      isAutoArchiveOn: isAutoArchiveIn(read),
      choice: choiceOf(effective),
      warning: null,
    };
  };
  // `settings` BR-41: a value already held is no change, never refused.
  const assertTestQueue = async (projectId: string, wanted: "on" | null | undefined): Promise<void> => {
    if (wanted === undefined || (wanted === "on") === isTestQueueIn(readOf(projectFile(projectId)))) return;
    if (wanted === null) {
      const tested = await underTest(projectId);
      if (tested !== null) throw new ConflictError("branch_under_test", tested.branch);
      return;
    }
    const version = installedPlugin(projectId);
    if (version === null) throw new BusinessRuleError("plugin_missing", "selo-flow is not installed for the project");
    if (isOlder(version, MIN_TEST_QUEUE_PLUGIN)) throw new BusinessRuleError("plugin_too_old", `selo-flow ${version} is installed; « File de test » needs ${MIN_TEST_QUEUE_PLUGIN} or later`);
  };
  const testQueueOf = (projectId: string): "on" | "off" | "unreadable" => {
    try {
      const read = projectFile(projectId).read();
      return read.state === "unreadable" ? "unreadable" : isTestQueueIn(read) ? "on" : "off";
    } catch {
      return "unreadable";
    }
  };
  const isAutomergeOf = async (projectId: string) => (await automergeProjectsOf(appSettings)).includes(projectId);

  // `settings` BR-10: a project file that exists and that git does not ignore is said, as long as it lasts.
  const withWarning = async (projectId: string, project: ProjectSettings): Promise<ProjectSettings> =>
    project.state !== "missing" && (await isProjectFileIgnored(projectId)) === false ? { ...project, warning: "not_ignored" } : project;
  const readProject = async (projectId: string) => {
    const target = projectFile(projectId);
    return toProject(projectId, target, readOf(target), await isAutomergeOf(projectId));
  };

  return {
    read: () => toSettings(readFile()),
    readProject,
    showProject: async (projectId) => withWarning(projectId, await readProject(projectId)),
    // Fails closed: a file that cannot be read and could decide never makes Selo Ops land.
    isAutoLanding: async (projectId) => {
      const project = readOf(projectFile(projectId));
      if (project.state === "unreadable") return false;
      const env = envOf(project) ?? {};
      const user = readFile();
      if (!isSet(env.SELO_MERGE) && user.state === "unreadable") return false;
      return isAutoLandingOf(env, envOf(user) ?? {}, await isAutomergeOf(projectId));
    },
    isTestQueueOn: (projectId) => testQueueOf(projectId) === "on",
    testQueueOf,
    isAutoArchiveOn: (projectId) => {
      try {
        return isAutoArchiveIn(projectFile(projectId).read());
      } catch {
        return false;
      }
    },
    // `settings` BR-33, BR-34: a choice's « Relecture du code » first, the keys given over it; SELO_MODE and the former « Merge
    // automatique » converted on the save that writes the file, the latter cleared by any save not refused (« Hérité »
    // included: the person's choice).
    saveProject: async (projectId, { choice, ...keys }) => {
      const target = projectFile(projectId);
      const isAutomerge = await isAutomergeOf(projectId);
      await assertTestQueue(projectId, keys.SELO_TEST_QUEUE);
      const userEnv = envOf(readFile()) ?? {};
      const changes = { ...(choice === undefined ? {} : { SELO_CODE_REVIEW: REVIEW_CHOICES[choice] }), ...keys };
      const read = writeChanges(target, changes, (env) => projectWithDerived(env, userEnv, isAutomerge));
      const isCleared = isAutomerge && Object.values(changes).some((v) => v !== undefined);
      if (isCleared) await clearAutomerge(appSettings, projectId);
      return withWarning(projectId, toProject(projectId, target, read, isAutomerge && !isCleared));
    },
    // `settings` BR-05: Selo Ops' own settings once the file is written, so that a failed write saves nothing.
    save: async ({ seloOps, ...changes }) => {
      // `settings` BR-07: a path to no file refuses the whole save, before the file is written.
      const paths = (["whisperProgram", "whisperModel"] as const).flatMap((which) => {
        const path = seloOps?.[which];
        return path === undefined ? [] : [{ which, path }];
      });
      const missing = paths.filter(({ path }) => path !== null && !isFile(path));
      // `settings` BR-37: a folder refused with its reason, nothing written; the folder already set, however written, is no
      // change (the demo's has no `origin`).
      const vaultPath = seloOps?.vault;
      const isVaultChange = vaultPath !== undefined && !(await vault.isFolder(vaultPath));
      const vaultRefusal = isVaultChange && vaultPath !== null ? await vault.refusalOf(vaultPath) : null;
      if (missing.length > 0 || vaultRefusal !== null) {
        throw new ValidationError({
          ...Object.fromEntries(missing.map(({ which, path }) => [`body.seloOps.${which}`, [`File not found: ${String(path)}`]])),
          ...(vaultRefusal === null ? {} : { "body.seloOps.vault": [vaultRefusal] }),
        });
      }
      const read = writeChanges(file, changes, withDerived);
      if (seloOps?.phone !== undefined) remote.save({ phone: seloOps.phone });
      if (seloOps?.cliLaunch !== undefined) await appSettings.setCliLaunch(seloOps.cliLaunch);
      if (seloOps?.bugMonitor !== undefined) await appSettings.setBugMonitor(seloOps.bugMonitor);
      for (const { which, path } of paths) await appSettings.setWhisperPath(which, path);
      if (seloOps?.sessionModel !== undefined) await appSettings.setSessionModel(seloOps.sessionModel);
      if (seloOps?.orchestratorModel !== undefined) await appSettings.setOrchestratorModel(seloOps.orchestratorModel);
      if (seloOps?.switchShortcut !== undefined) await appSettings.setShortcut("switchShortcut", seloOps.switchShortcut);
      if (seloOps?.dashboardShortcut !== undefined) await appSettings.setShortcut("dashboardShortcut", seloOps.dashboardShortcut);
      if (seloOps?.ticketModel !== undefined) await appSettings.write(TICKET_MODEL_KEY, seloOps.ticketModel);
      if (seloOps?.autoCleanup !== undefined) await appSettings.write(AUTO_CLEANUP_KEY, seloOps.autoCleanup);
      if (seloOps?.sounds !== undefined) await appSettings.write(SOUNDS_KEY, seloOps.sounds);
      if (seloOps?.editor !== undefined) await appSettings.write(EDITOR_KEY, seloOps.editor);
      if (seloOps?.archivedDays !== undefined) await appSettings.write(ARCHIVED_DAYS_KEY, seloOps.archivedDays);
      if (seloOps?.quotaThreshold !== undefined) await appSettings.write(QUOTA_THRESHOLD_KEY, seloOps.quotaThreshold);
      if (isVaultChange) await vault.setFolder(vaultPath);
      return toSettings(read);
    },
  };
}
