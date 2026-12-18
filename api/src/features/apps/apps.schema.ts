import { z } from "zod";
import { problemDetailsSchema } from "../../shared/errors.js";
import { registry } from "../../shared/openapi.js";
import { serverStateSchema } from "../servers/servers.schema.js";

export const NAME_MAX = 60;
export const DESCRIPTION_MAX = 140;

export const appSchema = z
  .object({
    projectId: z.string(),
    projectName: z.string(),
    component: z.string(),
    // The person's name for it, null for the default « {projet} · {composant} » (`apps` FR-02, FR-05).
    name: z.string().nullable(),
    description: z.string().nullable(),
    // Off by default (`apps` FR-05).
    isShown: z.boolean(),
    url: z.string().nullable(),
    state: serverStateSchema,
    startedAt: z.string().nullable(),
    // A crash's last log line.
    lastLine: z.string().nullable(),
    // `server` BR-10: its demo runs, or it runs « Lancé ailleurs »: « Ouvrir » alone (`apps` FR-04).
    isLocked: z.boolean(),
    // `server` BR-08: a worktree holds the project's fixed ports: no start, worded as `servers` FR-08 (`apps` FR-04).
    heldBy: z.object({ branch: z.string().nullable(), components: z.array(z.string()) }).nullable(),
    // `server` BR-04: the open session whose server « Arrêter » would stop, asked first (`apps` FR-03); null when none.
    stopSession: z.object({ component: z.string(), sessionId: z.string().nullable(), sessionTitle: z.string().nullable() }).nullable(),
  })
  .meta({ id: "App" });

export const appsResponseSchema = z.object({ apps: z.array(appSchema) }).meta({ id: "AppsResponse" });
// `apps` FR-07: isEmbeddable false when the app's own headers forbid another page to show it (X-Frame-Options, CSP
// frame-ancestors); proxyPort, the loopback port that serves such an app without them, null when it has none.
export const appFrameSchema = z.object({ isEmbeddable: z.boolean(), proxyPort: z.number().int().nullable() }).meta({ id: "AppFrame" });

const NAME = /^[\w.-]{1,100}$/;
export const appParamsSchema = z.object({ project: z.string().min(1), component: z.string().regex(NAME) });
export const appStopSchema = z.object({
  // `server` BR-04: the person confirmed stopping an open session's server.
  isConfirmed: z.boolean().optional(),
});
export const appSettingsInputSchema = z.object({
  isShown: z.boolean().optional(),
  // Trimmed; empty gives the default back.
  name: z.string().trim().max(NAME_MAX).optional(),
  description: z.string().trim().max(DESCRIPTION_MAX).optional(),
});

export type App = z.infer<typeof appSchema>;
export type AppsResponse = z.infer<typeof appsResponseSchema>;
export type AppFrame = z.infer<typeof appFrameSchema>;
export type AppStop = z.infer<typeof appStopSchema>;
export type AppSettingsInput = z.infer<typeof appSettingsInputSchema>;

const problem = (description: string) => ({ description, content: { "application/problem+json": { schema: problemDetailsSchema } } });
const json = (description: string, schema: z.ZodType) => ({ description, content: { "application/json": { schema } } });

registry.registerPath({ method: "get", path: "/v1/apps", summary: "Every app: a front with a serve command of a project's base checkout, its state and the person's settings", responses: { 200: json("The apps", appsResponseSchema) } });
registry.registerPath({
  method: "get",
  path: "/v1/apps/{project}/{component}/frame",
  summary: "Whether the app lets Selo Ops show it inside its own page, read from the headers its URL answers with",
  request: { params: appParamsSchema },
  responses: { 200: json("Embeddable or not, and the proxy that shows a refusing app; an app that does not answer counts as embeddable", appFrameSchema), 404: problem("No such app") },
});
registry.registerPath({
  method: "post",
  path: "/v1/apps/{project}/{component}/start",
  summary: "Starts an app and the components it needs on its base checkout, through the servers' start",
  request: { params: appParamsSchema },
  responses: {
    204: { description: "Started" },
    403: problem("A Host or an Origin that is not allowed"),
    404: problem("No such app"),
    409: problem("A locked or demo app (server_locked), fixed ports held by another checkout (fixed_ports_held, with `heldBy`; fixed_ports_slot), a port held by another program (port_held, with `held`)"),
    422: problem("selo-flow missing (plugin_missing) or too old (plugin_too_old)"),
    502: problem("The run failed (server_start_failed), its reason as the detail"),
  },
});
registry.registerPath({
  method: "post",
  path: "/v1/apps/{project}/{component}/stop",
  summary: "Stops an app and the components it needs that no other running component of its checkout needs",
  request: { params: appParamsSchema, body: { content: { "application/json": { schema: appStopSchema } } } },
  responses: {
    204: { description: "Stopped" },
    400: problem("Not valid"),
    403: problem("A Host or an Origin that is not allowed"),
    404: problem("No such app"),
    409: problem("A locked or demo app (server_locked), an open session's server not confirmed (session_server)"),
    502: problem("The stop failed (server_stop_failed), its reason as the detail"),
  },
});
registry.registerPath({
  method: "put",
  path: "/v1/apps/{project}/{component}/settings",
  summary: "Shows or hides an app, names it, describes it",
  request: { params: appParamsSchema, body: { content: { "application/json": { schema: appSettingsInputSchema } } } },
  responses: { 200: json("The app", appSchema), 400: problem("Not valid"), 403: problem("A Host or an Origin that is not allowed"), 404: problem("No such app") },
});
