import { randomUUID } from "node:crypto";
import type { Clock } from "../../shared/clock.js";
import { AppError, ConflictError, NotFoundError } from "../../shared/errors.js";
import type { BugService } from "../bugs/bugs.service.js";
import { queueCommandOf } from "../launches/launches.prompt.js";
import type { LaunchedSession, LaunchSession, QueuedSession } from "../launches/launches.schema.js";
import type { LaunchService } from "../launches/launches.service.js";
import type { ProjectService } from "../projects/projects.service.js";
import type { QueuedSessionRow, SessionsResponse } from "../sessions/sessions.schema.js";
import type { SessionNextLaunchRepository } from "../sessions/sessions.repository.js";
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
  // A free session never reads « Job done »: its turn's end frees the place, a reply takes it again.
  if (session.state === "turn-ended") return toCheck("turn-ended");
  if (session.state === "stopped") return toCheck("stopped");
  return { state: "running", reason: null };
}

// `workbench` FR-13: « En cours » and « À merger » first, then « En file » in their order, then « À voir », then « Mergée ».
const RANK: Record<QueueTaskView["state"], number> = { running: 0, "to-land": 0, queued: 1, "to-check": 2, landed: 3 };

// `task-queue` BR-04: only the project's own dev agent's child, never a landing nor an orchestrator.
const isQueueable = (input: LaunchSession, devAgentId: string | undefined) =>
  input.landing === undefined && input.isOrchestrator !== true && devAgentId !== undefined && input.parentSessionId === devAgentId;

export function createQueueService({
  tasks,
  projects,
  sessions,
  launches,
  bugs,
  appSettings,
  nextLaunches,
  devAgents,
  clock,
}: {
  tasks: QueueRepository;
  projects: Pick<ProjectService, "rootOf" | "worktreeFacts" | "projectIdsHolding">;
  sessions: Pick<SessionService, "list">;
  launches: Pick<LaunchService, "launch" | "assertLaunchable">;
  bugs: Pick<BugService, "assertFixable">;
  appSettings: Pick<AppSettingsRepository, "isCliLaunch">;
  nextLaunches: Pick<SessionNextLaunchRepository, "save">;
  // `dev-agent` BR-10: the recorded dev agents (`/v1/projects` id → session id) and the works handed to them.
  devAgents: {
    byProject: () => Promise<Record<string, string>>;
    handOff: (devAgentId: string, work: { request: string; bugId: string | null }) => Promise<unknown>;
    isBugWaiting: (bugId: string) => Promise<boolean>;
  };
  clock: Clock;
}) {
  // Check-and-add per project under one lock, so that two launches never take the last place together; never held across
  // a launch, a claimed task holding its place already (BR-02).
  // shortcut: a lock of this API process only, Selo Ops running one; upgrade if it ever runs several.
  const locks = new Map<string, Promise<unknown>>();
  const locked = <T>(projectId: string, fn: () => Promise<T>): Promise<T> => {
    const run = (locks.get(projectId) ?? Promise.resolve()).then(fn, fn);
    locks.set(
      projectId,
      run.catch(() => undefined),
    );
    return run;
  };

  // Each task with its state, its place while « En file » and its launcher, in the project's order; throws 404 for no such project.
  const read = async (projectId: string, list?: SessionsResponse) => {
    const facts = projects.worktreeFacts(projectId);
    const rows = await tasks.list(projectId);
    const byId = new Map((list ?? (await sessions.list())).sessions.map((s) => [s.id, s]));
    const now = clock.now();
    let queued = 0;
    return rows.map((task) => {
      const session = task.sessionId === null ? undefined : byId.get(task.sessionId);
      const state = stateOf(task, session, facts, now);
      const launcherSession = task.launcher === null || task.launcher === "person" ? undefined : byId.get(task.launcher);
      return {
        task,
        session,
        ...state,
        position: state.state === "queued" ? ++queued : null,
        launcher: task.launcher === "person" ? ("person" as const) : launcherSession?.isDevAgent === true ? ("dev-agent" as const) : ("orchestrator" as const),
        launcherName: launcherSession?.name ?? null,
      };
    });
  };
  type Read = Awaited<ReturnType<typeof read>>;
  const taskOf = async (projectId: string, taskId: string) => {
    const found = (await read(projectId)).find((t) => t.task.id === taskId);
    if (found === undefined) throw new NotFoundError("Task", taskId);
    return found;
  };
  // `task-queue` BR-04: a place free and no task « En file » before it; « En pause » keeps every one waiting.
  const hasRoom = async (projectId: string, all: Read) => !all.some((t) => t.state === "queued") && all.filter(holdsPlace).length < (await tasks.parallelism(projectId));

  const viewOf = ({ task, session, state, reason, position, launcher, launcherName }: Read[number]): QueueTaskView => ({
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
    launcher,
    launcherName,
    position,
  });

  // `task-queue` BR-03: a typed task's, an idea's or a bug's launch, derived at its start (a 0.23 launch's too).
  const launchOf = (projectId: string, task: QueueTask): LaunchSession =>
    task.launch ?? {
      folder: projects.rootOf(projectId),
      command: queueCommandOf(task.request),
      title: task.title,
      name: task.title,
      isAutoMode: true,
      ...(task.origin === "bug" && task.originKey !== null ? { bugId: task.originKey } : {}),
    };

  // `task-queue` BR-03: a claimed task started through the launch with its settings; refused or failed, « À voir » with its code.
  const start = async (projectId: string, task: QueueTask) => {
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
      const { bugId, ...input } = launchOf(projectId, task);
      const launched = await launches.launch(projectId, { ...input, ...(bugId !== undefined && isOpenBug(bugId) ? { bugId } : {}) });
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
        devAgentId: (await devAgents.byProject())[projectId] ?? null,
      };
    },

    async setParallelism(projectId: string, parallelism: number): Promise<void> {
      projects.rootOf(projectId);
      await tasks.setParallelism(projectId, parallelism);
    },

    // `dev-agent` BR-10, `workbench` FR-14, FR-16, `bugs` FR-05: a typed task, an idea or a bug's fix handed to the project's
    // dev agent, which starts it as its child, so that it goes through the queue (BR-04); a bug's fix once while it waits
    // there, « En file » or holding a place.
    async add(projectId: string, input: AddTask): Promise<{ devAgentId: string }> {
      const origin = input.origin;
      projects.rootOf(projectId);
      const devAgentId = (await devAgents.byProject())[projectId];
      if (devAgentId === undefined) throw new ConflictError("no_dev_agent", "The project has no dev agent to hand the work to");
      const bugId = origin?.kind === "bug" ? origin.key : null;
      const title = input.title?.trim() ?? "";
      const work = { request: title === "" ? input.request : `${title}: ${input.request}`, bugId };
      if (bugId === null) {
        await devAgents.handOff(devAgentId, work);
        return { devAgentId };
      }
      bugs.assertFixable(bugId, projectId);
      // Under the project's lock: two hand-offs of one bug at once never both see it free.
      await locked(projectId, async () => {
        const all = await read(projectId);
        const isQueued = all.some((t) => (t.task.launch?.bugId === bugId || (t.task.origin === "bug" && t.task.originKey === bugId)) && (t.state === "queued" || holdsPlace(t)));
        if (isQueued || (await devAgents.isBugWaiting(bugId))) throw new ConflictError("already_queued", "A fix of this bug already waits for the dev agent or in the queue");
        await devAgents.handOff(devAgentId, work);
      });
      return { devAgentId };
    },

    // `task-queue` BR-04: a dev agent's own child: started at once while a place is free and none waits before it, else
    // « En file », answered with its place; a start failing at once leaves no task and keeps its error; any other launch
    // starts as before, never counted.
    async launch(projectId: string, input: LaunchSession): Promise<{ started: LaunchedSession } | { queued: QueuedSession }> {
      if (!isQueueable(input, (await devAgents.byProject())[projectId])) return { started: await launches.launch(projectId, input) };
      await launches.assertLaunchable(projectId, input);
      const { isFromPerson, ...launch } = input;
      const { task, position } = await locked(projectId, async () => {
        const all = await read(projectId);
        // A bug's fix waits once: its bug turns « lancé » only at its start (`bug-monitor` BR-09).
        if (launch.bugId !== undefined && all.some((t) => (t.task.launch?.bugId === launch.bugId || (t.task.origin === "bug" && t.task.originKey === launch.bugId)) && (t.state === "queued" || holdsPlace(t))))
          throw new ConflictError("already_queued", "A fix of this bug is already in the queue");
        const isNow = await hasRoom(projectId, all);
        const now = clock.now();
        const added = await tasks.add({
          id: randomUUID(),
          projectId,
          title: titleOf(launch.name, launch.title),
          request: launch.command,
          origin: "launch",
          originKey: null,
          launch,
          launcher: isFromPerson === true ? "person" : launch.parentSessionId || null,
          createdAt: now,
          ...(isNow ? { startedAt: now } : {}),
        });
        return { task: added, position: isNow ? null : all.filter((t) => t.state === "queued").length + 1 };
      });
      if (position === null) {
        let launched: LaunchedSession;
        try {
          launched = await launches.launch(projectId, launch);
        } catch (error) {
          await tasks.remove([task.id]);
          throw error;
        }
        await tasks.started(task.id, { sessionId: launched.sessionId, error: null });
        return { started: launched };
      }
      // sessions-live FR-89: « Déjà lancée » from its add; the task waits whatever the record does.
      if (launch.source !== undefined) {
        try {
          await nextLaunches.save({ ...launch.source, command: launch.command, place: "new", launchedAt: clock.now() });
        } catch (error) {
          console.error("next action launch not recorded:", error instanceof Error ? error.message : error);
        }
      }
      return { queued: { taskId: task.id, position } };
    },

    // `session` BR-51: every task « En file », each under the parent its launch names, for the sessions list.
    async queuedFor(list: SessionsResponse): Promise<QueuedSessionRow[]> {
      const placed = list.projects.flatMap((p) => {
        const folder = list.sessions.find((s) => s.projectId === p.id && !s.isOutsideSelo)?.folder;
        return folder === undefined ? [] : [{ id: p.id, folder }];
      });
      const targets = projects.projectIdsHolding(placed.map((x) => x.folder));
      const listIdOf = new Map(placed.map((x, i) => [targets[i], x.id]));
      const rows: QueuedSessionRow[] = [];
      for (const projectId of await tasks.projectsWithQueued()) {
        let all: Read;
        try {
          all = await read(projectId, list);
        } catch (error) {
          // A project gone from the export: its tasks wait unlisted; anything else is logged, the list served.
          if (!(error instanceof NotFoundError)) console.error("queued tasks not listed:", error instanceof Error ? error.message : error);
          continue;
        }
        for (const t of all) {
          if (t.position === null) continue;
          const launch = launchOf(projectId, t.task);
          rows.push({
            taskId: t.task.id,
            targetId: projectId,
            projectId: listIdOf.get(projectId) ?? null,
            folder: launch.folder,
            request: t.task.request,
            name: launch.name || t.task.title,
            launcher: t.launcher,
            launcherName: t.launcherName,
            parentId: launch.parentSessionId || launch.source?.sessionId || null,
            position: t.position,
            createdAt: t.task.createdAt.toISOString(),
          });
        }
      }
      return rows;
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
                const next = await locked(projectId, async () => {
                  const parallelism = await tasks.parallelism(projectId);
                  const all = await read(projectId, list);
                  const first = all.find((t) => t.state === "queued");
                  return first !== undefined && all.filter(holdsPlace).length < parallelism && (await tasks.claim(first.task.id, clock.now())) ? first.task : undefined;
                });
                if (next !== undefined) await start(projectId, next);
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
