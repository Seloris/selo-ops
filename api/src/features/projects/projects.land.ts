import { ConflictError } from "../../shared/errors.js";
import { LANDS_SENT, LANDS_SENT_MAX, sentKeysOf, sentSchema, storeOf } from "../sessions/sessions.orchestrators.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import type { LandingsResponse } from "./projects.schema.js";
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

// `workbench` FR-04: the entries whose « Lander » was sent, `{project}:{worktree}@{sha}`.
const LANDS_REQUESTED = "devAgentLandsRequested";
const keyOf = (projectId: string, e: { worktree: string; sha: string }) => `${projectId}:${e.worktree}@${e.sha}`;
const lastSentOf = (sent: Set<string>, key: string) => (sent.has(`${key}:now`) ? "now" : sent.has(`${key}:ask`) ? "ask" : null);

export function createLandService({
  appSettings,
  projects,
  devAgentsByProject,
  modeOf,
  queueLand,
}: {
  appSettings: Pick<AppSettingsRepository, "read" | "write">;
  projects: Pick<ProjectService, "readyLandings" | "landingEntry" | "landings">;
  devAgentsByProject: () => Promise<Record<string, string>>;
  // `settings` BR-08: the project's effective SELO_MODE.
  modeOf: (projectId: string) => SeloMode;
  queueLand: (devAgentId: string, land: Land) => Promise<unknown>;
}) {
  const landOf = (e: { worktree: string; sha: string; branch: string; subject: string }, how: LandHow): Land => ({ worktree: e.worktree, sha: e.sha, branch: e.branch, subject: e.subject, how });

  const requested = storeOf(appSettings, LANDS_REQUESTED, sentSchema, []);
  // Read only: the orchestrator queue writes it (`dev-agent` BR-07).
  const sentKeys = async () => sentKeysOf(sentSchema.safeParse(await appSettings.read(LANDS_SENT)).data ?? []);

  return {
    // `workbench` FR-02, FR-04: the entries, each with its « Lander » sent and the last event sent for its commit.
    async landings(projectId: string): Promise<LandingsResponse> {
      const { entries, skippedFiles } = projects.landings(projectId);
      const sent = await sentKeys();
      const listed = new Set(entries.map((e) => keyOf(projectId, e)));
      // A yes is forgotten once its entry goes or its commit changes.
      const asked = new Set(await requested((keys) => keys.filter((k) => !k.startsWith(`${projectId}:`) || listed.has(k))));
      return {
        entries: entries.map((e) => ({ ...e, isRequested: asked.has(keyOf(projectId, e)), lastSent: lastSentOf(sent, keyOf(projectId, e)) })),
        skippedFiles,
      };
    },

    // `workbench` FR-04: the person's yes, an event of its own, once per commit; refused where « Lander » does not show.
    async land(projectId: string, worktree: string): Promise<void> {
      const entry = projects.landingEntry(projectId, worktree);
      if (entry.isOrphan) throw new ConflictError("landing_orphan", "git records no worktree at the entry's folder");
      if (entry.status !== "ready") throw new ConflictError("landing_not_ready", `The entry is ${entry.status}`);
      const key = keyOf(projectId, entry);
      // `dev-agent` BR-07: an entry sent `ask` before a switch to `auto` keeps its « Lander » until its `now` goes.
      if (modeOf(projectId) === "auto" && lastSentOf(await sentKeys(), key) !== "ask") throw new ConflictError("landing_mode_auto", "In mode auto the dev agent lands on its own");
      const devAgentId = (await devAgentsByProject())[projectId];
      if (devAgentId === undefined) throw new ConflictError("no_dev_agent", "No dev agent is recorded for this project");
      // Checked and recorded in one change, so that a double click queues one yes.
      let isNew = false;
      await requested((keys) => {
        if (keys.includes(key)) return keys;
        isNew = true;
        return [...keys, key].slice(-LANDS_SENT_MAX);
      });
      if (!isNew) return;
      try {
        // `dev-agent` BR-06: switched off, the yes is kept for it.
        await queueLand(devAgentId, landOf(entry, "yes"));
      } catch (error) {
        await requested((keys) => keys.filter((k) => k !== key));
        throw error;
      }
    },

    // `dev-agent` BR-07: on the watch's tick, each « Prêt » entry, not orphan, of a project with a recorded dev agent;
    // `key` tells one worktree, commit and mode from another.
    async pending(): Promise<{ key: string; devAgentId: string; land: Land }[]> {
      const byProject = await devAgentsByProject();
      const ids = new Set(Object.keys(byProject));
      if (ids.size === 0) return [];
      return projects.readyLandings(ids).flatMap(({ projectId, entries }) => {
        const devAgentId = byProject[projectId];
        if (devAgentId === undefined || entries.length === 0) return [];
        const how: LandHow = modeOf(projectId) === "auto" ? "now" : "ask";
        // The mode in the key: an entry sent `ask`, then switched to `auto`, is sent its `now` once.
        return entries.map((e) => ({ key: `${keyOf(projectId, e)}:${how}`, devAgentId, land: landOf(e, how) }));
      });
    },
  };
}

export type LandService = ReturnType<typeof createLandService>;
