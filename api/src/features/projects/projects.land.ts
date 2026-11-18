import { ConflictError } from "../../shared/errors.js";
import type { ProjectService } from "./projects.service.js";

// `dev-agent` BR-07: what the dev agent is told to do with a worktree to land: land it now (`auto`), ask the person first
// (`manual`, `supervised`), or the person's yes from the Atelier's « Lander » (`workbench` FR-04).
export type LandHow = "now" | "ask" | "yes";

export interface Land {
  worktree: string;
  sha: string;
  branch: string;
  subject: string;
  how: LandHow;
}

export type SeloMode = "manual" | "supervised" | "auto";

export function createLandService({
  projects,
  devAgentsByProject,
  modeOf,
  queueLand,
}: {
  projects: Pick<ProjectService, "readyLandings" | "landingEntry">;
  devAgentsByProject: () => Promise<Record<string, string>>;
  // `settings` BR-08: the project's effective SELO_MODE.
  modeOf: (projectId: string) => SeloMode;
  queueLand: (devAgentId: string, land: Land) => Promise<unknown>;
}) {
  const landOf = (e: { worktree: string; sha: string; branch: string; subject: string }, how: LandHow): Land => ({ worktree: e.worktree, sha: e.sha, branch: e.branch, subject: e.subject, how });

  return {
    // `workbench` FR-04: the person's yes, an event of its own; refused where « Lander » does not show.
    async land(projectId: string, worktree: string): Promise<void> {
      const entry = projects.landingEntry(projectId, worktree);
      if (entry.isOrphan) throw new ConflictError("landing_orphan", "The entry's worktree is gone");
      if (entry.status !== "ready") throw new ConflictError("landing_not_ready", `The entry is ${entry.status}`);
      if (modeOf(projectId) === "auto") throw new ConflictError("landing_mode_auto", "In mode auto the dev agent lands on its own");
      const devAgentId = (await devAgentsByProject())[projectId];
      if (devAgentId === undefined) throw new ConflictError("no_dev_agent", "No dev agent is recorded for this project");
      // `dev-agent` BR-06: switched off, the yes is kept for it.
      await queueLand(devAgentId, landOf(entry, "yes"));
    },

    // `dev-agent` BR-07: on the watch's tick, each « Prêt » entry, not orphan, of a project with a recorded dev agent;
    // `key` tells one worktree and commit from another.
    async pending(): Promise<{ key: string; devAgentId: string; land: Land }[]> {
      const byProject = await devAgentsByProject();
      const ids = new Set(Object.keys(byProject));
      if (ids.size === 0) return [];
      return projects.readyLandings(ids).flatMap(({ projectId, entries }) => {
        const devAgentId = byProject[projectId];
        if (devAgentId === undefined || entries.length === 0) return [];
        const how: LandHow = modeOf(projectId) === "auto" ? "now" : "ask";
        return entries.map((e) => ({ key: `${projectId}:${e.worktree}@${e.sha}`, devAgentId, land: landOf(e, how) }));
      });
    },
  };
}

export type LandService = ReturnType<typeof createLandService>;
