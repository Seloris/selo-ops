import { z } from "zod";
import { problemDetailsSchema } from "../../shared/errors.js";
import { registry } from "../../shared/openapi.js";
import { BUG_ID_PATTERN } from "../bugs/bugs.schema.js";
import { NAME_MAX, sessionStateSchema } from "../sessions/sessions.schema.js";

export const PARALLELISM_MAX = 5;
// `task-queue` BR-01: a title as a session's name takes it; a request bounded as a launch's command, its options added.
export const TITLE_MAX = NAME_MAX;
export const REQUEST_MAX = 19_900;

// `task-queue` BR-02: « En file », « En cours », « À merger », « Mergée », « À voir ».
export const TASK_STATES = ["queued", "running", "to-land", "landed", "to-check"] as const;
// Why a task reads « À voir »: its start failed (`error` gives the code), its session id never came, its session ended
// with nothing to land.
export const TO_CHECK_REASONS = ["failed", "unknown-session", "done", "stopped", "archived", "gone"] as const;

export const queueParamsSchema = z.object({ id: z.string().min(1) });
export const taskParamsSchema = z.object({ id: z.string().min(1), task: z.uuid() });

export const queueTaskSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    request: z.string(),
    origin: z.enum(["typed", "idea", "bug"]),
    // The idea's key in the Atelier's address, or the bug's id; null for a typed task.
    originKey: z.string().nullable(),
    state: z.enum(TASK_STATES),
    reason: z.enum(TO_CHECK_REASONS).nullable(),
    // The problem's code of a refused or failed start.
    error: z.string().nullable(),
    createdAt: z.iso.datetime(),
    startedAt: z.iso.datetime().nullable(),
    sessionId: z.string().nullable(),
    // Its session's state as the sessions list gives it, null before its start or with its session not listed.
    sessionState: sessionStateSchema.nullable(),
  })
  .meta({ id: "QueueTask" });

export const queueResponseSchema = z
  .object({
    // `workbench` FR-13: « En cours » and « À merger » first, then « En file » in their order, then « À voir » and « Mergée ».
    tasks: z.array(queueTaskSchema),
    // The tasks holding a place (`task-queue` BR-02).
    places: z.number().int(),
    parallelism: z.number().int().min(0).max(PARALLELISM_MAX),
    // `settings` BR-05: the queue waits while « Lancer les sessions en CLI » is off.
    isCliLaunch: z.boolean(),
  })
  .meta({ id: "QueueResponse" });

export const parallelismBodySchema = z.strictObject({ parallelism: z.number().int().min(0).max(PARALLELISM_MAX) });

export const addTaskBodySchema = z
  .strictObject({
    title: z.string().trim().max(TITLE_MAX).optional(),
    request: z.string().trim().min(1).max(REQUEST_MAX),
    // `workbench` FR-16, `bugs` FR-10: the idea or the bug it was made from; none for a typed task.
    origin: z
      .discriminatedUnion("kind", [
        z.strictObject({ kind: z.literal("idea"), key: z.string().regex(/^[A-Za-z0-9-]{1,100}$/) }),
        z.strictObject({ kind: z.literal("bug"), key: z.string().regex(BUG_ID_PATTERN) }),
      ])
      .optional(),
  })
  .meta({ id: "AddQueueTask" });

export const moveBodySchema = z.strictObject({ direction: z.enum(["up", "down"]) });

export type QueueTaskView = z.infer<typeof queueTaskSchema>;
export type QueueResponse = z.infer<typeof queueResponseSchema>;
export type AddTask = z.infer<typeof addTaskBodySchema>;

const problem = (description: string) => ({
  description,
  content: { "application/problem+json": { schema: problemDetailsSchema } },
});

registry.registerPath({
  method: "get",
  path: "/v1/projects/{id}/queue",
  summary: "The project's task queue: its tasks with their state, the places held and « Tâches en parallèle »",
  request: { params: queueParamsSchema },
  responses: {
    200: { description: "The queue", content: { "application/json": { schema: queueResponseSchema } } },
    404: problem("No such project"),
  },
});

registry.registerPath({
  method: "put",
  path: "/v1/projects/{id}/queue/parallelism",
  summary: "Set the project's « Tâches en parallèle », 0 for « En pause »; a lower value stops no task",
  request: { params: queueParamsSchema, body: { content: { "application/json": { schema: parallelismBodySchema } } } },
  responses: {
    204: { description: "Saved" },
    400: problem("Not an integer from 0 to 5"),
    404: problem("No such project"),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/queue/tasks",
  summary: "Add a task at the end of the project's queue, typed or made from an idea or a bug",
  request: { params: queueParamsSchema, body: { content: { "application/json": { schema: addTaskBodySchema } } } },
  responses: {
    201: { description: "The task added", content: { "application/json": { schema: queueTaskSchema } } },
    400: problem("An empty or too long request, a too long title, or an invalid origin"),
    404: problem("No such project, or no such bug"),
    409: problem("A task made from that idea or bug is « En file », « En cours » or « À merger » (already_queued), or the bug is not open (bug_not_open)"),
    422: problem("A bug put in another project's queue than Selo Ops' own (bug_fix_elsewhere)"),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/queue/tasks/{task}/move",
  summary: "Move a task « En file » one place up or down among the tasks « En file »",
  request: { params: taskParamsSchema, body: { content: { "application/json": { schema: moveBodySchema } } } },
  responses: {
    204: { description: "Moved, or already first or last (nothing changed)" },
    400: problem("Not up nor down"),
    404: problem("No such project, or no such task in its queue"),
    409: problem("The task is started (task_started)"),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/queue/tasks/{task}/requeue",
  summary: "Put a task « À voir » back at the end of the queue, its next start a new session",
  request: { params: taskParamsSchema },
  responses: {
    204: { description: "Back in the queue" },
    404: problem("No such project, or no such task in its queue"),
    409: problem("The task is not « À voir » (task_not_to_check)"),
  },
});

registry.registerPath({
  method: "delete",
  path: "/v1/projects/{id}/queue/tasks/{task}",
  summary: "Remove a task from the queue; a started one's session and worktree stay, its place frees",
  request: { params: taskParamsSchema },
  responses: {
    204: { description: "Removed" },
    404: problem("No such project, or no such task in its queue"),
  },
});

registry.registerPath({
  method: "delete",
  path: "/v1/projects/{id}/queue/landed",
  summary: "Remove every « Mergée » task of the queue",
  request: { params: queueParamsSchema },
  responses: {
    204: { description: "Removed" },
    404: problem("No such project"),
  },
});
