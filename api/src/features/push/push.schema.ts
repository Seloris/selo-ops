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

// app FR-05, FR-07, sessions-live FR-42: the states that notify, the flagged sessions and those of them whose switch is on.
export const notifyChoiceSchema = z
  .object({
    // `to-validate`: « Proposition à valider », a researcher whose proposal waits (`researcher` BR-05).
    states: z.array(z.union([sessionStateSchema, z.literal("to-validate")])).max(20),
    flagged: sessionIds,
    // Kept only for a flagged session or a kept agent (`dev-agent` BR-01, `researcher` BR-01).
    notify: sessionIds,
  })
  .meta({ id: "NotifyChoice" });

export type PushDevice = z.infer<typeof pushDeviceSchema>;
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
  summary: "The states that notify, the flagged sessions and their switches, the same on every device",
  responses: { 200: choiceResponse },
});

registry.registerPath({
  method: "put",
  path: "/v1/notify",
  summary: "Replace the notify choice; a switch of a session neither flagged nor a dev agent is dropped",
  request: { body: { content: { "application/json": { schema: notifyChoiceSchema } } } },
  responses: { 200: choiceResponse, 400: problem("An unknown state, or a malformed list") },
});
