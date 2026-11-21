import { ConflictError } from "../../shared/errors.js";
import { landingCommandOf } from "../launches/launches.prompt.js";
import type { LaunchedSession, LaunchSession } from "../launches/launches.schema.js";
import { LANDS_SENT, LANDS_SENT_MAX, sentKeysOf, sentSchema, storeOf } from "../sessions/sessions.orchestrators.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import type { LandingsResponse } from "./projects.schema.js";
import type { ProjectService } from "./projects.service.js";

// `dev-agent` BR-07: what the dev agent is told to do with a worktree to land: land it now (`auto`), ask the person first
// (`manual`, `supervised`), or the person's yes from the Dashboard Projet's « Merger » (`workbench` FR-04).
export type LandHow = "now" | "ask" | "yes";

export interface Land {
  worktree: string;
  sha: string;
  branch: string;
  subject: string;
  how: LandHow;
}

export type SeloMode = "manual" | "supervised" | "auto";

// `workbench` FR-04: the entries whose « Merger » was sent, `{project}:{worktree}@{sha}`.
const LANDS_REQUESTED = "devAgentLandsRequested";
const keyOf = (projectId: string, e: { worktree: string; sha: string }) => `${projectId}:${e.worktree}@${e.sha}`;
const lastSentOf = (sent: Set<string>, key: string) => (sent.has(`${key}:now`) ? "now" : sent.has(`${key}:ask`) ? "ask" : null);

export function createLandService({
  appSettings,
  projects,
  devAgentsByProject,
  modeOf,
  queueLand,
  launch,
  launchedLandings,
  isLandingStarting,
  runningLandingSession,
  isDevAgentOff,
  relaunchLands,
}: {
  appSettings: Pick<AppSettingsRepository, "read" | "write">;
  projects: Pick<ProjectService, "readyLandings" | "landingEntry" | "landings" | "rootOf">;
  devAgentsByProject: () => Promise<Record<string, string>>;
  // `settings` BR-08: the project's effective SELO_MODE.
  modeOf: (projectId: string) => SeloMode;
  queueLand: (devAgentId: string, land: Land) => Promise<unknown>;
  // `workbench` FR-11: Selo Ops' launch (`session` BR-24), and the landing sessions it launched (`session` BR-47, BR-49).
  launch: (projectId: string, input: LaunchSession) => Promise<LaunchedSession>;
  launchedLandings: () => Promise<{ sessionId: string; worktree: string; worktreePath: string; sha: string }[]>;
  // `workbench` FR-11: a landing launch of the project under way, its session not known yet.
  isLandingStarting: (projectId: string) => boolean;
  // `workbench` FR-11, FR-25: the landing session of the project running now, if any.
  runningLandingSession: (projectId: string) => Promise<string | null>;
  // `workbench` FR-34: the dev agent switched off (`dev-agent` BR-06), and its lands queued again, resumed when stopped.
  isDevAgentOff: (projectId: string) => Promise<boolean>;
  relaunchLands: (devAgentId: string, lands: { key: string; land: Land }[]) => Promise<{ added: number; isResumed: boolean }>;
}) {
  const landOf = (e: { worktree: string; sha: string; branch: string; subject: string }, how: LandHow): Land => ({ worktree: e.worktree, sha: e.sha, branch: e.branch, subject: e.subject, how });

  const requested = storeOf(appSettings, LANDS_REQUESTED, sentSchema, []);
  // Read only: the orchestrator queue writes it (`dev-agent` BR-07).
  const sentKeys = async () => sentKeysOf(sentSchema.safeParse(await appSettings.read(LANDS_SENT)).data ?? []);
  const launchedKeys = async () => new Set((await launchedLandings()).map((l) => `${l.worktreePath}@${l.sha}`));
  // `dev-agent` BR-07: a project's « Prêt » entries whose landing session was not launched, each with its land event; the
  // mode in the key, so that an entry sent `ask`, then switched to `auto`, is sent its `now` once.
  const landsOf = (projectId: string, ready: { worktree: string; sha: string; branch: string; subject: string; path: string }[], launched: Set<string>) => {
    const how: LandHow = modeOf(projectId) === "auto" ? "now" : "ask";
    return ready.filter((e) => !launched.has(`${e.path}@${e.sha}`)).map((e) => ({ key: `${keyOf(projectId, e)}:${how}`, land: landOf(e, how) }));
  };

  return {
    // `workbench` FR-02, FR-04, FR-25: the entries, each with its « Merger » sent and the last event sent for its commit, and
    // the landing running now.
    async landings(projectId: string): Promise<LandingsResponse> {
      const { entries, skippedFiles } = projects.landings(projectId);
      const sent = await sentKeys();
      const launchedList = await launchedLandings();
      const launched = new Set(launchedList.map((l) => `${l.worktreePath}@${l.sha}`));
      const runningId = await runningLandingSession(projectId);
      const running = launchedList.find((l) => l.sessionId === runningId);
      const listed = new Set(entries.map((e) => keyOf(projectId, e)));
      // A yes is forgotten once its entry goes or its commit changes.
      const asked = new Set(await requested((keys) => keys.filter((k) => !k.startsWith(`${projectId}:`) || listed.has(k))));
      return {
        entries: entries.map((e) => ({ ...e, isRequested: asked.has(keyOf(projectId, e)), lastSent: lastSentOf(sent, keyOf(projectId, e)), isLaunched: launched.has(`${e.path}@${e.sha}`) })),
        skippedFiles,
        isLandingRunning: runningId !== null || isLandingStarting(projectId),
        runningLanding: running === undefined ? null : { sessionId: running.sessionId, worktree: running.worktree },
      };
    },

    // `workbench` FR-04: the person's yes, an event of its own, once per commit; refused where « Merger » does not show.
    async land(projectId: string, worktree: string): Promise<void> {
      const entry = projects.landingEntry(projectId, worktree);
      if (entry.isOrphan) throw new ConflictError("landing_orphan", "git records no worktree at the entry's folder");
      if (entry.status !== "ready") throw new ConflictError("landing_not_ready", `The entry is ${entry.status}`);
      const key = keyOf(projectId, entry);
      // `dev-agent` BR-07: an entry sent `ask` before a switch to `auto` keeps its « Merger » until its `now` goes.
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

    // `workbench` FR-11: the landing session of a « Prêt » entry, not orphan, started in the project's checkout in auto mode,
    // whatever the mode and the dev agent; the launch refuses a second one for the same commit (`session` BR-49).
    async launchLanding(projectId: string, worktree: string): Promise<LaunchedSession> {
      const entry = projects.landingEntry(projectId, worktree);
      if (entry.isOrphan) throw new ConflictError("landing_orphan", "git records no worktree at the entry's folder");
      if (entry.status !== "ready") throw new ConflictError("landing_not_ready", `The entry is ${entry.status}`);
      return launch(projectId, { folder: projects.rootOf(projectId), command: landingCommandOf(entry.worktree), title: `Land ${entry.worktree}`, isAutoMode: true, landing: entry.worktree });
    },

    // `dev-agent` BR-07: on the watch's tick, each « Prêt » entry, not orphan, of a project with a recorded dev agent, whose
    // landing session was not launched yet (`session` BR-49); `key` tells one worktree, commit and mode from another.
    async pending(): Promise<{ key: string; devAgentId: string; land: Land }[]> {
      const byProject = await devAgentsByProject();
      const ids = new Set(Object.keys(byProject));
      if (ids.size === 0) return [];
      const launched = await launchedKeys();
      return projects.readyLandings(ids).flatMap(({ projectId, entries }) => {
        const devAgentId = byProject[projectId];
        return devAgentId === undefined ? [] : landsOf(projectId, entries, launched).map((l) => ({ ...l, devAgentId }));
      });
    },

    // `workbench` FR-34: the land events Selo Ops sends on its own (`dev-agent` BR-07), sent again for each entry waiting,
    // never for one launched, the dev agent resumed when it reads « Arrêtée »; refused where the button is disabled.
    async relaunch(projectId: string): Promise<{ count: number; isResumed: boolean }> {
      const devAgentId = (await devAgentsByProject())[projectId];
      if (devAgentId === undefined) throw new ConflictError("no_dev_agent", "No dev agent is recorded for this project");
      if (await isDevAgentOff(projectId)) throw new ConflictError("agent_disabled", "The dev agent is switched off");
      if ((await runningLandingSession(projectId)) !== null || isLandingStarting(projectId)) throw new ConflictError("landing_running", "A landing session of the project runs");
      const ready = projects.readyLandings(new Set([projectId])).flatMap((g) => g.entries);
      // An entry the person said yes to (« Merger », FR-04) is sent their yes again, never a question they already answered.
      const asked = new Set(await requested((keys) => keys));
      const lands = landsOf(projectId, ready, await launchedKeys()).map((l) => (asked.has(keyOf(projectId, l.land)) ? { ...l, land: { ...l.land, how: "yes" as const } } : l));
      if (lands.length === 0) throw new ConflictError("nothing_waiting", "No « Prêt » entry waits for its landing");
      const { added, isResumed } = await relaunchLands(devAgentId, lands);
      return { count: added, isResumed };
    },
  };
}

export type LandService = ReturnType<typeof createLandService>;
