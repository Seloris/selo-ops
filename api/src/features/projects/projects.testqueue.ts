import { z } from "zod";
import type { Clock } from "../../shared/clock.js";
import { ConflictError, NotFoundError } from "../../shared/errors.js";
import { optionsApart } from "../launches/launches.prompt.js";
import { isOwnWorktree, type LaunchService } from "../launches/launches.service.js";
import type { SessionFile } from "../sessions/sessions.export.js";
import type { SessionTestChoiceRepository } from "../sessions/sessions.repository.js";
import { isLive, type Session, type SessionsResponse, type TestChoice } from "../sessions/sessions.schema.js";
import { TURN_OVER } from "../sessions/sessions.review.js";
import { worktreeKeyOf } from "../sessions/sessions.service.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import type { TicketLink, TicketLinkReader } from "../tickets/tickets.service.js";
import { headBranch } from "./projects.home.js";
import type { BranchInstance } from "./projects.instance.js";
import { isEntryHeld, pathKey } from "./projects.landings.js";
import { LandingToolError, type LandingTool } from "./projects.landingtool.js";
import type { MigrationReader } from "./projects.migrations.js";
import type { AbandonedMigrationRepository, ProjectTestBranchRepository } from "./projects.repository.js";
import type { FreeBlock, LandingEntry, LandingsResponse, TakenView } from "./projects.schema.js";
import type { ProjectService, ReadEntry } from "./projects.service.js";
import type { ProjectTestBranch } from "./projects.table.js";

// `project` BR-58: the branch of a project under test, null when none. One switched away by hand no longer is; one
// validated holds until its merge succeeded, a failed merge included (BR-60), the checkout back on the base branch.
export type TakenBranch = ProjectTestBranch & { state: NonNullable<ProjectTestBranch["state"]> };
export type UnderTest = (projectId: string) => Promise<TakenBranch | null>;
const isPastTest = (state: ProjectTestBranch["state"]) => state === "merging" || state === "merge-failed";
// One being taken holds too, its worktree freed before the checkout is on it.
const isHeldWithoutHead = (state: ProjectTestBranch["state"]) => state === "updating" || isPastTest(state);
const isTaken = (r: ProjectTestBranch): r is TakenBranch => r.state !== null;
// `leaving`: the branch of each project being abandoned, held until its entry is gone, the checkout already back.
export const createUnderTest =
  ({ projects, branches, leaving }: { projects: Pick<ProjectService, "rootOf">; branches: ProjectTestBranchRepository; leaving: ReadonlyMap<string, string> }): UnderTest =>
  async (projectId) => {
    const rows = (await branches.list(projectId)).filter(isTaken);
    if (rows.length === 0) return null;
    const head = headBranch(projects.rootOf(projectId));
    return rows.find((r) => isHeldWithoutHead(r.state) || r.branch === leaving.get(projectId)) ?? rows.find((r) => r.branch === head) ?? null;
  };

export const lockedChoice = (lock: NonNullable<TestChoice["lock"]>) =>
  lock === "under_test" ? new ConflictError("branch_under_test", "The work's branch is under test: its choice is fixed") : new ConflictError("merge_started", "The work's merge started, or is done: too late to choose its test");
export const noChoice = () => new ConflictError("no_test_choice", "The work goes through no test queue: its project's is off, or it has no branch");

type Work = { worktree: string; branch: string };
type EntryTest = { isAwaiting: boolean; isUnderTest: boolean; isFreed: boolean; untestedMigrations: string[] };
const byReadyAt = (a: ReadEntry, b: ReadEntry) => a.readyAt.localeCompare(b.readyAt);
// `project` BR-57: a worktree the plugin refused to free is tried again after this, each try being a process and its gits.
export const RETRY_MS = 30_000;
// `project` BR-56: Selo Ops' own setting: the projects whose « File de test » was last read on, for the reads of a settings
// file that says nothing any more.
const KNOWN_ON = "testQueueProjects";
const knownOnSchema = z.array(z.string()).catch([]);
// Its own sessions at work, waiting on the person or stopped (`workbench` FR-78).
const agentOf = (s: Session | undefined): "working" | "waiting" | "stopped" | null => (s === undefined ? null : !isLive(s) || TURN_OVER.has(s.state) ? "stopped" : s.state.startsWith("awaiting-") ? "waiting" : "working");

// One end of a session's turn: a reply starts another run.
const endOf = (s: Session) => `${s.id} ${s.runId}`;

// `project` BR-58, BR-60: a session's folder in the main checkout itself, never in one of its worktrees.
export const isInCheckout = (root: string, folder: string) => worktreeKeyOf(folder) === null && (pathKey(folder) === pathKey(root) || pathKey(folder).startsWith(`${pathKey(root)}/`));
// `project` BR-57: a worktree made again waits this long for its session to show before it is freed again.
const RESTORED_MS = 60_000;

// `project` BR-56, BR-57, `ticket` BR-31: a project's « File de test »: whether each work goes through it (the choice its
// ticket and its session share, kept on the ticket, else on the session), the finished branches waiting there, held from
// every merge, and their worktrees, freed for the main checkout and made again for their sessions.
export function createTestQueueService({
  projects,
  projectIds,
  sessions,
  files,
  stateOf,
  underTest,
  branches,
  abandoned,
  appSettings,
  launches,
  choices,
  ticketLinks,
  chooseTicket,
  tool,
  migrationsOf,
  validatedReviews,
  guidedHolds,
  isLandingRunning,
  instances,
  clock,
}: {
  projects: Pick<ProjectService, "rootOf" | "roots" | "projectIdOf" | "projectIdsHolding" | "landings" | "landingEntry" | "removeLanding">;
  projectIds: () => string[];
  // `all`: with the question sheets' discussions, which hold their folder too.
  sessions: { list(): Promise<SessionsResponse>; all(): Promise<SessionsResponse>; stopInWorktrees(paths: string[]): Promise<void> };
  // The export's sessions.
  files: () => SessionFile[];
  // `settings` BR-41; `unreadable`: the project's settings file cannot say.
  stateOf: (projectId: string) => "on" | "off" | "unreadable";
  underTest: UnderTest;
  branches: ProjectTestBranchRepository;
  // `project` BR-63.
  abandoned: AbandonedMigrationRepository;
  appSettings: Pick<AppSettingsRepository, "read" | "write">;
  launches: Pick<LaunchService, "isLandingStarting" | "runningLandingSession" | "launchedLandings">;
  choices: SessionTestChoiceRepository;
  ticketLinks: TicketLinkReader;
  // The choice written on a ticket, unchecked.
  chooseTicket: (projectId: string, ticketId: number, isTested: boolean) => void;
  tool: LandingTool;
  migrationsOf: MigrationReader;
  // `project` BR-20: the entries' commits whose review the person validated (`entryKeyOf`).
  validatedReviews: () => Promise<ReadonlySet<string>>;
  // `project` BR-55: the worktrees (`pathKey`) a launched guided review reads and corrects.
  guidedHolds: () => Promise<ReadonlySet<string>>;
  isLandingRunning: (projectId: string) => Promise<boolean>;
  // `project` BR-78: the project's one instance: what its branch under test misses, whether sessions wait for it, and why the
  // app did not start again after a loan.
  instances: { ofBranch(root: string, branch: string): BranchInstance | null; hasPlaces(root: string): boolean; restartFailure(root: string, branch: string, since: Date): Promise<string | null> };
  clock: Clock;
}) {
  const isOn = (projectId: string) => stateOf(projectId) === "on";
  // `project` BR-56: `unreadable` only for a project whose queue was on at its last readable read: another one never waits
  // on a queue it does not have.
  const stateNow = async (projectId: string): Promise<"on" | "off" | "unreadable"> => {
    const state = stateOf(projectId);
    const known = knownOnSchema.parse(await appSettings.read(KNOWN_ON));
    const wasOn = known.includes(projectId);
    if (state === "unreadable") return wasOn ? state : "off";
    if (wasOn !== (state === "on")) await appSettings.write(KNOWN_ON, state === "on" ? [...known, projectId] : known.filter((id) => id !== projectId));
    return state;
  };
  // Why the choice of a finished branch of the project is fixed, null while it is not; `list`: the sessions as the caller
  // read them, else read again.
  const locksOf = async (projectId: string, list?: SessionsResponse): Promise<(work: Work) => TestChoice["lock"]> => {
    const tested = await underTest(projectId);
    const sessionId = await launches.runningLandingSession(projectId, list);
    const landing = sessionId === null ? [] : (await launches.launchedLandings(list)).filter((l) => l.sessionId === sessionId).map((l) => l.worktree);
    return ({ worktree, branch }) => {
      if (tested?.branch === branch) return tested.state === "merging" ? "merging" : "under_test";
      return landing.includes(worktree) || launches.isLandingStarting(projectId, worktree) ? "merging" : null;
    };
  };
  const linksNow = () => ticketLinks(projects.roots());

  // The session whose choice, its ticket's or its own, is a finished branch's: the one that committed it when a ticket
  // holds it, else the newest of its worktree that a ticket not landed holds (as `ticketOfWork` finds it), else the one
  // that committed it, else the newest of its worktree; null when the export knows none.
  const ownerOf = (entry: ReadEntry, links: ReadonlyMap<string, TicketLink>): string | null => {
    if (entry.sessionId !== null && links.has(entry.sessionId)) return entry.sessionId;
    const here = files()
      .filter((f) => worktreeKeyOf(f.root) === pathKey(entry.path))
      .sort((a, b) => b.writtenAt.localeCompare(a.writtenAt))
      .map((f) => f.sessionId);
    return here.find((id) => links.get(id)?.isLanded === false) ?? entry.sessionId ?? here[0] ?? null;
  };
  // What the person chose, true (the project's setting) while they chose nothing.
  const choiceReader = async (links: ReadonlyMap<string, TicketLink>) => {
    const kept = new Map((await choices.list()).map((c) => [c.sessionId, c.isTested]));
    return (id: string | null): boolean => {
      if (id === null) return true;
      const link = links.get(id);
      return (link === undefined ? kept.get(id) : (link.isTested ?? kept.get(link.sessionId ?? id))) ?? true;
    };
  };

  // sessions-live FR-249: a development session in a worktree, or whose finished branch is not merged.
  const hasBranch = (s: Session) => worktreeKeyOf(s.folder) !== null && !s.isLanding && !s.isOrchestrator && !s.isDevAgent && !s.isBugMonitor && !s.isResearch && !s.isRecette;
  // `owner`: the session the choice is kept by, another one of its worktree when its finished branch is that one's.
  const ownedChoicesOf = async (list: SessionsResponse): Promise<Record<string, { choice: TestChoice; owner: string }>> => {
    const works = list.sessions.filter(hasBranch);
    const holders = projects.projectIdsHolding(works.map((s) => s.folder));
    const result: Record<string, { choice: TestChoice; owner: string }> = {};
    const on = [...new Set(holders)].filter((id): id is string => id !== null && isOn(id));
    if (on.length === 0) return result;
    const links = linksNow();
    const isTestedBy = await choiceReader(links);
    for (const projectId of on) {
      const lockOf = await locksOf(projectId, list);
      const { entries } = projects.landings(projectId);
      for (const [i, s] of works.entries()) {
        if (holders[i] !== projectId) continue;
        const entry = entries.find((e) => pathKey(e.path) === worktreeKeyOf(s.folder));
        if (entry === undefined && (s.isArchived || s.worktreeState === "removed")) continue;
        const owner = (entry === undefined ? null : ownerOf(entry, links)) ?? s.id;
        result[s.id] = { owner, choice: { isTested: isTestedBy(owner), lock: entry !== undefined ? lockOf(entry) : s.landedBy === null ? null : "merging" } };
      }
    }
    return result;
  };
  const choicesOf = async (list: SessionsResponse): Promise<Record<string, TestChoice>> => Object.fromEntries(Object.entries(await ownedChoicesOf(list)).map(([id, c]) => [id, c.choice]));

  // On the session's ticket, an orchestrator's child aside (its link reads none), else on the session.
  const choose = async (sessionId: string, isTested: boolean): Promise<void> => {
    const link = linksNow().get(sessionId);
    const projectId = link === undefined ? null : projects.projectIdOf(link.root);
    if (link === undefined || projectId === null) await choices.save({ sessionId, isTested });
    else chooseTicket(projectId, link.id, isTested);
  };

  // `project` BR-56: the entries whose work goes through the queue and which no « Validé » let out of it, whatever their status.
  const heldBack = async (projectId: string, entries: ReadEntry[], links = linksNow()) => {
    const tested = await underTest(projectId);
    const isTestedBy = await choiceReader(links);
    const rows = new Map((await branches.list(projectId)).map((r) => [r.branch, r]));
    const choiceOf = (e: ReadEntry) => {
      const owner = ownerOf(e, links);
      return owner === null ? (rows.get(e.branch)?.isTested ?? true) : isTestedBy(owner);
    };
    const isTested = new Map(entries.map((e) => [e.worktree, choiceOf(e)]));
    const isValidated = (e: ReadEntry) => tested?.branch === e.branch && isPastTest(tested.state);
    return { tested, isMergeAsked: (e: ReadEntry) => isTested.get(e.worktree) === false && rows.get(e.branch)?.isMergeAsked === true, isTested: (e: ReadEntry) => isTested.get(e.worktree) === true, isBack: (e: ReadEntry) => isTested.get(e.worktree) === true && !isValidated(e) };
  };

  // Two writes on one project's worktrees never cross: a reply waits for the removal under way, then has it made again.
  const running = new Map<string, Promise<unknown>>();
  const oneAtATime = <T>(projectId: string, run: () => Promise<T>): Promise<T> => {
    const next = (running.get(projectId) ?? Promise.resolve()).then(run, run);
    running.set(projectId, next.catch(() => undefined));
    return next;
  };

  // shortcut: in memory, read again by the first tick after a restart.
  const blocks = new Map<string, { block: FreeBlock; retryAt: number }>();
  const restoredAt = new Map<string, number>();
  const blockKey = (projectId: string, e: ReadEntry) => `${projectId} ${e.worktree}@${e.sha}`;
  const freeOne = async (projectId: string, entry: ReadEntry): Promise<void> => {
    const key = blockKey(projectId, entry);
    const now = () => clock.now().getTime();
    if (now() < (blocks.get(key)?.retryAt ?? 0)) return;
    const refuse = (block: FreeBlock, retryAt = 0) => blocks.set(key, { block, retryAt });
    // Launched to go on there too, its folder still the checkout's.
    const isHere = (s: Session) => worktreeKeyOf(s.folder) === pathKey(entry.path) || isOwnWorktree(entry.path, s.folder, s.request);
    // Read again before each worktree: the one before may have taken minutes.
    if ((await sessions.all()).sessions.some((s) => isHere(s) && isLive(s) && !TURN_OVER.has(s.state))) {
      refuse({ code: "session_working", message: null, files: [] });
      return;
    }
    if (now() < (restoredAt.get(key) ?? -Infinity) + RESTORED_MS || (await guidedHolds()).has(pathKey(entry.path))) return;
    // Its process holds the folder on Windows.
    await sessions.stopInWorktrees([entry.path]);
    try {
      await tool.free(projects.rootOf(projectId), entry.worktree);
      blocks.delete(key);
    } catch (error) {
      if (!(error instanceof LandingToolError)) throw error;
      refuse({ code: error.code, message: error.message, files: error.files }, now() + RETRY_MS);
    }
  };

  const notRestored = (error: unknown) => (error instanceof LandingToolError ? new ConflictError("worktree_not_restored", error.message) : error);
  // `isLocked`: by the action that holds the project's own turn, its own branch then off the checkout already.
  const restore = async (projectId: string, entry: ReadEntry, isLocked = false): Promise<void> => {
    if (!isLocked && (await underTest(projectId))?.branch === entry.branch) throw new ConflictError("branch_under_test", entry.branch);
    const run = () => tool.restore(projects.rootOf(projectId), entry.worktree);
    await (isLocked ? run() : oneAtATime(projectId, run));
    restoredAt.set(blockKey(projectId, entry), clock.now().getTime());
  };
  // The worktree of an entry made again before a session works there; nothing for one that was not freed.
  const restoreFreed = async (projectId: string, isWanted: (e: ReadEntry) => boolean): Promise<void> => {
    // Behind a removal under way, whose entry is not marked freed yet.
    await running.get(projectId);
    const entry = projects.landings(projectId).entries.find(isWanted);
    if (entry === undefined || entry.freedAt === null) return;
    await restore(projectId, entry).catch((error: unknown) => {
      throw notRestored(error);
    });
  };

  // `project` BR-59: the end of an update's session after which the update was run again and left conflicts, by branch: its
  // agent stopped before settling them. In memory: after a restart the first tick says it again.
  const settledEnds = new Map<string, string>();

  // The branch taken as the page shows it.
  const takenView = async (projectId: string, tested: TakenBranch | null): Promise<TakenView | null> => {
    if (tested === null) return null;
    const { branch, state, since, passes, conflicts, sessionId, failure, problem, problemFiles } = tested;
    const root = projects.rootOf(projectId);
    // Its test over, a branch holds nothing.
    const instance = isPastTest(state) ? null : instances.ofBranch(root, branch);
    const list = sessionId === null && instance === null ? [] : (await sessions.list()).sessions;
    const session = list.find((s) => s.id === sessionId);
    const isFixed = state === "retest";
    const isProblemShown = isFixed || state === "correcting";
    // Not one that stopped: a correction just done, its branch registered again by the next tick; an update's turn just over,
    // the update run again by it (`endOf`).
    const isSettling = session !== undefined && (state === "correcting" ? session.state === "job-done" : state === "updating" && failure === null && settledEnds.get(`${projectId} ${branch}`) !== endOf(session));
    const agent = isSettling && agentOf(session) === "stopped" ? "working" : agentOf(session);
    return {
      branch, state, since: since.toISOString(), passes, conflicts, sessionId, agent, failure, problem: isProblemShown ? problem : null, problemFiles: isProblemShown ? problemFiles : [], fix: isFixed ? (session?.recap ?? null) : null,
      instance: instance === null ? null : { ...instance, sessionTitle: list.find((s) => s.id === instance.sessionId)?.title ?? null },
      restartFailure: isPastTest(state) || instance !== null ? null : await instances.restartFailure(root, branch, since),
    };
  };
  // `workbench` FR-85: the sessions waiting for the project's one instance, in order.
  const waitingFor = async (projectId: string) => {
    if (!instances.hasPlaces(projects.rootOf(projectId))) return [];
    const { sessions: list } = await sessions.list();
    const holders = projects.projectIdsHolding(list.map((s) => s.folder));
    const links = linksNow();
    return list
      .flatMap((s, i) => (s.instanceWait === null || holders[i] !== projectId ? [] : [{ sessionId: s.id, title: s.title, ticketId: links.get(s.id)?.id ?? null, wait: s.instanceWait }]))
      .sort((a, b) => a.wait.rank - b.wait.rank);
  };

  return {
    updateLeft: (projectId: string, branch: string, session: Session) => void settledEnds.set(`${projectId} ${branch}`, endOf(session)),
    isEndNew: (projectId: string, branch: string, session: Session) => settledEnds.get(`${projectId} ${branch}`) !== endOf(session),
    locksOf,
    choicesOf,
    choose,
    stateNow,
    oneAtATime,
    underTestView: async (projectId: string) => takenView(projectId, await underTest(projectId)),

    // `workbench` FR-77 to FR-79: null while the project's queue is off; `isLanding`: the entries a landing is at work on;
    // `isComplete`: every entry's file could be read.
    async view(projectId: string, entries: ReadEntry[], isLanding: (e: ReadEntry) => boolean, isComplete: boolean): Promise<{ queue: LandingsResponse["testQueue"]; testOf: (e: ReadEntry) => LandingEntry["test"] } | null> {
      if ((await stateNow(projectId)) !== "on") return null;
      const { tested, isTested, isMergeAsked, isBack } = await heldBack(projectId, entries);
      const isAwaiting = (e: ReadEntry) => e.status !== "failed" && !isLanding(e) && isBack(e);
      const checkoutBranch = headBranch(projects.rootOf(projectId));
      // Merged, its entry gone before the next tick drops its row.
      const isGone = isComplete && tested !== null && tested.branch !== checkoutBranch && !entries.some((e) => e.branch === tested.branch);
      const taken = isGone ? null : await takenView(projectId, tested);
      const waiting = entries.filter((e) => isAwaiting(e) && e.branch !== taken?.branch).sort(byReadyAt);
      return {
        queue: { checkoutBranch, underTest: taken, waiting: await waitingFor(projectId), abandoned: (await abandoned.list(projectId)).map(({ branch, worktree, migrations, abandonedAt }) => ({ branch, worktree, migrations, abandonedAt: abandonedAt.toISOString() })) },
        testOf: (e) => ({
          isTested: isTested(e),
          isAwaiting: isAwaiting(e),
          isMergeAsked: isMergeAsked(e),
          rank: waiting.includes(e) ? waiting.indexOf(e) + 1 : null,
          underTest: taken?.branch === e.branch ? { state: taken.state, since: taken.since } : null,
          freeBlock: waiting.includes(e) && e.freedAt === null ? (blocks.get(blockKey(projectId, e))?.block ?? null) : null,
        }),
      };
    },

    // `project` BR-56, BR-58: whoever asks, nothing lands while a branch is under test in the checkout, nor before its own
    // test; a settings file that cannot be read any more says nothing of a queue that was on, so nothing lands on a guess.
    async assertLandable(projectId: string, entries: ReadEntry[]): Promise<void> {
      const state = await stateNow(projectId);
      if (state === "off") return;
      if (state === "unreadable") throw new ConflictError("test_queue_unreadable", "The project's .claude/settings.local.json cannot be read: whether its branches wait for their test is unknown");
      const { tested, isBack } = await heldBack(projectId, entries);
      const back = entries.find(isBack);
      if (back !== undefined) throw new ConflictError("landing_awaiting_test", `The work of ${back.worktree} waits for its test`);
      // Validated, its own merge goes first; failed, the checkout is back on the base branch.
      if (tested !== null && tested.state !== "merge-failed" && !(tested.state === "merging" && entries.every((e) => e.branch === tested.branch))) throw new ConflictError("branch_under_test", tested.branch);
    },

    // `project` BR-56, BR-63: the « Prêt » entries of these worktrees, by their folders' keys: whether each waits for its test
    // or is under it, whether it is the one under test, its worktree freed for a test (BR-57), and the migrations of one that
    // skips it.
    async entryTests(paths: string[]): Promise<ReadonlyMap<string, EntryTest>> {
      const found = new Map<string, EntryTest>();
      if (paths.length === 0) return found;
      const wanted = new Set(paths.map(pathKey));
      const links = linksNow();
      for (const projectId of new Set(projects.projectIdsHolding(paths))) {
        if (projectId === null || !isOn(projectId)) continue;
        const entries = projects.landings(projectId).entries.filter((e) => e.status === "ready" && wanted.has(pathKey(e.path)));
        if (entries.length === 0) continue;
        const { tested, isBack, isTested } = await heldBack(projectId, entries, links);
        for (const e of entries) found.set(pathKey(e.path), { isAwaiting: isBack(e), isUnderTest: tested?.branch === e.branch, isFreed: e.freedAt !== null, untestedMigrations: isTested(e) ? [] : await migrationsOf(projects.rootOf(projectId), e) });
      }
      return found;
    },

    // `project` BR-57: the worktrees of the branches waiting for their test, freed oldest first, by the server's timer and
    // the tests by hand; a refusal is kept with its reason and tried again.
    async freeTick(): Promise<void> {
      for (const projectId of projectIds()) {
        try {
          if ((await stateNow(projectId)) !== "on" || (await isLandingRunning(projectId))) continue;
          const { entries } = projects.landings(projectId);
          const { tested, isBack } = await heldBack(projectId, entries);
          const validated = await validatedReviews();
          const holds = await guidedHolds();
          const due = entries.filter((e) => e.status === "ready" && e.freedAt === null && !e.isOrphan && e.branch !== tested?.branch && isBack(e) && !isEntryHeld(e, validated) && !holds.has(pathKey(e.path))).sort(byReadyAt);
          const dueKeys = new Set(due.map((e) => blockKey(projectId, e)));
          for (const key of [...blocks.keys()]) if (key.startsWith(`${projectId} `) && !dueKeys.has(key)) blocks.delete(key);
          for (const e of due) await oneAtATime(projectId, () => freeOne(projectId, e));
        } catch (error) {
          console.warn(`worktrees of ${projectId} not freed for their test:`, error instanceof Error ? error.message : error);
        }
      }
    },

    // `project` BR-57: a session's worktree made again before it works there; nothing for one that was not freed.
    async restoreFor(folder: string): Promise<void> {
      const key = worktreeKeyOf(folder);
      const projectId = key === null ? null : (projects.projectIdsHolding([folder])[0] ?? null);
      if (projectId !== null) await restoreFreed(projectId, (e) => pathKey(e.path) === key);
    },

    // `project` BR-57: the same before a launch, in that worktree or from the checkout with `--worktree {name}`.
    async restoreForLaunch(projectId: string, folder: string, command: string): Promise<void> {
      const key = worktreeKeyOf(folder);
      const name = key === null ? /(?:^| )--worktree (?!--)(\S+)/.exec(optionsApart(command).options ?? "")?.[1] : undefined;
      if (key !== null || name !== undefined) await restoreFreed(projectId, (e) => (key === null ? e.worktree === name : pathKey(e.path) === key));
    },

    // `session` BR-113: nothing starts nor is resumed in a main checkout on a branch under test, its merge aside: the
    // checkout is then on the base branch. `sessionId`: the test's own goes on (`project` BR-59, BR-61).
    // shortcut: « Tester » reads the sessions again once it holds the checkout, but one launched just before and not in the
    // export yet is not seen by it; hold one lock for both if it bites.
    async assertCheckoutFree(folder: string, sessionId?: string): Promise<void> {
      const projectId = worktreeKeyOf(folder) === null ? (projects.projectIdsHolding([folder])[0] ?? null) : null;
      if (projectId === null || !isInCheckout(projects.rootOf(projectId), folder)) return;
      const tested = await underTest(projectId);
      if (tested === null || isPastTest(tested.state) || (sessionId !== undefined && tested.sessionId === sessionId)) return;
      throw new ConflictError("checkout_under_test", tested.branch);
    },

    // `workbench` FR-82: « C'est fait ».
    async migrationsDone(projectId: string, branch: string): Promise<void> {
      projects.rootOf(projectId);
      await abandoned.remove(projectId, branch);
    },

    // `workbench` FR-07: the entry removed; its freed worktree is made again first, which only the entry says how to,
    // unless its branch is gone.
    async removeEntry(projectId: string, worktree: string, isLocked = false): Promise<void> {
      const entry = projects.landingEntry(projectId, worktree);
      if (!isLocked && (await underTest(projectId))?.branch === entry.branch) throw new ConflictError("branch_under_test", entry.branch);
      if (entry.freedAt !== null) {
        await restore(projectId, entry, isLocked).catch((error: unknown) => {
          if (!(error instanceof LandingToolError) || !/^the branch .+ is gone$/.test(error.message)) throw notRestored(error);
        });
      }
      projects.removeLanding(projectId, worktree);
    },

    // `workbench` FR-79, FR-83: « Merger sans test » and « Mettre en file de test » on an entry, kept where its work's choice
    // is, else on its branch; the yes to its merge goes with a choice to test it.
    async setForEntry(projectId: string, worktree: string, isTested: boolean): Promise<TestChoice> {
      const entry = projects.landingEntry(projectId, worktree);
      if ((await stateNow(projectId)) !== "on") throw noChoice();
      const lock = (await locksOf(projectId))(entry);
      if (lock !== null) throw lockedChoice(lock);
      const owner = ownerOf(entry, linksNow());
      if (owner !== null) await choose(owner, isTested);
      const kept = { ...(owner === null ? { isTested } : {}), ...(isTested ? { isMergeAsked: false } : {}) };
      if (Object.keys(kept).length > 0) await branches.save(projectId, entry.branch, kept, clock.now());
      return { isTested, lock: null };
    },

    async setForSession(sessionId: string, isTested: boolean): Promise<TestChoice> {
      const list = await sessions.list();
      if (!list.sessions.some((s) => s.id === sessionId)) throw new NotFoundError("Session", sessionId);
      const current = (await ownedChoicesOf(list))[sessionId];
      if (current === undefined) throw noChoice();
      if (current.choice.lock !== null) throw lockedChoice(current.choice.lock);
      await choose(current.owner, isTested);
      return { isTested, lock: null };
    },
  };
}

export type TestQueueService = ReturnType<typeof createTestQueueService>;
