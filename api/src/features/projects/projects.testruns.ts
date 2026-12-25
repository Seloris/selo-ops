import type { Clock } from "../../shared/clock.js";
import { AppError, ConflictError, type ProblemDetails } from "../../shared/errors.js";
import type { AttachmentService } from "../attachments/attachments.service.js";
import { testFixCommandOf, testFixTitleOf, testUpdateCommandOf, testUpdateTitleOf } from "../launches/launches.prompt.js";
import type { LaunchService } from "../launches/launches.service.js";
import { nextTurn } from "../sessions/sessions.export.js";
import { editsNoCode, TURN_OVER } from "../sessions/sessions.review.js";
import { isLive, type Session, type SessionsResponse } from "../sessions/sessions.schema.js";
import { worktreeKeyOf } from "../sessions/sessions.service.js";
import { headBranch } from "./projects.home.js";
import type { BranchInstance } from "./projects.instance.js";
import type { LandService } from "./projects.land.js";
import { pathKey } from "./projects.landings.js";
import { LandingToolError, type LandingTool } from "./projects.landingtool.js";
import type { AbandonedMigrationRepository, ProjectTestBranchRepository } from "./projects.repository.js";
import type { LandingEntry, LandingsResponse, TakenView } from "./projects.schema.js";
import type { ProjectService, ReadEntry } from "./projects.service.js";
import type { ProjectTestBranch, TestFailure } from "./projects.table.js";
import { isInCheckout, lockedChoice, RETRY_MS, type TestQueueService, type UnderTest } from "./projects.testqueue.js";

// `workbench` FR-80: files not committed, each named.
class UncommittedError extends ConflictError {
  constructor(
    code: string,
    message: string,
    readonly files: NonNullable<ProblemDetails["files"]>,
  ) {
    super(code, message);
  }

  override toProblemDetails(): ProblemDetails {
    return { ...super.toProblemDetails(), files: this.files };
  }
}

// The plugin's refusal as the page words it: the main checkout's own files, a worktree it could not free, else its reason.
const refusalOf = (error: unknown): unknown => {
  if (!(error instanceof LandingToolError)) return error;
  if (error.code === "uncommitted" && /in the main checkout/.test(error.message)) return new UncommittedError("checkout_dirty", error.message, error.files);
  if (error.code === "plugin_too_old") return new ConflictError("plugin_too_old", error.message);
  if (error.code === "failed") {
    // The page says why is in the api's log.
    console.warn("test queue command refused:", error.message);
    return new ConflictError("test_failed", error.message);
  }
  return new UncommittedError("worktree_not_freed", error.message, error.files);
};
const failureOf = (error: AppError): TestFailure => ({ code: error.code, message: error.message === "" ? null : error.message });

const isAtWork = (s: Session) => isLive(s) && !TURN_OVER.has(s.state);
const byReadyAt = (a: { readyAt: string }, b: { readyAt: string }) => a.readyAt.localeCompare(b.readyAt);
const isMergeable = (e: LandingEntry) => (e.status === "ready" || e.stall === "interrupted") && !e.isOrphan && !e.isLaunched && !e.isHeld && !e.isInGuidedReview && e.test?.isAwaiting !== true && e.test?.underTest == null;

// `project` BR-58 to BR-60: the branch under test in a project's main checkout: taken and updated (« Tester »), merged
// (« Validé »), then the branches that skip their test and whose merge was asked; BR-61, BR-62: fixed there, or abandoned.
export function createTestRunService({
  projects,
  projectIds,
  sessions,
  launches,
  land,
  leaving,
  testQueue,
  underTest,
  branches,
  abandoned,
  tickets,
  attachments,
  tool,
  instanceOfBranch,
  isMergeAuto,
  clock,
}: {
  projects: Pick<ProjectService, "rootOf" | "landings" | "landingEntry">;
  projectIds: () => string[];
  sessions: { list(): Promise<SessionsResponse>; all(): Promise<SessionsResponse>; stopInWorktrees(paths: string[]): Promise<void> };
  launches: Pick<LaunchService, "launch" | "assertSetupLaunchable" | "isLandingStarting" | "runningLandingSession">;
  land: Pick<LandService, "landings" | "launchLanding">;
  // The branch being abandoned, by project (`createUnderTest`).
  leaving: Map<string, string>;
  testQueue: Pick<TestQueueService, "updateLeft" | "isEndNew" | "stateNow" | "oneAtATime" | "underTestView" | "setForEntry" | "locksOf" | "removeEntry">;
  underTest: UnderTest;
  branches: ProjectTestBranchRepository;
  // BR-63.
  abandoned: AbandonedMigrationRepository;
  // `ticket` BR-32: the ticket of an entry's work, in whichever project holds it; nothing for a work without one.
  tickets: { fixLaunched(projectId: string, worktree: string, sessionId: string): void; abandonedMark(projectId: string, worktree: string): () => void };
  // `session` BR-55.
  attachments: Pick<AttachmentService, "describe" | "referencesOf">;
  tool: LandingTool;
  // `project` BR-78: the branch waits for the project's one instance, or lent it; null when it has it.
  instanceOfBranch: (root: string, branch: string) => BranchInstance | null;
  // `settings` BR-35.
  isMergeAuto: (projectId: string) => Promise<boolean>;
  clock: Clock;
}) {
  // Two clicks, two windows: the second is refused while the first runs, a worktree's removal taking minutes.
  const acting = new Set<string>();
  const act = async <T>(projectId: string, run: () => Promise<T>): Promise<T> => {
    if (acting.has(projectId)) throw new ConflictError("test_action_running", "Another action of this project's « File de test » is under way");
    acting.add(projectId);
    try {
      return await testQueue.oneAtATime(projectId, run);
    } finally {
      leaving.delete(projectId);
      acting.delete(projectId);
    }
  };
  const save = (projectId: string, branch: string, changes: Parameters<ProjectTestBranchRepository["save"]>[2]) => branches.save(projectId, branch, changes, clock.now());
  const viewOf = async (projectId: string): Promise<TakenView> => {
    const taken = await testQueue.underTestView(projectId);
    if (taken === null) throw new ConflictError("branch_not_under_test", "The main checkout is on no branch under test");
    return taken;
  };
  const isLandingRunning = async (projectId: string, list?: SessionsResponse) => launches.isLandingStarting(projectId) || (await launches.runningLandingSession(projectId, list)) !== null;

  // `project` BR-58, BR-60: a session at work in the main checkout itself, never one of its worktrees'.
  const workerIn = (projectId: string, { sessions: list }: SessionsResponse) => {
    const root = projects.rootOf(projectId);
    return list.find((s) => isAtWork(s) && !editsNoCode(s) && isInCheckout(root, s.folder));
  };
  const assertFree = async (projectId: string): Promise<void> => {
    const list = await sessions.list();
    if (await isLandingRunning(projectId, list)) throw new ConflictError("landing_running", "A landing session of this project is running");
    const worker = workerIn(projectId, list);
    if (worker !== undefined) throw new ConflictError("checkout_session_working", worker.title);
  };
  const entryIn = (landings: LandingsResponse, worktree: string) => landings.entries.find((e) => e.worktree === worktree);
  const assertReviewed = (e: LandingEntry | undefined, worktree: string) => {
    if (e?.isHeld === true) throw new ConflictError("landing_held", `The work of ${worktree} waits for its review`);
    // BR-55: its worktree is being read, its corrections to come there.
    if (e?.isInGuidedReview === true) throw new ConflictError("landing_guided_review", `The work of ${worktree} is in a guided review`);
  };

  // `project` BR-60: the oldest branch that skips its test and is about to merge, which goes before the next test; none
  // while no session can start, so that a quota, CLI mode off or a folder not trusted never blocks the tests.
  const stuck = new Map<string, string>();
  const keyOf = (projectId: string, e: Pick<ReadEntry, "worktree" | "sha">) => `${projectId} ${e.worktree}@${e.sha}`;
  // One name for a branch's merge, asked by the person or on its own (`app` FR-48).
  const mergeOf = (projectId: string, worktree: string) => ({ folder: projects.rootOf(projectId), ask: `merge ${worktree}` });
  const nextMerge = async (projectId: string, { entries }: LandingsResponse): Promise<LandingEntry | undefined> => {
    const isAuto = await isMergeAuto(projectId);
    const next = entries.filter((e) => isMergeable(e) && !stuck.has(keyOf(projectId, e)) && (e.test?.isMergeAsked === true || (isAuto && e.status === "ready" && e.migrations.length === 0))).sort(byReadyAt)[0];
    if (next === undefined) return undefined;
    return launches.assertSetupLaunchable(false, mergeOf(projectId, next.worktree)).then(
      () => next,
      () => undefined,
    );
  };

  // `project` BR-78: a pass counts from the moment the branch has the instance.
  const passOf = (projectId: string, branch: string, passes: number) => {
    const isPassDue = instanceOfBranch(projects.rootOf(projectId), branch) !== null;
    return { passes: isPassDue ? passes : passes + 1, isPassDue };
  };

  // `project` BR-59: the update run or run again; a conflict's session started when the person asked (`start`).
  const update = async (projectId: string, entry: ReadEntry, passes: number, start: { isQuotaOverride: boolean } | null): Promise<void> => {
    const root = projects.rootOf(projectId);
    const conflicts = await tool.test(root, entry.worktree);
    if (conflicts.length === 0) {
      await save(projectId, entry.branch, { state: "testing", ...passOf(projectId, entry.branch, passes), sessionId: null, conflicts: [], failure: null });
      return;
    }
    await save(projectId, entry.branch, { conflicts });
    if (start === null) return;
    try {
      const command = testUpdateCommandOf({ worktree: entry.worktree, branch: entry.branch, baseBranch: entry.baseBranch, conflicts, pluginPath: tool.pluginPath(root) });
      const { sessionId } = await launches.launch(projectId, { folder: root, command, title: testUpdateTitleOf(entry.worktree), isAutoMode: true, ...(start.isQuotaOverride ? { isQuotaOverride: true } : {}) }, { isTestSession: true });
      await save(projectId, entry.branch, { sessionId, failure: null });
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      // The checkout stays mid-merge on the branch: « Tester » again starts the session.
      await save(projectId, entry.branch, { failure: failureOf(error) });
    }
  };

  const ask = (projectId: string, branch: string) => save(projectId, branch, { isMergeAsked: true });

  // The rows brought to what the checkout, the entries and the sessions say, after a session's turn or a restart.
  const retryAt = new Map<string, number>();
  const settleRow = async (projectId: string, row: ProjectTestBranch, landings: LandingsResponse, list: SessionsResponse): Promise<void> => {
    const head = headBranch(projects.rootOf(projectId));
    const isHere = head === row.branch;
    const entry = landings.entries.find((e) => e.branch === row.branch);
    if (entry === undefined) {
      // Merged, or its entry removed. An entry being written reads as none.
      if (landings.skippedFiles.length === 0 && !isHere) await branches.remove(projectId, row.branch);
      return;
    }
    if (row.isMergeAsked && entry.test?.isTested === true) await save(projectId, row.branch, { isMergeAsked: false });
    if (row.isPassDue && isHere && (row.state === "testing" || row.state === "retest")) {
      const { passes, isPassDue } = passOf(projectId, row.branch, row.passes);
      // Its test starts now.
      if (!isPassDue) await branches.save(projectId, row.branch, { passes, isPassDue }, clock.now());
    }
    if (row.state === "updating") {
      const now = clock.now().getTime();
      const key = `${projectId} ${row.branch}`;
      const ended = list.sessions.find((s) => s.id === row.sessionId && !isAtWork(s));
      if (!isHere) await save(projectId, row.branch, { state: null, sessionId: null, conflicts: [], failure: null });
      else if (workerIn(projectId, list) === undefined && (now >= (retryAt.get(key) ?? 0) || (ended !== undefined && testQueue.isEndNew(projectId, row.branch, ended)))) {
        retryAt.set(key, now + RETRY_MS);
        await update(projectId, entry, row.passes, null).catch(async (error: unknown) => {
          const refusal = refusalOf(error);
          if (!(refusal instanceof AppError)) throw error;
          await save(projectId, row.branch, { failure: failureOf(refusal) });
        });
        if (ended !== undefined) testQueue.updateLeft(projectId, row.branch, ended);
      }
    } else if (row.state === "correcting" || row.state === "retest") {
      const session = isHere && row.sessionId !== null ? list.sessions.find((s) => s.id === row.sessionId) : undefined;
      // Seen by the export: the session just launched reads at work until then.
      if (row.state === "correcting" && session?.state === "job-done") await corrected(projectId, entry, row);
      // The person replied to it after its fix: at work again.
      else if (row.state === "retest" && session !== undefined && isAtWork(session)) await save(projectId, row.branch, { state: "correcting" });
    } else if (row.state === "merging" || row.state === "merge-failed") {
      const running = landings.runningLanding;
      if (running?.worktrees.includes(entry.worktree) === true) {
        if (row.state === "merge-failed" || row.sessionId !== running.sessionId) await save(projectId, row.branch, { ...(row.state === "merging" ? {} : { state: "merging" }), sessionId: running.sessionId, failure: null });
      } else if (row.state === "merging" && !landings.isLandingRunning) {
        // shortcut: a landing launched with no session id known reads ended until its entry goes (as `session` BR-49).
        // Stopped before the checkout went back: still under test.
        if (isHere) await save(projectId, row.branch, { state: "testing" });
        else if (entry.stall === "on_base") await branches.remove(projectId, row.branch);
        else await save(projectId, row.branch, { state: "merge-failed", failure: entry.status === "failed" ? { code: "landing_failed", message: entry.reason } : { code: "landing_ended", message: null } });
      }
    }
  };

  // `project` BR-61: its session commits and registers the branch itself; again here, so that nothing it left aside is
  // tested unregistered, a refusal shown on a branch to test again all the same.
  const corrected = async (projectId: string, entry: ReadEntry, row: ProjectTestBranch): Promise<void> => {
    const failure = await tool.register(projects.rootOf(projectId), entry.baseBranch).then(
      () => null,
      (error: unknown) => {
        const refusal = refusalOf(error);
        if (refusal instanceof AppError) return failureOf(refusal);
        throw error;
      },
    );
    await save(projectId, row.branch, { state: "retest", ...passOf(projectId, row.branch, row.passes), failure });
  };

  const settleRows = async (projectId: string, rows: ProjectTestBranch[]): Promise<LandingsResponse | null> => {
    if (rows.length === 0) return null;
    const list = await sessions.list();
    const landings = await land.landings(projectId);
    for (const row of rows) await settleRow(projectId, row, landings, list);
    return landings;
  };

  const tickOf = async (projectId: string): Promise<void> => {
    // Records whether its queue is on (`stateNow`), for the reads of a file that breaks later.
    await testQueue.stateNow(projectId);
    const landings = await settleRows(projectId, await branches.list(projectId));
    if (landings === null) return;
    const asked = new Set((await branches.list(projectId)).filter((r) => r.isMergeAsked).map((r) => r.branch));
    const tested = await underTest(projectId);
    if (asked.size === 0 || (tested !== null && tested.state !== "merge-failed") || (await isLandingRunning(projectId))) return;
    const next = landings.entries.filter((e) => asked.has(e.branch) && isMergeable(e)).sort(byReadyAt)[0];
    if (next === undefined) return;
    const key = keyOf(projectId, next);
    try {
      await land.launchLanding(projectId, next.worktree);
      stuck.delete(key);
      await save(projectId, next.branch, { isMergeAsked: false });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (stuck.get(key) !== message) console.warn(`merge without test of ${next.worktree} not started:`, message);
      stuck.set(key, message);
    }
  };

  return {
    // `workbench` FR-79, FR-80, `project` BR-58, BR-59: « Tester », « Remettre en test », and again on an update that stopped.
    take: (projectId: string, worktree: string, isQuotaOverride = false): Promise<TakenView> =>
      act(projectId, async () => {
        const entry = projects.landingEntry(projectId, worktree);
        if ((await testQueue.stateNow(projectId)) !== "on") throw new ConflictError("test_queue_off", "« File de test » is off for this project");
        // A merge that ended since the last tick holds nothing any more.
        await settleRows(projectId, (await branches.list(projectId)).filter((r) => r.state === "merging"));
        const tested = await underTest(projectId);
        if (tested !== null && (tested.branch !== entry.branch || (tested.state !== "updating" && tested.state !== "merge-failed"))) {
          throw tested.branch === entry.branch && tested.state === "merging" ? lockedChoice("merging") : new ConflictError("branch_under_test", tested.branch);
        }
        await assertFree(projectId);
        const landings = await land.landings(projectId);
        const shown = entryIn(landings, worktree);
        if (tested === null) {
          if (shown?.isOrphan === true) throw new ConflictError("landing_orphan", `git records no worktree at the folder of ${worktree}`);
          if (shown?.test?.isAwaiting !== true) throw new ConflictError("branch_not_waiting", `${entry.branch} does not wait for its test`);
          const merge = await nextMerge(projectId, landings);
          if (merge !== undefined) throw new ConflictError("merge_pending", merge.branch);
        }
        assertReviewed(shown, worktree);
        const root = projects.rootOf(projectId);
        const head = headBranch(root);
        if (head !== entry.branch) {
          if (head !== entry.baseBranch) throw new ConflictError("checkout_other_branch", head ?? "HEAD");
          const working = (await sessions.all()).sessions.find((s) => isAtWork(s) && worktreeKeyOf(s.folder) === pathKey(entry.path));
          if (working !== undefined) throw new ConflictError("session_working", working.title);
          // Its process holds the folder on Windows.
          if (entry.freedAt === null) await sessions.stopInWorktrees([entry.path]);
        }
        const rows = await branches.list(projectId);
        const before = rows.find((r) => r.branch === entry.branch);
        // One left « En test » by a branch switched by hand would read under test again at the next switch.
        for (const r of rows.filter((x) => x.state !== null && x.branch !== entry.branch)) await save(projectId, r.branch, { state: null, sessionId: null, conflicts: [], failure: null });
        await save(projectId, entry.branch, { state: "updating", isPassDue: false, sessionId: null, conflicts: [], failure: null, problem: null, problemFiles: [] });
        try {
          // One launched while the checks ran, read in a turn of its own: from here on the row refuses it (`session` BR-113).
          if (head !== entry.branch) {
            await nextTurn();
            await assertFree(projectId);
            // A guided review launched meanwhile reads this row once its own hold is recorded (`project` BR-55).
            assertReviewed(entryIn(await land.landings(projectId), worktree), worktree);
          }
          await update(projectId, entry, before?.passes ?? 0, { isQuotaOverride });
        } catch (error) {
          const refusal = refusalOf(error);
          if (headBranch(root) === entry.branch) await save(projectId, entry.branch, { failure: refusal instanceof AppError ? failureOf(refusal) : { code: "test_failed", message: null } });
          else await save(projectId, entry.branch, { state: before?.state === "merge-failed" ? "merge-failed" : null, failure: before?.failure ?? null });
          throw refusal;
        }
        return viewOf(projectId);
      }),

    // `workbench` FR-78, `project` BR-60: « Validé », and « Relancer le merge » on one whose merge failed. All that refuses
    // the launch is checked before the checkout moves; a launch that fails after reads « Merge échoué ».
    validate: (projectId: string, worktree: string, isQuotaOverride = false): Promise<TakenView> =>
      act(projectId, async () => {
        const entry = projects.landingEntry(projectId, worktree);
        const tested = await underTest(projectId);
        if (tested?.branch !== entry.branch) throw new ConflictError("branch_not_under_test", `${entry.branch} is not under test`);
        if (tested.state === "merging") throw lockedChoice("merging");
        // `workbench` FR-78: a correction stopped before its end is the person's to judge; one at work is refused just below.
        if (tested.state === "updating") throw new ConflictError("test_not_ready", `${entry.branch} is ${tested.state}`);
        // BR-78.
        const instance = tested.state === "merge-failed" ? null : instanceOfBranch(projects.rootOf(projectId), entry.branch);
        if (instance !== null) throw new ConflictError(instance.state === "lent" ? "instance_lent" : "instance_waited", `${entry.branch} has not the app's instance`);
        await assertFree(projectId);
        await launches.assertSetupLaunchable(isQuotaOverride, { folder: projects.rootOf(projectId), ask: `validate ${entry.branch}` });
        assertReviewed(entryIn(await land.landings(projectId), worktree), worktree);
        const root = projects.rootOf(projectId);
        const head = headBranch(root);
        if (head !== entry.branch && head !== entry.baseBranch) throw new ConflictError("checkout_other_branch", head ?? "HEAD");
        if (head === entry.branch) {
          try {
            await tool.register(root, entry.baseBranch);
            // A fix registered again may ask a review of its own.
            assertReviewed(entryIn(await land.landings(projectId), worktree), worktree);
            await save(projectId, entry.branch, { state: "merging", sessionId: null, failure: null });
            await tool.untest(root, worktree);
          } catch (error) {
            // The branch as it was, its test's date included.
            await branches.save(projectId, entry.branch, { state: tested.state, sessionId: tested.sessionId, failure: tested.failure }, tested.since);
            throw refusalOf(error);
          }
        } else await save(projectId, entry.branch, { state: "merging", sessionId: null, failure: null });
        try {
          const { sessionId } = await land.launchLanding(projectId, worktree, isQuotaOverride, true);
          await save(projectId, entry.branch, { sessionId });
        } catch (error) {
          if (!(error instanceof AppError)) throw error;
          await save(projectId, entry.branch, { state: "merge-failed", failure: failureOf(error) });
        }
        return viewOf(projectId);
      }),

    // `workbench` FR-81, `project` BR-61: « Signaler un problème », again on a correction that stopped. The session starts
    // first, so that a refused or failed start changes nothing.
    report: (projectId: string, worktree: string, text: string, files: string[] = [], isQuotaOverride = false): Promise<TakenView> =>
      act(projectId, async () => {
        const entry = projects.landingEntry(projectId, worktree);
        const tested = await underTest(projectId);
        if (tested?.branch !== entry.branch) throw new ConflictError("branch_not_under_test", `${entry.branch} is not under test`);
        if (tested.state === "merging") throw lockedChoice("merging");
        if (tested.state === "updating" || tested.state === "merge-failed") throw new ConflictError("test_not_ready", `${entry.branch} is ${tested.state}`);
        await assertFree(projectId);
        const problemFiles = attachments.describe(files);
        const { sessionId } = await launches.launch(projectId, { folder: projects.rootOf(projectId), command: testFixCommandOf(text, attachments.referencesOf(files)), title: testFixTitleOf(entry.branch), isAutoMode: true, ...(isQuotaOverride ? { isQuotaOverride } : {}) }, { isTestSession: true });
        await save(projectId, entry.branch, { state: "correcting", sessionId, problem: text, problemFiles, failure: null });
        // The session started whatever the record does.
        if (sessionId !== null) {
          try {
            tickets.fixLaunched(projectId, worktree, sessionId);
          } catch (error) {
            console.error("test fix not recorded on its ticket:", error instanceof Error ? error.message : error);
          }
        }
        return viewOf(projectId);
      }),

    // `workbench` FR-82, `project` BR-62, BR-63: « Abandonner »: the checkout back on the base branch, an update under way
    // undone, the entry gone, its branch kept with its worktree made again.
    abandon: (projectId: string, worktree: string): Promise<void> =>
      act(projectId, async () => {
        const entry = projects.landingEntry(projectId, worktree);
        const tested = await underTest(projectId);
        if (tested?.branch !== entry.branch) throw new ConflictError("branch_not_under_test", `${entry.branch} is not under test`);
        if (tested.state === "merging") throw lockedChoice("merging");
        await assertFree(projectId);
        const root = projects.rootOf(projectId);
        const migrations = entryIn(await land.landings(projectId), worktree)?.migrations ?? [];
        const head = headBranch(root);
        // Under test until its entry is gone: it never reads as waiting for its test in between.
        leaving.set(projectId, entry.branch);
        if (head === entry.branch) {
          await tool.untest(root, worktree, true).catch((error: unknown) => {
            throw refusalOf(error);
          });
        } else if (head !== entry.baseBranch) throw new ConflictError("checkout_other_branch", head ?? "HEAD");
        // Read before the entry goes, which alone says whose work it is.
        const mark = tickets.abandonedMark(projectId, worktree);
        try {
          await testQueue.removeEntry(projectId, worktree, true);
        } catch (error) {
          // Its worktree could not be made again: under test as before, « Abandonner » still there to finish.
          if (head === entry.branch) {
            const conflicts = await tool.test(root, worktree).catch((failure: unknown) => {
              console.warn(`${entry.branch} not back under test:`, failure instanceof Error ? failure.message : failure);
              return [];
            });
            if (conflicts.length > 0) await save(projectId, entry.branch, { state: "updating", conflicts });
          }
          throw error;
        }
        // Out of the queue whatever the record does; at once, so that its ticket never reads ended with nothing to merge.
        try {
          mark();
        } catch (error) {
          console.error("abandoned test not recorded on its ticket:", error instanceof Error ? error.message : error);
        }
        // Never tested, its migrations never ran here.
        if (tested.passes > 0 && migrations.length > 0) await abandoned.add({ projectId, branch: entry.branch, worktree, migrations, abandonedAt: clock.now() });
        await branches.remove(projectId, entry.branch);
      }),

    // `workbench` FR-79, `project` BR-60: « Merger sans test », at once when the checkout is free, else once it is.
    mergeUntested: (projectId: string, worktree: string, isQuotaOverride = false): Promise<{ landing: "started" | "queued" }> =>
      act(projectId, async () => {
        const entry = projects.landingEntry(projectId, worktree);
        const lock = (await testQueue.locksOf(projectId))(entry);
        if (lock !== null) throw lockedChoice(lock);
        const shown = entryIn(await land.landings(projectId), worktree);
        assertReviewed(shown, worktree);
        // As the launch says it, before the choice moves.
        if (shown?.isLaunched === true) throw new ConflictError("landing_launched", `A landing session was already launched for the commit of ${worktree}`);
        if (shown?.isOrphan === true) throw new ConflictError("landing_orphan", `git records no worktree at the folder of ${worktree}`);
        if (shown?.status !== "ready" && shown?.stall !== "interrupted") throw new ConflictError("landing_not_ready", `The entry ${worktree} is ${entry.status}`);
        const tested = await underTest(projectId);
        const isHeldUp = (tested !== null && tested.state !== "merge-failed") || (await isLandingRunning(projectId));
        // A launch that would be refused moves nothing.
        if (!isHeldUp) await launches.assertSetupLaunchable(isQuotaOverride, mergeOf(projectId, worktree));
        await testQueue.setForEntry(projectId, worktree, false);
        if (!isHeldUp) {
          await land.launchLanding(projectId, worktree, isQuotaOverride);
          return { landing: "started" };
        }
        await ask(projectId, entry.branch);
        return { landing: "queued" };
      }),

    askMerge: async (projectId: string, worktree: string): Promise<void> => ask(projectId, projects.landingEntry(projectId, worktree).branch),

    // Run by the server's timer and the tests by hand; an action under way goes first.
    async tick(): Promise<void> {
      for (const projectId of projectIds()) {
        if (acting.has(projectId)) continue;
        try {
          await testQueue.oneAtATime(projectId, () => tickOf(projectId));
        } catch (error) {
          console.warn(`tests of ${projectId} not followed:`, error instanceof Error ? error.message : error);
        }
      }
    },
  };
}

export type TestRunService = ReturnType<typeof createTestRunService>;
