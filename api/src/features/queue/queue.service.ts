import { randomUUID } from "node:crypto";
import type { Clock } from "../../shared/clock.js";
import { AppError, ConflictError, NotFoundError } from "../../shared/errors.js";
import type { BugService } from "../bugs/bugs.service.js";
import { queueCommandOf } from "../launches/launches.prompt.js";
import type { LaunchService } from "../launches/launches.service.js";
import type { ProjectService } from "../projects/projects.service.js";
import type { SessionsResponse } from "../sessions/sessions.schema.js";
import { WORKTREE_ROOT } from "../sessions/sessions.service.js";
import type { SessionService } from "../sessions/sessions.service.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import type { QueueRepository } from "./queue.repository.js";
import { TITLE_MAX, type AddTask, type QueueResponse, type QueueTaskView, type TO_CHECK_REASONS } from "./queue.schema.js";
import type { QueueTask } from "./queue.table.js";

type Session = SessionsResponse["sessions"][number];
type State = Pick<QueueTaskView, "state" | "reason">;
type Facts = ReturnType<ProjectService["worktreeFacts"]>;

// `session` BR-35: a launch whose session id stays unknown once it would have left the launched sessions' list.
export const UNKNOWN_SESSION_MS = 60 * 60 * 1000;

const toCheck = (reason: (typeof TO_CHECK_REASONS)[number]): State => ({ state: "to-check", reason });
const holdsPlace = (s: State) => s.state === "running" || s.state === "to-land";

// `task-queue` BR-01: its request cut at 80 characters when it has none.
export const titleOf = (title: string | undefined, request: string) => {
  const given = title?.trim() ?? "";
  if (given !== "") return given;
  const line = request.replace(/\s+/g, " ").trim();
  return line.length > TITLE_MAX ? `${line.slice(0, TITLE_MAX - 1)}…` : line;
};

// `task-queue` BR-02: a worktree's entry (whatever its status) before its removal, its removal before the session's end,
// so that a child the dev agent archived on « Job done » still holds its place while its work waits to land.
export function stateOf(task: QueueTask, session: Session | undefined, facts: Facts, now: Date): State {
  if (task.startedAt === null) return { state: "queued", reason: null };
  if (task.error !== null) return toCheck("failed");
  if (task.sessionId === null) return now.getTime() - task.startedAt.getTime() < UNKNOWN_SESSION_MS ? { state: "running", reason: null } : toCheck("unknown-session");
  const worktree = session === undefined ? undefined : WORKTREE_ROOT.exec(session.folder.replace(/\\/g, "/"))?.[0];
  if (worktree !== undefined) {
    if (facts.entryWorktrees.has(worktree.split("/").pop() ?? "")) return { state: "to-land", reason: null };
    // shortcut: a worktree removed by hand without landing also reads « Mergée », no record of its entry being kept; upgrade if seen.
    if (!facts.isRecorded(worktree)) return { state: "landed", reason: null };
  }
  if (session === undefined) return toCheck("gone");
  if (session.isArchived) return toCheck("archived");
  if (session.state === "job-done") return toCheck("done");
  if (session.state === "stopped") return toCheck("stopped");
  return { state: "running", reason: null };
}

// `workbench` FR-13: « En cours » and « À merger » first, then « En file » in their order, then « À voir », then « Mergée ».
const RANK: Record<QueueTaskView["state"], number> = { running: 0, "to-land": 0, queued: 1, "to-check": 2, landed: 3 };

export function createQueueService({
  tasks,
  projects,
  sessions,
  launches,
  bugs,
  appSettings,
  clock,
}: {
  tasks: QueueRepository;
  projects: Pick<ProjectService, "rootOf" | "worktreeFacts">;
  sessions: Pick<SessionService, "list">;
  launches: Pick<LaunchService, "launch">;
  bugs: Pick<BugService, "assertFixable">;
  appSettings: Pick<AppSettingsRepository, "isCliLaunch">;
  clock: Clock;
}) {
  // Each task with its state, in the project's order; throws 404 for no such project.
  const read = async (projectId: string, list?: SessionsResponse) => {
    const facts = projects.worktreeFacts(projectId);
    const rows = await tasks.list(projectId);
    const byId = new Map((list ?? (await sessions.list())).sessions.map((s) => [s.id, s]));
    const now = clock.now();
    return rows.map((task) => {
      const session = task.sessionId === null ? undefined : byId.get(task.sessionId);
      return { task, session, ...stateOf(task, session, facts, now) };
    });
  };
  const taskOf = async (projectId: string, taskId: string) => {
    const found = (await read(projectId)).find((t) => t.task.id === taskId);
    if (found === undefined) throw new NotFoundError("Task", taskId);
    return found;
  };

  const viewOf = ({ task, session, state, reason }: Awaited<ReturnType<typeof read>>[number]): QueueTaskView => ({
    id: task.id,
    title: task.title,
    request: task.request,
    origin: task.origin,
    originKey: task.originKey,
    state,
    reason,
    error: task.error,
    createdAt: task.createdAt.toISOString(),
    startedAt: task.startedAt?.toISOString() ?? null,
    sessionId: task.sessionId,
    sessionState: session?.state ?? null,
  });

  // `task-queue` BR-03: the first task « En file » started through the launch; refused or failed, « À voir » with its code.
  const start = async (projectId: string, task: QueueTask) => {
    if (!(await tasks.claim(task.id, clock.now()))) return;
    // A bug no longer open (« lancé » by this task's earlier try, or set by the person) leaves the task a plain one, never refused.
    const isOpenBug = (key: string) => {
      try {
        bugs.assertFixable(key, projectId);
        return true;
      } catch {
        return false;
      }
    };
    try {
      const launched = await launches.launch(projectId, {
        folder: projects.rootOf(projectId),
        command: queueCommandOf(task.request),
        title: task.title,
        name: task.title,
        isAutoMode: true,
        ...(task.origin === "bug" && task.originKey !== null && isOpenBug(task.originKey) ? { bugId: task.originKey } : {}),
      });
      await tasks.started(task.id, { sessionId: launched.sessionId, error: null });
    } catch (error) {
      await tasks.started(task.id, { sessionId: null, error: error instanceof AppError ? error.code : "unknown" });
    }
  };

  return {
    async queue(projectId: string): Promise<QueueResponse> {
      const all = await read(projectId);
      const sorted = all.map((t, i) => ({ t, i })).sort((a, b) => RANK[a.t.state] - RANK[b.t.state] || a.i - b.i);
      return {
        tasks: sorted.map(({ t }) => viewOf(t)),
        places: all.filter(holdsPlace).length,
        parallelism: await tasks.parallelism(projectId),
        isCliLaunch: await appSettings.isCliLaunch(),
      };
    },

    async setParallelism(projectId: string, parallelism: number): Promise<void> {
      projects.rootOf(projectId);
      await tasks.setParallelism(projectId, parallelism);
    },

    // `workbench` FR-14, FR-16, `bugs` FR-10: at the end of the file; an idea or a bug once while its task is not done.
    async add(projectId: string, input: AddTask): Promise<QueueTaskView> {
      const all = await read(projectId);
      const origin = input.origin;
      if (origin !== undefined) {
        if (origin.kind === "bug") bugs.assertFixable(origin.key, projectId);
        const isQueued = all.some((t) => t.task.origin === origin.kind && t.task.originKey === origin.key && (t.state === "queued" || holdsPlace(t)));
        if (isQueued) throw new ConflictError("already_queued", `A task made from this ${origin.kind} is already in the queue`);
      }
      const task = await tasks.add({ id: randomUUID(), projectId, title: titleOf(input.title, input.request), request: input.request, origin: origin?.kind ?? "typed", originKey: origin?.key ?? null, createdAt: clock.now() });
      return viewOf({ task, session: undefined, state: "queued", reason: null });
    },

    // `workbench` FR-15: one place among the tasks « En file »; first or last, nothing changes.
    async move(projectId: string, taskId: string, direction: "up" | "down"): Promise<void> {
      const { task, state } = await taskOf(projectId, taskId);
      if (state !== "queued") throw new ConflictError("task_started", "A started task keeps its place");
      const queued = (await tasks.list(projectId)).filter((t) => t.startedAt === null);
      const neighbour = queued[queued.findIndex((t) => t.id === task.id) + (direction === "up" ? -1 : 1)];
      if (neighbour !== undefined) await tasks.swap(task, neighbour);
    },

    async requeue(projectId: string, taskId: string): Promise<void> {
      const { task, state } = await taskOf(projectId, taskId);
      if (state !== "to-check") throw new ConflictError("task_not_to_check", "Only a task « À voir » goes back to the queue");
      await tasks.requeue(task);
    },

    // A started task's session and worktree stay.
    async remove(projectId: string, taskId: string): Promise<void> {
      await tasks.remove([(await taskOf(projectId, taskId)).task.id]);
    },

    async removeLanded(projectId: string): Promise<void> {
      await tasks.remove((await read(projectId)).filter((t) => t.state === "landed").map((t) => t.task.id));
    },

    // `task-queue` BR-03: on the watch's tick (`app` FR-15), one task per project below its « Tâches en parallèle ».
    watch() {
      return {
        async tick(list: SessionsResponse): Promise<void> {
          // A failure never costs the tick its other work.
          try {
            if (!(await appSettings.isCliLaunch())) return;
            for (const projectId of await tasks.projectsWithQueued()) {
              try {
                const parallelism = await tasks.parallelism(projectId);
                const all = await read(projectId, list);
                const next = all.find((t) => t.state === "queued");
                if (next !== undefined && all.filter(holdsPlace).length < parallelism) await start(projectId, next.task);
              } catch (error) {
                console.error("queued task not started:", error instanceof Error ? error.message : error);
              }
            }
          } catch (error) {
            console.error("task queue failed:", error instanceof Error ? error.message : error);
          }
        },
      };
    },
  };
}

export type QueueService = ReturnType<typeof createQueueService>;
