import type { Clock } from "../../shared/clock.js";
import { ConflictError } from "../../shared/errors.js";
import { landingCommandOf, trainTitleOf } from "../launches/launches.prompt.js";
import type { LaunchedSession, LaunchSession } from "../launches/launches.schema.js";
import type { SessionsResponse } from "../sessions/sessions.schema.js";
import { assertNotInGuidedReview, isEntryHeld, isLandingStalled, pathKey } from "./projects.landings.js";
import { landingEntrySchema, type LandingEntry, type LandingsResponse } from "./projects.schema.js";
import type { MigrationReader } from "./projects.migrations.js";
import type { OnBaseReader } from "./projects.onbase.js";
import type { ProjectService, ReadEntry } from "./projects.service.js";
import type { TestQueueService } from "./projects.testqueue.js";

const ON_BASE_CACHE_MS = 30_000;

const byReadyAt = (a: { readyAt: string }, b: { readyAt: string }) => a.readyAt.localeCompare(b.readyAt);

// `workbench` FR-11, FR-35: the Dashboard Projet's two ways to land, which the dev agent's tools (`dev-agent` BR-17) and
// Selo Ops' own landings (`settings` BR-35, `createAutoLanding`) go through too.
export function createLandService({
  projects,
  onBase: onBaseReader,
  launch,
  launchedLandings,
  isLandingStarting,
  runningLandingSession,
  stopInWorktrees,
  validatedReviews,
  testQueue,
  migrationsOf,
  guidedHolds,
  clock,
}: {
  projects: Pick<ProjectService, "baseOf" | "landingEntry" | "landings" | "rootOf">;
  onBase: Pick<OnBaseReader, "isLanded">;
  // `workbench` FR-11: Selo Ops' launch (`session` BR-24), and the landing sessions it launched (`session` BR-47, BR-49).
  launch: (projectId: string, input: LaunchSession, flags?: { isLandingAgain?: boolean }) => Promise<LaunchedSession>;
  // `list`: the sessions as the tick read them, else read again.
  launchedLandings: (list?: SessionsResponse) => Promise<{ sessionId: string; worktree: string; worktreePath: string; sha: string }[]>;
  // `workbench` FR-11: a landing launch of the project (of that worktree, when named) under way, its session not known yet.
  isLandingStarting: (projectId: string, worktree?: string) => boolean;
  // `workbench` FR-11, FR-25: the landing session of the project running now, if any.
  runningLandingSession: (projectId: string) => Promise<string | null>;
  // `session` BR-26: the CLI sessions of the worktrees landed, their turn ended, stopped once the landing started.
  stopInWorktrees: (paths: string[]) => Promise<void>;
  // `project` BR-20: the entries' commits whose review the person validated (`entryKeyOf`).
  validatedReviews: () => Promise<ReadonlySet<string>>;
  // `project` BR-56: the project's « File de test ».
  testQueue: Pick<TestQueueService, "view" | "assertLandable">;
  migrationsOf: MigrationReader;
  // `project` BR-55: the worktrees (`pathKey`) held by a launched guided review.
  guidedHolds: () => Promise<ReadonlySet<string>>;
  clock: Clock;
}) {
  // `workbench` FR-25: the landing session running now and the worktrees it lands, in their order (`session` BR-56).
  const runningOf = async (projectId: string) => {
    const launched = await launchedLandings();
    const sessionId = await runningLandingSession(projectId);
    return { launched, sessionId, rows: launched.filter((l) => l.sessionId === sessionId) };
  };
  // `session` BR-01: git never runs on each 5 s read; what it said of a stalled entry's commit is kept 30 s.
  const onBase = new Map<string, { at: number; isOnBase: boolean }>();
  // `project` BR-17: the one rule, for the entries served and the launches, which ask git again (`isLaunch`).
  const stallOf = async (projectId: string, e: ReadEntry, rows: { worktreePath: string }[], isLaunch = false): Promise<LandingEntry["stall"]> => {
    const isHeld = rows.some((l) => l.worktreePath === e.path) || isLandingStarting(projectId, e.worktree);
    if (e.isOrphan || !isLandingStalled(e, isHeld)) return null;
    const { root, baseBranch } = projects.baseOf(projectId);
    const base = baseBranch ?? e.baseBranch;
    const key = `${root} ${base} ${e.sha}`;
    let known = onBase.get(key);
    if (isLaunch || known === undefined || clock.now().getTime() - known.at >= ON_BASE_CACHE_MS) {
      known = { at: clock.now().getTime(), isOnBase: await onBaseReader.isLanded(root, base, e) };
      onBase.set(key, known);
    }
    return known.isOnBase ? "on_base" : "interrupted";
  };
  // `workbench` FR-11, FR-35: only a « Prêt » entry or an interrupted one (`project` BR-17), not orphan; a « Échec » one on
  // its own, never in a train. landing.mjs and the landing's step 4 take an entry « landing » or « failed » as it is, so its
  // file is never written here.
  const assertLaunchable = async (projectId: string, entries: ReadEntry[], { isTrain = false } = {}) => {
    const orphan = entries.find((e) => e.isOrphan);
    if (orphan !== undefined) throw new ConflictError("landing_orphan", `git records no worktree at the folder of ${orphan.worktree}`);
    assertNotInGuidedReview(entries, await guidedHolds());
    // `project` BR-20: « Retenu » until its review is validated, whoever asks (a train, the dev agent, Selo Ops' own tick).
    const validated = await validatedReviews();
    const held = entries.find((e) => isEntryHeld(e, validated));
    if (held !== undefined) throw new ConflictError("landing_held", `The work of ${held.worktree} waits for its review`);
    await testQueue.assertLandable(projectId, entries);
    const others = entries.filter((e) => e.status !== "ready" && (isTrain || e.status !== "failed"));
    if (others.length === 0) return;
    const { rows } = await runningOf(projectId);
    for (const e of others) {
      const stall = await stallOf(projectId, e, rows, true);
      if (stall === "on_base") throw new ConflictError("landing_on_base", `The work of ${e.worktree} is already on the base branch`);
      if (stall === null) throw new ConflictError("landing_not_ready", `The entry ${e.worktree} is ${e.status}`);
    }
  };
  // `session` BR-26: after the launch, so that a refused one stops nothing; the landing session reaches its removal
  // of the worktrees minutes later.
  const launchAndRelease = async (projectId: string, input: LaunchSession, paths: string[], isLandingAgain = false) => {
    const launched = await launch(projectId, input, { isLandingAgain });
    // Not awaited: each stop may take its timeout, and a failure never fails the landing already started.
    void stopInWorktrees(paths).catch((error: unknown) => console.error("worktree sessions not stopped for the landing:", error instanceof Error ? error.message : error));
    return launched;
  };
  return {
    // `project` BR-55: whether a landing of that worktree starts or runs, from the mark a launch sets before anything else.
    async isLandingWorktree(projectId: string, path: string): Promise<boolean> {
      const key = pathKey(path);
      const isStarting = projects.landings(projectId).entries.some((e) => pathKey(e.path) === key && isLandingStarting(projectId, e.worktree));
      return isStarting || (await runningOf(projectId)).rows.some((l) => pathKey(l.worktreePath) === key);
    },

    // `workbench` FR-25: the entries and the landing running now.
    async landings(projectId: string): Promise<LandingsResponse> {
      const { entries, skippedFiles } = projects.landings(projectId);
      const { launched: launchedList, sessionId: runningId, rows: running } = await runningOf(projectId);
      const launched = new Set(launchedList.map((l) => `${l.worktreePath}@${l.sha}`));
      const validated = await validatedReviews();
      const stalls = new Map(await Promise.all(entries.map(async (e) => [e, await stallOf(projectId, e, running)] as const)));
      const isHeldByLanding = (e: ReadEntry) => running.some((l) => l.worktreePath === e.path) || isLandingStarting(projectId, e.worktree);
      const isLanding = (e: ReadEntry) => isHeldByLanding(e) || (e.status === "landing" && stalls.get(e) !== "interrupted");
      const tests = await testQueue.view(projectId, entries, isLanding, skippedFiles.length === 0);
      const { root } = projects.baseOf(projectId);
      const holds = await guidedHolds();
      return {
        entries: await Promise.all(
          entries.map(async (e) => {
            const stall = stalls.get(e) ?? null;
            // `session` BR-49: the landing launched for an interrupted entry's commit ended before landing it, that of a
            // « Échec » one too unless it still runs.
            const isLaunched = stall === null && launched.has(`${e.path}@${e.sha}`) && (e.status !== "failed" || isHeldByLanding(e));
            return landingEntrySchema.parse({ ...e, stall, isLaunched, isHeld: isEntryHeld(e, validated), isInGuidedReview: holds.has(pathKey(e.path)), migrations: await migrationsOf(root, e), test: tests?.testOf(e) ?? null });
          }),
        ),
        skippedFiles,
        isLandingRunning: runningId !== null || isLandingStarting(projectId),
        runningLanding: running[0] === undefined ? null : { sessionId: running[0].sessionId, worktree: running[0].worktree, worktrees: running.map((l) => l.worktree) },
        testQueue: tests?.queue ?? null,
      };
    },

    // `workbench` FR-11: the landing session of a « Prêt », « Échec » or interrupted entry, not orphan, started in the project's
    // checkout in auto mode, whatever the mode and the dev agent; the launch refuses a second one for the same commit (`session` BR-49).
    // `session` BR-68: `isQuotaOverride`, the person's « lancer quand même ».
    // `isValidated`: « Validé », which starts again one that ended without landing the same commit.
    async launchLanding(projectId: string, worktree: string, isQuotaOverride?: boolean, isValidated = false): Promise<LaunchedSession> {
      const entry = projects.landingEntry(projectId, worktree);
      await assertLaunchable(projectId, [entry]);
      return launchAndRelease(projectId, { folder: projects.rootOf(projectId), command: landingCommandOf(entry.worktree), title: `Land ${entry.worktree}`, isAutoMode: true, landing: entry.worktree, ...(isQuotaOverride === true ? { isQuotaOverride } : {}) }, [entry.path], isValidated);
    },

    // `session` BR-56, `workbench` FR-35: one landing session for several such entries, oldest first, started in the
    // project's checkout in auto mode, whatever the mode and the dev agent; any entry that cannot be landed refuses them all.
    async launchTrain(projectId: string, worktrees: string[], isQuotaOverride?: boolean): Promise<LaunchedSession> {
      const entries = worktrees.map((w) => projects.landingEntry(projectId, w)).sort(byReadyAt);
      await assertLaunchable(projectId, entries, { isTrain: true });
      const names = entries.map((e) => e.worktree);
      return launchAndRelease(projectId, { folder: projects.rootOf(projectId), command: landingCommandOf(names), title: trainTitleOf(names), isAutoMode: true, landing: names, ...(isQuotaOverride === true ? { isQuotaOverride } : {}) }, entries.map((e) => e.path));
    },
  };
}

export type LandService = ReturnType<typeof createLandService>;

// `settings` BR-35: Selo Ops' own landings, whose tick the server runs on a timer and the tests by hand: for each project
// whose « Merge » is « Seul quand rien n'attend », its oldest « Prêt » entry not orphan, launched nor held by its review
// (`project` BR-20, BR-55: a held one never blocks the queue behind it) nor waiting for its test (BR-56), one that skips its test
// with a migration left to the person's click (BR-63), while no landing of the project runs and no branch is under test,
// through « Merger »'s own launch and refusals. A refusal or a failure is logged once, never thrown.
export function createAutoLanding({
  land,
  projectIds,
  isMergeAuto,
  isLandingRunning,
}: {
  land: Pick<LandService, "landings" | "launchLanding">;
  projectIds: () => string[];
  isMergeAuto: (projectId: string) => Promise<boolean>;
  isLandingRunning: (projectId: string) => Promise<boolean>;
}) {
  const lastFailure = new Map<string, string>();
  return {
    async tick(): Promise<void> {
      for (const id of projectIds()) {
        try {
          if (!(await isMergeAuto(id)) || (await isLandingRunning(id))) continue;
          const { entries, testQueue } = await land.landings(id);
          // A failed merge left the checkout on the base branch, its own branch waiting for the person (BR-60).
          if (testQueue !== null && testQueue.underTest !== null && testQueue.underTest.state !== "merge-failed") continue;
          const next = entries.filter((e) => e.status === "ready" && !e.isOrphan && !e.isLaunched && !e.isHeld && !e.isInGuidedReview && e.test?.isAwaiting !== true && e.test?.underTest == null && !(e.test !== null && e.migrations.length > 0)).sort(byReadyAt)[0];
          if (next === undefined) continue;
          await land.launchLanding(id, next.worktree);
          lastFailure.delete(id);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (lastFailure.get(id) !== message) console.warn(`automatic landing of ${id} not started:`, message);
          lastFailure.set(id, message);
        }
      }
    },
  };
}
