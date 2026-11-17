import { join } from "node:path";
import { z } from "zod";
import type { Clock } from "../../shared/clock.js";
import type { LaunchService } from "../launches/launches.service.js";
import type { ProjectService } from "../projects/projects.service.js";
import type { SessionNameRepository, WorkerRunRepository } from "../sessions/sessions.repository.js";
import type { Session, SessionsResponse } from "../sessions/sessions.schema.js";
import type { SessionService } from "../sessions/sessions.service.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import { WORKER_TITLE, workerPromptOf, type WorkerEvent } from "./workers.prompt.js";

export interface WorkerConfig {
  // Selo Ops' own checkout: the repository the running API comes from.
  root: string;
  // The API's own address, for the worker's sub-sessions (`worker` BR-05).
  apiUrl: string;
  // `worker` BR-08: the proposal log, written by the worker itself.
  logFile: string;
}

const WORKER = "worker";
const eventSchema = z.object({
  sessionId: z.string(),
  project: z.string(),
  folder: z.string(),
  state: z.enum(["job-done", "stopped"]),
  request: z.string().nullable(),
  transcript: z.string().nullable(),
  exportFile: z.string().nullable(),
});
// The worker's current session and the events it has not been sent yet, kept across restarts.
const stateSchema = z.object({ sessionId: z.string().nullable(), events: z.array(eventSchema) });
type WorkerState = z.infer<typeof stateSchema>;

// `session` BR-28: the states whose turn ended: the batch it was sent is handled.
const HANDLED_STATES = new Set<Session["state"]>(["awaiting-commit", "turn-ended", "job-done", "stopped"]);
// A session missing from one read (a file locked for a moment) is still there: gone after two reads in a row.
const MISSING_TICKS = 2;
// A failed start is tried again a minute later, never on every tick.
const RETRY_MS = 60_000;

const isEvent = (s: Session): s is Session & { state: WorkerEvent["state"] } => s.state === "job-done" || (s.state === "stopped" && !s.isStopped);
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function createWorkerService({
  appSettings,
  sessions,
  projects,
  launches,
  names,
  runs,
  opsDir,
  config,
  clock,
}: {
  appSettings: Pick<AppSettingsRepository, "read" | "write" | "isCliLaunch" | "isWorkerCheck">;
  sessions: Pick<SessionService, "stop" | "archive" | "transcriptOf">;
  projects: Pick<ProjectService, "projectIdOf">;
  launches: Pick<LaunchService, "launch">;
  names: Pick<SessionNameRepository, "save">;
  runs: Pick<WorkerRunRepository, "save">;
  opsDir: string;
  config: WorkerConfig;
  clock: Clock;
}) {
  const readState = async (): Promise<WorkerState> => stateSchema.safeParse(await appSettings.read(WORKER)).data ?? { sessionId: null, events: [] };

  const eventOf = async (s: Session & { state: WorkerEvent["state"] }, projectNames: Map<string, string>): Promise<WorkerEvent> => ({
    sessionId: s.id,
    project: projectNames.get(s.projectId) ?? s.projectId,
    folder: s.folder,
    state: s.state,
    request: s.request,
    transcript: await sessions.transcriptOf(s.id),
    exportFile: s.isOutsideSelo ? null : join(opsDir, "sessions", `${s.id}.json`),
  });

  // `worker` BR-02: stopped once a switch goes off; BR-07: archived (stopped first) once its batch is handled, so that no
  // past worker stays listed « Arrêtée ».
  const end = async (id: string, how: "stop" | "archive") => {
    try {
      await sessions[how](id);
      return true;
    } catch (error) {
      console.error(`worker not ${how === "stop" ? "stopped" : "archived"}:`, messageOf(error));
      return false;
    }
  };

  return {
    // The « Vérificateur » on the watch's tick (`worker` BR-02, BR-03, BR-07): `changed` are the sessions whose state the
    // watch saw change since its last read, none at its baseline.
    watch() {
      let currentId: string | null = null;
      let missing = 0;
      let retryAt = 0;
      return {
        // `worker` BR-05: the session whose question the push raises whatever the bell.
        sessionId: () => currentId,
        async tick(list: SessionsResponse, changed: Session[]): Promise<void> {
          const state = await readState();
          currentId = state.sessionId;
          const worker = list.sessions.find((s) => s.id === state.sessionId);
          missing = state.sessionId !== null && worker === undefined ? missing + 1 : 0;
          const isOpen = worker !== undefined && !worker.isClosed && !worker.isArchived && worker.state !== "stopped";
          const isOn = (await appSettings.isWorkerCheck()) && (await appSettings.isCliLaunch());
          const now = clock.now().getTime();
          if (!isOn) {
            if (isOpen && worker.canStop && now >= retryAt && !(await end(worker.id, "stop"))) retryAt = now + RETRY_MS;
            // Nothing is kept for a worker that does not run: switched on again, it starts from new events only.
            if (state.events.length > 0) await appSettings.write(WORKER, { ...state, events: [] });
            return;
          }
          const projectNames = new Map(list.projects.map((p) => [p.id, p.name]));
          const added = await Promise.all(changed.flatMap((s) => (s.id !== state.sessionId && isEvent(s) ? [eventOf(s, projectNames)] : [])));
          const events = [...state.events, ...added];
          const save = (next: WorkerState) => appSettings.write(WORKER, next);
          if (events.length === 0) return;
          // `worker` BR-06: a worker at work or waiting on its question is not sent a batch; one missing from a single read neither.
          const isBusy = (isOpen && !HANDLED_STATES.has(worker.state)) || (state.sessionId !== null && worker === undefined && missing < MISSING_TICKS);
          if (isBusy || now < retryAt) {
            if (added.length > 0) await save({ ...state, events });
            return;
          }
          // `worker` BR-07: its context emptied before the next batch, by a fresh session.
          if (isOpen && !(await end(worker.id, "archive"))) {
            retryAt = now + RETRY_MS;
            await save({ ...state, events });
            return;
          }
          const projectId = projects.projectIdOf(config.root);
          const { prompt, sent } = workerPromptOf({ folder: config.root, projectId: projectId ?? "", apiUrl: config.apiUrl, logFile: config.logFile }, events);
          try {
            if (projectId === null) throw new Error(`the export lists no project for ${config.root}`);
            const launched = await launches.launch(projectId, { folder: config.root, command: prompt, title: WORKER_TITLE, isAutoMode: true });
            currentId = launched.sessionId;
            missing = 0;
            // A worker Claude Code did not name cannot be followed: the events left wait a minute, never a worker per tick.
            if (launched.sessionId === null) retryAt = now + RETRY_MS;
            await save({ sessionId: launched.sessionId, events: events.slice(sent) });
            // `worker` BR-09: written to the store directly, the worker not being listed yet; a failure leaves it unnamed, never relaunched.
            if (launched.sessionId !== null) {
              await names.save({ sessionId: launched.sessionId, name: WORKER_TITLE, updatedAt: clock.now() }).catch((error: unknown) => console.error("worker not named:", messageOf(error)));
              // `worker` BR-10: the same way, a failure leaves the session an ordinary one.
              await runs.save({ sessionId: launched.sessionId, startedAt: clock.now() }).catch((error: unknown) => console.error("worker run not recorded:", messageOf(error)));
            }
          } catch (error) {
            console.error("worker not started:", messageOf(error));
            retryAt = now + RETRY_MS;
            await save({ ...state, events });
          }
        },
      };
    },
  };
}
