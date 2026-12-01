import { ConflictError } from "../../shared/errors.js";
import { landingCommandOf, trainTitleOf } from "../launches/launches.prompt.js";
import type { LaunchedSession, LaunchSession } from "../launches/launches.schema.js";
import type { SessionsResponse } from "../sessions/sessions.schema.js";
import type { LandingsResponse } from "./projects.schema.js";
import type { ProjectService } from "./projects.service.js";

const byReadyAt = (a: { readyAt: string }, b: { readyAt: string }) => a.readyAt.localeCompare(b.readyAt);

// `workbench` FR-11, FR-35: the Dashboard Projet's two ways to land, the only ones (`dev-agent` BR-03): no landing starts
// on its own, whatever the mode.
export function createLandService({
  projects,
  launch,
  launchedLandings,
  isLandingStarting,
  runningLandingSession,
  stopInWorktrees,
}: {
  projects: Pick<ProjectService, "landingEntry" | "landings" | "rootOf">;
  // `workbench` FR-11: Selo Ops' launch (`session` BR-24), and the landing sessions it launched (`session` BR-47, BR-49).
  launch: (projectId: string, input: LaunchSession) => Promise<LaunchedSession>;
  // `list`: the sessions as the tick read them, else read again.
  launchedLandings: (list?: SessionsResponse) => Promise<{ sessionId: string; worktree: string; worktreePath: string; sha: string }[]>;
  // `workbench` FR-11: a landing launch of the project under way, its session not known yet.
  isLandingStarting: (projectId: string) => boolean;
  // `workbench` FR-11, FR-25: the landing session of the project running now, if any.
  runningLandingSession: (projectId: string) => Promise<string | null>;
  // `session` BR-26: the CLI sessions of the worktrees landed, their turn ended, stopped once the landing started.
  stopInWorktrees: (paths: string[]) => Promise<void>;
}) {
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
      const launchedList = await launchedLandings();
      const launched = new Set(launchedList.map((l) => `${l.worktreePath}@${l.sha}`));
      const runningId = await runningLandingSession(projectId);
      // `workbench` FR-25: a release train's worktrees, in the order it lands them (`session` BR-56).
      const running = launchedList.filter((l) => l.sessionId === runningId);
      return {
        entries: entries.map((e) => ({ ...e, isLaunched: launched.has(`${e.path}@${e.sha}`) })),
        skippedFiles,
        isLandingRunning: runningId !== null || isLandingStarting(projectId),
        runningLanding: running[0] === undefined ? null : { sessionId: running[0].sessionId, worktree: running[0].worktree, worktrees: running.map((l) => l.worktree) },
      };
    },

    // `workbench` FR-11: the landing session of a « Prêt » entry, not orphan, started in the project's checkout in auto mode,
    // whatever the mode and the dev agent; the launch refuses a second one for the same commit (`session` BR-49).
    // `session` BR-68: `isQuotaOverride`, the person's « lancer quand même ».
    async launchLanding(projectId: string, worktree: string, isQuotaOverride?: boolean): Promise<LaunchedSession> {
      const entry = projects.landingEntry(projectId, worktree);
      if (entry.isOrphan) throw new ConflictError("landing_orphan", "git records no worktree at the entry's folder");
      if (entry.status !== "ready") throw new ConflictError("landing_not_ready", `The entry is ${entry.status}`);
      return launchAndRelease(projectId, { folder: projects.rootOf(projectId), command: landingCommandOf(entry.worktree), title: `Land ${entry.worktree}`, isAutoMode: true, landing: entry.worktree, ...(isQuotaOverride === true ? { isQuotaOverride } : {}) }, [entry.path]);
    },

    // `session` BR-56, `workbench` FR-35: one landing session for several « Prêt » entries, oldest first, started in the
    // project's checkout in auto mode, whatever the mode and the dev agent; the launch checks each entry.
    async launchTrain(projectId: string, worktrees: string[], isQuotaOverride?: boolean): Promise<LaunchedSession> {
      const entries = worktrees.map((w) => projects.landingEntry(projectId, w)).sort(byReadyAt);
      const names = entries.map((e) => e.worktree);
      return launchAndRelease(projectId, { folder: projects.rootOf(projectId), command: landingCommandOf(names), title: trainTitleOf(names), isAutoMode: true, landing: names, ...(isQuotaOverride === true ? { isQuotaOverride } : {}) }, entries.map((e) => e.path));
    },
  };
}

export type LandService = ReturnType<typeof createLandService>;
