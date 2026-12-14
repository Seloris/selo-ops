import { z } from "zod";
import { problemDetailsSchema } from "../../shared/errors.js";
import { registry } from "../../shared/openapi.js";
import { sessionStateSchema } from "../sessions/sessions.schema.js";

export const pushKeySchema = z.object({ publicKey: z.string() }).meta({ id: "PushKey" });

// As the browser's PushSubscription.toJSON() gives it. The server posts to the endpoint: an https: URL only.
export const pushDeviceSchema = z
  .object({
    endpoint: z.url({ protocol: /^https$/ }).max(2_000),
    // Given by some browsers, never kept.
    expirationTime: z.number().nullable().optional(),
    keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
  })
  .meta({ id: "PushDevice" });

// shortcut: the ids of sessions gone from the export are never pruned, so past 2,000 flags every save is a 400; prune
// against the sessions if a person ever flags that many.
const sessionIds = z.array(z.string().min(1).max(200)).max(2_000);

// `to-validate`: « Proposition à valider », a research whose proposal waits (`researcher` BR-05); `awaiting-review`:
// « Review attendue » (`session` BR-87).
const notifyStates = z.array(z.union([sessionStateSchema, z.enum(["to-validate", "awaiting-review"])])).max(20);

// app FR-36: a project's own choice: « Personnalisé » (its states) or « Aucune » (its states kept for a later
// « Personnalisé »); a project with none follows « Par défaut ».
export const projectNotifySchema = z.object({ mode: z.enum(["custom", "none"]), states: notifyStates }).meta({ id: "ProjectNotify" });

// shortcut: projects gone from the export keep their choice, so past 500 choices every save is a 400; prune against the
// projects if a person ever sets that many.
const PROJECTS_MAX = 500;

// app FR-05, FR-07, FR-36, sessions-live FR-42: the states that notify by default (« Par défaut »), each project's own
// choice, the flagged sessions and those of them whose switch is on.
export const notifyChoiceSchema = z
  .object({
    states: notifyStates,
    // By project id; absent on a save from an interface built before it: the choice kept stays as it is.
    projects: z
      .record(z.string().min(1).max(1000), projectNotifySchema)
      .refine((projects) => Object.keys(projects).length <= PROJECTS_MAX, { message: `At most ${PROJECTS_MAX} projects` })
      .optional(),
    flagged: sessionIds,
    // Kept only for a flagged session or a kept agent (`dev-agent` BR-01, `researcher` BR-01).
    notify: sessionIds,
  })
  .meta({ id: "NotifyChoice" });

// app FR-35: a notification raised, as raised: its state (a dev agent's « En attente » included, `dev-agent` BR-09),
// its project's name and its title then (`session` BR-75). A to-do's reminder (`life` BR-03) has the state `reminder`,
// its to-do's id as `sessionId`, an empty `projectId`, its Area's or project's name as `projectName` (empty when not
// filed) and its to-do's title.
export const notificationSchema = z
  .object({
    id: z.number().int(),
    sessionId: z.string(),
    projectId: z.string(),
    projectName: z.string(),
    state: z.union([sessionStateSchema, z.enum(["to-validate", "awaiting-review", "waiting", "paused", "reminder"])]),
    title: z.string(),
    createdAt: z.iso.datetime(),
    isRead: z.boolean(),
  })
  .meta({ id: "Notification" });

export const notificationsSchema = z.object({ notifications: z.array(notificationSchema) }).meta({ id: "Notifications" });
export const notificationParamsSchema = z.object({ id: z.coerce.number().int().positive().max(2_147_483_647) });

export type PushDevice = z.infer<typeof pushDeviceSchema>;
export type Notification = z.infer<typeof notificationSchema>;
export type NotifyChoice = z.infer<typeof notifyChoiceSchema>;

const problem = (description: string) => ({
  description,
  content: { "application/problem+json": { schema: problemDetailsSchema } },
});
const choiceResponse = { description: "The notify choice", content: { "application/json": { schema: notifyChoiceSchema } } };

registry.registerPath({
  method: "get",
  path: "/v1/push/key",
  summary: "The VAPID public key a device subscribes with, generated on first need",
  responses: { 200: { description: "The public key, base64url", content: { "application/json": { schema: pushKeySchema } } } },
});

registry.registerPath({
  method: "post",
  path: "/v1/push/devices",
  summary: "Register a device for web push, or update its keys",
  request: { body: { content: { "application/json": { schema: pushDeviceSchema } } } },
  responses: { 204: { description: "The device is registered" }, 400: problem("An endpoint that is no https: URL, or missing keys") },
});

registry.registerPath({
  method: "get",
  path: "/v1/notify",
  summary: "The states that notify by default, each project's own choice, the flagged sessions and their switches, the same on every device",
  responses: { 200: choiceResponse },
});

registry.registerPath({
  method: "put",
  path: "/v1/notify",
  summary: "Replace the notify choice; a switch of a session neither flagged nor a dev agent is dropped, absent projects keep the stored ones",
  request: { body: { content: { "application/json": { schema: notifyChoiceSchema } } } },
  responses: { 200: choiceResponse, 400: problem("An unknown state, or a malformed list") },
});

registry.registerPath({
  method: "get",
  path: "/v1/notifications",
  summary: "The last 50 notifications raised, newest first, with their read state, the same on every device",
  responses: { 200: { description: "The notifications", content: { "application/json": { schema: notificationsSchema } } } },
});

registry.registerPath({
  method: "post",
  path: "/v1/notifications/{id}/read",
  summary: "Mark one notification read; an unknown or already read one changes nothing",
  request: { params: notificationParamsSchema },
  responses: { 204: { description: "Marked read" }, 400: problem("An id that is no positive integer") },
});

registry.registerPath({
  method: "post",
  path: "/v1/notifications/read",
  summary: "Mark every notification read",
  responses: { 204: { description: "All marked read" } },
});
