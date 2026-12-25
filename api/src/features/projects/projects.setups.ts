import { stat } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { Clock } from "../../shared/clock.js";
import { BusinessRuleError, ConflictError, NotFoundError } from "../../shared/errors.js";
import type { LaunchedSession } from "../launches/launches.schema.js";
import type { LaunchService } from "../launches/launches.service.js";
import type { PrerequisiteService } from "../prerequisites/prerequisites.service.js";
import { isBugEventSession } from "../sessions/sessions.bugmonitor.js";
import { devAgentsByProjectOf } from "../sessions/sessions.devagents.js";
import type { GitDiffReader } from "../sessions/sessions.git.js";
import { messageOf, storeOf } from "../sessions/sessions.orchestrators.js";
import type { Session, SessionsResponse } from "../sessions/sessions.schema.js";
import type { SessionService } from "../sessions/sessions.service.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import { isDetached, seloHome } from "./projects.home.js";
import { MANIFEST_FILE } from "./projects.manifest.js";
import { createDiskProbe } from "./projects.probe.js";
import type { AddProject, ProjectSetup, ResumedProjectSetup, ResumeProjectSetup, SetupState, SetupStep } from "./projects.schema.js";
import { pathKey } from "./projects.landings.js";
import { keyOf, type ProjectService } from "./projects.service.js";

const SETUP_COMMAND = "/selo-flow:setup";
const DETACHED_SETUP_COMMAND = "/selo-flow:setup detached";
export const setupCommandOf = (mode: AddProject["mode"]) => (mode === "detached" ? DETACHED_SETUP_COMMAND : SETUP_COMMAND);

const RESUME_PROMPT = "Le setup selo de ce dossier s'est arrêté avant la fin. Reprends-le là où il en était ; les réponses déjà données restent valables.";

// shortcut: a session just started that nothing lists yet counts as starting this long; past it, the setup reads « Arrêté ».
const UNSEEN_START_MS = 60_000;

const KEY = "projectSetups";
const followSchema = z.object({
  folder: z.string(),
  kind: z.enum(["setup", "rescanned"]),
  mode: z.enum(["attached", "detached"]),
  // The setup's session, null while none started or when Claude Code did not name it.
  sessionId: z.string().nullable(),
  isStarted: z.boolean(),
  startedAt: z.iso.datetime(),
});
type Follow = z.infer<typeof followSchema>;
// By id: the folder's, made as a project's is.
const storedSchema = z.record(z.string(), followSchema);
type Follows = z.infer<typeof storedSchema>;

export interface SetupFacts {
  kind: Follow["kind"];
  isFolder: boolean;
  // The manifest there in the mode chosen (`project` BR-21), and in the last commit of the repository holding it.
  isManifest: boolean;
  isCommitted: boolean;
  // A launch or a resume of the setup under way in this API.
  isLaunching: boolean;
  isStarted: boolean;
  // Started so recently that no list may show its session yet.
  isJustStarted: boolean;
  session: (Pick<Session, "state" | "isClosed" | "isArchived"> & { hasProcess: boolean }) | null;
  isListed: boolean;
  hasDevAgent: boolean;
}

const WAITING_STATES: ReadonlySet<Session["state"]> = new Set(["awaiting-answer", "awaiting-permission", "awaiting-commit", "start-blocked"]);

// Where the setup's session stands: a turn ended with its process alive may have asked its question in plain text.
function sessionWorkOf({ session, isLaunching, isJustStarted }: SetupFacts): "working" | "waiting" | "stopped" {
  if (isLaunching) return "working";
  if (session === null) return isJustStarted ? "working" : "stopped";
  if (session.isClosed || session.isArchived) return "stopped";
  if (session.state === "working" || session.state === "starting") return "working";
  if (WAITING_STATES.has(session.state)) return "waiting";
  return session.state === "turn-ended" && session.hasProcess ? "waiting" : "stopped";
}

// `project` BR-76: each step's state from the facts of the moment, never kept.
export function setupStepsOf(facts: SetupFacts): SetupStep[] {
  const { kind, isFolder, isManifest, isCommitted, isLaunching, isStarted, session, isListed, hasDevAgent } = facts;
  const work = sessionWorkOf(facts);
  const isTrusted = isManifest || isStarted || session !== null;
  const trust: SetupState = kind === "rescanned" && !isStarted && !hasDevAgent ? "deferred" : isTrusted ? "done" : isLaunching ? "working" : "waiting";
  const setup: SetupState = isManifest ? "done" : trust === "done" || trust === "deferred" ? work : "todo";
  const commit: SetupState = !isManifest ? "todo" : isCommitted ? "done" : work;
  const states: Record<SetupStep["step"], SetupState> = {
    folder: isFolder ? "done" : "stopped",
    trust: isFolder ? trust : "todo",
    setup: isFolder ? setup : "todo",
    commit: isFolder ? commit : "todo",
    listed: isFolder && isListed ? "done" : "todo",
    devAgent: isFolder && hasDevAgent ? "done" : "todo",
  };
  return (Object.keys(states) as SetupStep["step"][]).map((step) => ({ step, state: states[step] }));
}

const stateOf = (steps: SetupStep[], step: SetupStep["step"]) => steps.find((s) => s.step === step)?.state;
const isFinished = (steps: SetupStep[]) => steps.every((s) => s.state === "done" || s.state === "deferred");
// `project` BR-77: starting, at work or waiting for the person. « Confiance » waiting has no session: resumed or added again.
const isUnderWay = (steps: SetupStep[]) => steps.some(({ step, state }) => state === "working" || (state === "waiting" && step !== "trust"));

// `project` BR-76: the session the setup started, or the newest open one of that folder started since once that one is
// closed, gone, or left with no process while a later one opened (a `/clear`, a terminal). Selo Ops' own machinery aside.
export function setupSessionOf({ folder, sessionId, startedAt }: Pick<Follow, "folder" | "sessionId" | "startedAt">, sessions: Session[]): Session | null {
  const own = sessions.find((s) => s.id === sessionId) ?? null;
  const [newest] = sessions
    .filter((s) => s !== own && !s.isClosed && !s.isArchived && !s.isBugMonitor && isBugEventSession(s) && pathKey(s.folder) === pathKey(folder) && Date.parse(s.createdAt) >= Date.parse(startedAt))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  if (own === null || newest === undefined) return own ?? newest ?? null;
  const isLeft = own.isClosed || own.isArchived || (!own.isInBackground && Date.parse(newest.createdAt) > Date.parse(own.createdAt));
  return isLeft ? newest : own;
}

// `project` BR-76, BR-77: the adds followed, kept in `app_settings`, and a stopped setup resumed on the person's click.
export function createProjectSetupService({
  appSettings,
  projects,
  sessions,
  launches,
  prerequisites,
  git,
  clock,
  statOf = stat,
  answerMs,
}: {
  appSettings: Pick<AppSettingsRepository, "read" | "write">;
  projects: Pick<ProjectService, "projectIdOf">;
  sessions: Pick<SessionService, "list" | "reply">;
  launches: Pick<LaunchService, "assertSetupLaunchable" | "launchSetup">;
  prerequisites: Pick<PrerequisiteService, "assertMet">;
  git: Pick<GitDiffReader, "fileAt">;
  clock: Clock;
  statOf?: (path: string) => Promise<{ isDirectory(): boolean }>;
  answerMs?: number;
}) {
  // Read at each poll: a folder on a drive offline reads as gone, never holding the API.
  const isFolderNow = createDiskProbe(async (path) => (await statOf(path)).isDirectory(), answerMs);
  const isThereNow = createDiskProbe((path) => statOf(path).then(() => true), answerMs);
  const update = storeOf<Follows>(appSettings, KEY, storedSchema, {});
  const without = (follows: Follows, isDropped: (id: string, follow: Follow) => boolean): Follows => Object.fromEntries(Object.entries(follows).filter(([id, f]) => !isDropped(id, f)));
  const isOf = (folder: string) => (_id: string, follow: Follow) => pathKey(follow.folder) === pathKey(folder);
  // The folders an add or a resume holds, so that no folder ever gets two setups at once.
  const held = new Map<string, "add" | "resume">();

  // A git that fails reads as « not committed »: one folder never costs the others their steps.
  const isCommittedIn = (home: string) => git.fileAt(home, "HEAD", `./${MANIFEST_FILE}`).then((text) => text !== null, () => false);

  // `isLaunching`: false for the one that holds the folder itself.
  async function read(id: string, follow: Follow, list: Session[], agents: Record<string, string>, isLaunching: boolean): Promise<{ view: ProjectSetup; session: Session | null }> {
    const { folder, kind, mode, startedAt } = follow;
    const isFolder = await isFolderNow(folder);
    // shortcut: a detached project's selo home is looked for with blocking reads, once its folder has just answered.
    const isManifest = isFolder && (mode === "attached" ? await isThereNow(join(folder, MANIFEST_FILE)) : isDetached(folder));
    const session = setupSessionOf(follow, list);
    const projectId = projects.projectIdOf(folder);
    const devAgentId = projectId === null ? null : (agents[projectId] ?? null);
    const steps = setupStepsOf({
      kind,
      isFolder,
      isManifest,
      isCommitted: isManifest && (await isCommittedIn(mode === "attached" ? folder : seloHome(folder))),
      isLaunching,
      isStarted: follow.isStarted,
      isJustStarted: follow.isStarted && clock.now().getTime() - Date.parse(startedAt) < UNSEEN_START_MS,
      // An open session that takes no reply once its turn ended is held by a process elsewhere (a terminal).
      session: session === null ? null : { state: session.state, isClosed: session.isClosed, isArchived: session.isArchived, hasProcess: session.isInBackground || !session.canReply },
      isListed: projectId !== null,
      hasDevAgent: devAgentId !== null,
    });
    const canResume = stateOf(steps, "trust") === "waiting" || stateOf(steps, "setup") === "stopped" || (stateOf(steps, "commit") === "stopped" && session?.canReply === true);
    return {
      view: { id, folder, kind, mode, startedAt, steps, session: session === null ? null : { id: session.id, state: session.state, question: session.question, permissionTool: session.permissionTool }, canResume, projectId, devAgentId },
      session,
    };
  }

  // Nothing followed: no session read.
  async function readAll(isIncluded: (id: string, follow: Follow) => boolean = () => true, isHeldByCaller = false) {
    const follows = Object.entries(await update((f) => f)).filter(([id, f]) => isIncluded(id, f));
    if (follows.length === 0) return [];
    const { sessions: list }: SessionsResponse = await sessions.list();
    const agents = await devAgentsByProjectOf(appSettings);
    return Promise.all(follows.map(([id, f]) => read(id, f, list, agents, !isHeldByCaller && held.has(pathKey(f.folder)))));
  }

  async function follow(folder: string, mode: Follow["mode"], kind: Follow["kind"]): Promise<{ id: string; undo: () => Promise<unknown> }> {
    const id = keyOf(folder);
    const finished = new Set((await readAll().catch(() => [])).filter(({ view }) => isFinished(view.steps)).map(({ view }) => view.id));
    let replaced: Follows = {};
    await update((follows) => {
      replaced = Object.fromEntries(Object.entries(follows).filter(([key, f]) => isOf(folder)(key, f)));
      const kept = without(follows, (key, f) => finished.has(key) || isOf(folder)(key, f));
      return { ...kept, [id]: { folder, kind, mode, sessionId: null, isStarted: false, startedAt: clock.now().toISOString() } };
    });
    return { id, undo: () => update((follows) => ({ ...without(follows, isOf(folder)), ...replaced })) };
  }

  // Never brings back an add the person removed meanwhile.
  const recordSession = (id: string, session: Pick<Follow, "sessionId"> & Partial<Pick<Follow, "startedAt">>) =>
    update((follows) => {
      const found = follows[id];
      return found === undefined ? follows : { ...follows, [id]: { ...found, isStarted: true, ...session } };
    }).catch((error: unknown) => console.error("setup session not recorded:", messageOf(error)));

  // The work of an add or a resume on a folder, alone on it.
  async function hold<T>(folder: string, by: "add" | "resume", run: () => Promise<T>): Promise<T> {
    const key = pathKey(folder);
    const holder = held.get(key);
    if (holder === "add" && by === "add") throw new ConflictError("add_in_progress", `${folder} is being added`);
    if (holder !== undefined) throw new ConflictError("setup_running", `A setup of ${folder} is starting`);
    held.set(key, by);
    try {
      return await run();
    } finally {
      held.delete(key);
    }
  }

  async function resumeHeld(id: string, { isAutoMode, isQuotaOverride = false }: ResumeProjectSetup): Promise<ResumedProjectSetup> {
    // The follow as it is now that its folder is held.
    const [found] = await readAll((key) => key === id, true);
    if (found === undefined) throw new NotFoundError("Project setup", id);
    const { view, session } = found;
    const { folder, mode, steps } = view;
    if (stateOf(steps, "folder") !== "done") throw new BusinessRuleError("folder_missing", `${folder} does not exist`);
    if (isUnderWay(steps)) throw new ConflictError("setup_running", `A setup of ${folder} is at work or waits for the person`);
    if (stateOf(steps, "commit") === "done") throw new ConflictError("setup_done", `The setup of ${folder} is done`);
    if (session?.canReply === true) {
      await sessions.reply(session.id, { prompt: RESUME_PROMPT, runId: session.runId });
      await recordSession(id, { sessionId: session.id });
      return { outcome: "resumed", sessionId: session.id };
    }
    if (stateOf(steps, "setup") === "done") throw new ConflictError("commit_left", `The setup of ${folder} is written, only its commit is left`);
    await prerequisites.assertMet("setup", folder);
    await launches.assertSetupLaunchable(isQuotaOverride);
    const startedAt = clock.now().toISOString();
    // Checked just above: the launch asks the quota no second time.
    const launched: LaunchedSession = await launches.launchSetup(folder, { command: setupCommandOf(mode), isAutoMode, isQuotaOverride: true });
    await recordSession(id, { sessionId: launched.sessionId, startedAt });
    return { outcome: "started", sessionId: launched.sessionId };
  }

  return {
    hold,

    // `project` BR-77: an add of a folder whose setup is under way is refused.
    async assertFree(folder: string): Promise<void> {
      const [found] = await readAll(isOf(folder), true);
      if (found !== undefined && isUnderWay(found.view.steps)) throw new ConflictError("setup_running", `A setup of ${folder} is at work or waits for the person`);
    },

    // Written once the folder is ready, before its launch; `undo` gives back what it replaced.
    follow: (folder: string, mode: Follow["mode"]) => follow(folder, mode, "setup"),
    started: (id: string, sessionId: string | null) => recordSession(id, { sessionId }),

    // A project rescanned: the add already followed in that mode goes on (« Relire le projet »), else a follow of its own.
    async rescanned(folder: string, mode: Follow["mode"]): Promise<string> {
      const found = Object.entries(await update((f) => f)).find(([id, f]) => isOf(folder)(id, f) && f.mode === mode);
      return found?.[0] ?? (await follow(folder, mode, "rescanned")).id;
    },

    async list(): Promise<ProjectSetup[]> {
      return (await readAll()).map(({ view }) => view).sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
    },

    async resume(id: string, input: ResumeProjectSetup): Promise<ResumedProjectSetup> {
      const found = (await update((f) => f))[id];
      if (found === undefined) throw new NotFoundError("Project setup", id);
      return hold(found.folder, "resume", () => resumeHeld(id, input));
    },

    // « Retirer », « Terminer »: the folder and its session stay as they are; removed twice, the same.
    async remove(id: string): Promise<void> {
      await update((follows) => without(follows, (key) => key === id));
    },
  };
}

export type ProjectSetupService = ReturnType<typeof createProjectSetupService>;
