import type { Clock } from "../../shared/clock.js";
import { ConflictError } from "../../shared/errors.js";
import { landingCommandOf, trainTitleOf } from "../launches/launches.prompt.js";
import type { LaunchedSession, LaunchSession } from "../launches/launches.schema.js";
import type { SessionsResponse } from "../sessions/sessions.schema.js";
import { isBranchName } from "../settings/settings.models.js";
import { isLanded } from "./projects.cleanup.js";
import { isEntryHeld, isLandingStalled } from "./projects.landings.js";
import { landingEntrySchema, type LandingEntry, type LandingsResponse } from "./projects.schema.js";
import type { ProjectService, ReadEntry } from "./projects.service.js";

const ON_BASE_CACHE_MS = 30_000;

const byReadyAt = (a: { readyAt: string }, b: { readyAt: string }) => a.readyAt.localeCompare(b.readyAt);

// `workbench` FR-11, FR-35: the Dashboard Projet's two ways to land, which the dev agent's tools (`dev-agent` BR-17) and
// Selo Ops' own landings (`settings` BR-30, `createAutoLanding`) go through too.
export function createLandService({
  projects,
  launch,
  launchedLandings,
  isLandingStarting,
  runningLandingSession,
  stopInWorktrees,
  validatedReviews,
  clock,
}: {
  projects: Pick<ProjectService, "baseOf" | "checkoutOn" | "landingEntry" | "landings" | "landsOn">;
  // `workbench` FR-11: Selo Ops' launch (`session` BR-24), and the landing sessions it launched (`session` BR-47, BR-49).
  launch: (projectId: string, input: LaunchSession) => Promise<LaunchedSession>;
  // `list`: the sessions as the tick read them, else read again.
  launchedLandings: (list?: SessionsResponse) => Promise<{ sessionId: string; worktree: string; worktreePath: string; sha: string }[]>;
  // `workbench` FR-11: a landing launch of the project (of that worktree, when named) under way, its session not known yet.
  isLandingStarting: (projectId: string, worktree?: string) => boolean;
  // `workbench` FR-11, FR-25: the landing session of the project running now, if any.
  runningLandingSession: (projectId: string) => Promise<string | null>;
  // `session` BR-26: the CLI sessions of the worktrees landed, their turn ended, stopped once the landing started.
  stopInWorktrees: (paths: string[]) => Promise<void>;
  // `project` BR-19: the entries' commits whose review the person validated (`entryKeyOf`).
  validatedReviews: () => Promise<ReadonlySet<string>>;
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
    const { root } = projects.baseOf(projectId);
    // `session` BR-90: on the branch the entry lands on, its target, which may not be the base.
    const base = projects.landsOn(projectId, e);
    const key = `${root} ${base} ${e.sha}`;
    let known = onBase.get(key);
    if (isLaunch || known === undefined || clock.now().getTime() - known.at >= ON_BASE_CACHE_MS) {
      known = { at: clock.now().getTime(), isOnBase: await isLanded(root, base, e.sha) };
      onBase.set(key, known);
    }
    return known.isOnBase ? "on_base" : "interrupted";
  };
  // `workbench` FR-11, FR-35: only a « Prêt » entry or an interrupted one (`project` BR-17), not orphan. landing.mjs and the
  // landing's step 4 take an entry « landing » as it is, so its file is never written here.
  const assertLaunchable = async (projectId: string, entries: ReadEntry[]) => {
    const orphan = entries.find((e) => e.isOrphan);
    if (orphan !== undefined) throw new ConflictError("landing_orphan", `git records no worktree at the folder of ${orphan.worktree}`);
    // `project` BR-19: « Retenu » until its review is validated, whoever asks (a train, the dev agent, Selo Ops' own tick).
    const validated = await validatedReviews();
    const held = entries.find((e) => isEntryHeld(e, validated));
    if (held !== undefined) throw new ConflictError("landing_held", `The work of ${held.worktree} waits for its review`);
    if (entries.every((e) => e.status === "ready")) return;
    const { rows } = await runningOf(projectId);
    for (const e of entries.filter((x) => x.status !== "ready")) {
      const stall = await stallOf(projectId, e, rows, true);
      if (stall === "on_base") throw new ConflictError("landing_on_base", `The work of ${e.worktree} is already on the base branch`);
      if (stall === null) throw new ConflictError("landing_not_ready", `The entry ${e.worktree} is ${e.status}`);
    }
  };
  // `settings` BR-31: the checkout holding the entries' branch, where landing.mjs lands them, and that branch when it is
  // not the base (the landing request then skips the project's own steps); a train's entries land on one branch.
  const placeOf = (projectId: string, entries: ReadEntry[]): { folder: string; target: string | null } => {
    // landing.mjs refuses to land an entry outside the checkout of its own `baseBranch`.
    const branch = entries[0]?.baseBranch ?? "";
    if (entries.some((e) => e.baseBranch !== branch)) throw new ConflictError("landing_targets_differ", "Ces travaux ne vont pas dans la même branche : merge-les un par un.");
    // The branch comes from a landing file and goes into the landing request's prompt: a name git takes, never `;`, `$`…
    if (!isBranchName(branch)) throw new ConflictError("landing_branch_invalid", `La branche de ${entries[0]?.worktree ?? ""} n'est pas un nom de branche valide.`);
    const { name, root } = projects.checkoutOn(projectId, branch);
    if (root === null) throw new ConflictError("target_not_checked_out", `Aucun dossier de ${name} n'a ${branch} d'extraite.`);
    const { baseBranch } = projects.baseOf(projectId);
    return { folder: root, target: branch === (baseBranch ?? branch) ? null : branch };
  };
  // `session` BR-26: after the launch, so that a refused one stops nothing; the landing session reaches its removal
  // of the worktrees minutes later.
  const launchAndRelease = async (projectId: string, input: LaunchSession, paths: string[]) => {
    const launched = await launch(projectId, input);
    // Not awaited: each stop may take its timeout, and a failure never fails the landing already started.
    void stopInWorktrees(paths).catch((error: unknown) => console.error("worktree sessions not stopped for the landing:", error instanceof Error ? error.message : error));
    return launched;
  };
  return {
    // `workbench` FR-25: the entries and the landing running now.
    async landings(projectId: string): Promise<LandingsResponse> {
      const { entries, skippedFiles } = projects.landings(projectId);
      const { launched: launchedList, sessionId: runningId, rows: running } = await runningOf(projectId);
      const launched = new Set(launchedList.map((l) => `${l.worktreePath}@${l.sha}`));
      const validated = await validatedReviews();
      return {
        entries: await Promise.all(
          entries.map(async (e) => {
            const stall = await stallOf(projectId, e, running);
            // `session` BR-49: the landing launched for an interrupted entry's commit ended before landing it.
            return landingEntrySchema.parse({ ...e, stall, isLaunched: stall === null && launched.has(`${e.path}@${e.sha}`), isHeld: isEntryHeld(e, validated) });
          }),
        ),
        skippedFiles,
        isLandingRunning: runningId !== null || isLandingStarting(projectId),
        runningLanding: running[0] === undefined ? null : { sessionId: running[0].sessionId, worktree: running[0].worktree, worktrees: running.map((l) => l.worktree) },
      };
    },

    // `workbench` FR-11: the landing session of a « Prêt » or interrupted entry, not orphan, started in the project's
    // checkout in auto mode, whatever the mode and the dev agent; the launch refuses a second one for the same commit (`session` BR-49).
    // `session` BR-68: `isQuotaOverride`, the person's « lancer quand même ».
    async launchLanding(projectId: string, worktree: string, isQuotaOverride?: boolean): Promise<LaunchedSession> {
      const entry = projects.landingEntry(projectId, worktree);
      await assertLaunchable(projectId, [entry]);
      const { folder, target } = placeOf(projectId, [entry]);
      return launchAndRelease(projectId, { folder, command: landingCommandOf(entry.worktree, target), title: `Land ${entry.worktree}`, isAutoMode: true, landing: entry.worktree, ...(isQuotaOverride === true ? { isQuotaOverride } : {}) }, [entry.path]);
    },

    // `session` BR-56, `workbench` FR-35: one landing session for several such entries, oldest first, started in the
    // project's checkout in auto mode, whatever the mode and the dev agent; any entry that cannot be landed refuses them all.
    async launchTrain(projectId: string, worktrees: string[], isQuotaOverride?: boolean): Promise<LaunchedSession> {
      const entries = worktrees.map((w) => projects.landingEntry(projectId, w)).sort(byReadyAt);
      await assertLaunchable(projectId, entries);
      const names = entries.map((e) => e.worktree);
      const { folder, target } = placeOf(projectId, entries);
      return launchAndRelease(projectId, { folder, command: landingCommandOf(names, target), title: trainTitleOf(names), isAutoMode: true, landing: names, ...(isQuotaOverride === true ? { isQuotaOverride } : {}) }, entries.map((e) => e.path));
    },
  };
}

export type LandService = ReturnType<typeof createLandService>;

// `settings` BR-30: Selo Ops' own landings, whose tick the server runs on a timer and the tests by hand: for each project
// whose « Merge » is « Seul quand rien n'attend », its oldest « Prêt » entry not orphan, launched nor held (`project` BR-19), while no landing of
// the project runs, through « Merger »'s own launch and refusals. A refusal or a failure is logged once, never thrown.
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
          const ready = (await land.landings(id)).entries.filter((e) => e.status === "ready" && !e.isOrphan && !e.isLaunched && !e.isHeld).sort(byReadyAt);
          // `settings` BR-31: an entry whose branch no checkout holds is refused before any launch, and the next one tried,
          // so that it never holds the queue; its refusal is logged once, as any.
          for (const [index, next] of ready.entries()) {
            try {
              await land.launchLanding(id, next.worktree);
              lastFailure.delete(id);
              break;
            } catch (error) {
              if (!(error instanceof ConflictError && (error.code === "target_not_checked_out" || error.code === "landing_branch_invalid")) || index === ready.length - 1) throw error;
            }
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (lastFailure.get(id) !== message) console.warn(`automatic landing of ${id} not started:`, message);
          lastFailure.set(id, message);
        }
      }
    },
  };
}
