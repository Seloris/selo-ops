import { z } from "zod";
import { problemDetailsSchema } from "../../shared/errors.js";
import { registry } from "../../shared/openapi.js";
import { seenServiceSchema } from "./servers.settings.js";

// `server` BR-01: as the selo plugin records it; null when nothing says (a server « Lancé ailleurs », one never started).
export const startedBySchema = z
  .object({
    kind: z.enum(["selo-ops", "session", "terminal"]),
    sessionId: z.string().nullable(),
    // The session's name, else its first request; null when the export no longer holds it.
    sessionTitle: z.string().nullable(),
    // False once the session ended or left the export (`servers` FR-03, FR-06).
    isSessionOpen: z.boolean(),
    // False once the session is archived or left the export: its launcher then reads « (terminée) » (`servers` FR-03).
    isSessionLinkable: z.boolean(),
  })
  .meta({ id: "ServerStartedBy" });

export const serverStateSchema = z.enum(["running", "starting", "stopped", "crashed"]).meta({ id: "ServerState" });

const givenUpSchema = z.object({ at: z.string(), failures: z.number().int(), durationMs: z.number().int(), line: z.string().nullable() });

const runSchema = {
  state: serverStateSchema,
  // The exit's code, or "signal" when the process was killed; null while it runs or never ran.
  exitCode: z.union([z.number(), z.string()]).nullable(),
  // A crash's last log line.
  lastLine: z.string().nullable(),
  startedAt: z.string().nullable(),
  exitedAt: z.string().nullable(),
  startedBy: startedBySchema.nullable(),
  // `server` BR-06: « Garder lancé », and once given up after 5 failures, when, in how long and on which line.
  isKeepAlive: z.boolean(),
  givenUp: givenUpSchema.nullable(),
  // A run record names a log for it (`servers` FR-11).
  hasLog: z.boolean(),
};

export const serverSchema = z
  .object({
    name: z.string(),
    url: z.string().nullable(),
    port: z.number().int().nullable(),
    ...runSchema,
    // `server` BR-10: its demo runs: read only.
    isDemo: z.boolean(),
    // `server` BR-05: « Lancé ailleurs »: the process listening on its port, from inside the checkout.
    foreign: z.object({ pid: z.number().int(), program: z.string().nullable(), folder: z.string() }).nullable(),
    // `server` BR-07: whether it reloads by itself, whether that is a guess from its command, and « Relancer sur changement ».
    reloads: z.boolean(),
    isRestartOnChange: z.boolean(),
    // « Code modifié depuis le démarrage »: the files git tracks under its folder changed since it started.
    changes: z.object({ count: z.number().int(), folder: z.string(), newestAt: z.string() }).nullable(),
    // The services it needs that do not run (`servers` FR-05).
    missingServices: z.array(z.string()),
  })
  .meta({ id: "Server" });

export const checkoutSchema = z
  .object({
    root: z.string(),
    branch: z.string().nullable(),
    isBase: z.boolean(),
    // The worktree's name, the last segment of its folder; null for the base checkout.
    worktree: z.string().nullable(),
    // The last slot its runs took; null before any.
    slot: z.number().int().nullable(),
    // `server` BR-08: it holds a fixed-ports project's ports; else the checkout that does and its running servers, none when it
    // holds the instance with its app stopped (BR-12: its branch under test).
    holdsPorts: z.boolean(),
    heldBy: z.object({ branch: z.string().nullable(), components: z.array(z.string()) }).nullable(),
    // `server` BR-10: Selo Ops' own reserved ports answering, on its own checkout only.
    desktopPorts: z.array(z.number().int()),
    // `server` BR-01: none when the checkout's manifest cannot be read.
    servers: z.array(serverSchema),
    // Why its manifest cannot be read, null when it can.
    error: z.string().nullable(),
  })
  .meta({ id: "ServerCheckout" });

export const serviceSchema = z
  .object({
    name: z.string(),
    url: z.string(),
    port: z.number().int(),
    ...runSchema,
    // Answering with no live record: started outside selo, reused, never stopped.
    isOutside: z.boolean(),
    usedBy: z.array(z.string()),
  })
  .meta({ id: "ProjectService" });

export const seenServiceStateSchema = z
  .object({ name: z.string(), port: z.number().int().nullable(), windowsService: z.string().nullable(), processName: z.string().nullable(), isRunning: z.boolean() })
  .meta({ id: "SeenServiceState" });

export const serversProjectSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    root: z.string(),
    // `servers` FR-13: no selo.yaml in its base checkout, or one that cannot be read.
    manifest: z.enum(["ok", "missing", "error"]),
    error: z.string().nullable(),
    // `server` BR-08: from its selo.yaml or forced in Selo Ops.
    fixedPorts: z.boolean(),
    isFixedPortsForced: z.boolean(),
    // `server` BR-12, `servers` FR-08: the session whose browser test has the project's one instance: no server starts meanwhile.
    instanceTurn: z.object({ sessionId: z.string(), sessionTitle: z.string().nullable() }).nullable(),
    checkouts: z.array(checkoutSchema),
    services: z.array(serviceSchema),
    seenServices: z.array(seenServiceStateSchema),
  })
  .meta({ id: "ServersProject" });

export const serversResponseSchema = z
  .object({
    projects: z.array(serversProjectSchema),
    // `app` FR-03: crashed servers and services, a given-up « Garder lancé » included.
    crashedCount: z.number().int(),
  })
  .meta({ id: "ServersResponse" });

const NAME = /^[\w.-]{1,100}$/;
export const serversParamsSchema = z.object({ id: z.string().min(1) });
export const serverActionSchema = z.object({
  // A checkout's folder as the page gives it; null for the project's services.
  checkout: z.string().min(1).nullable(),
  names: z.array(z.string().regex(NAME)).min(1).max(30),
  // `servers` FR-06, FR-07: the person confirmed a stop of a session's server, or a take-over.
  isConfirmed: z.boolean().optional(),
  // `servers` FR-07: a take-over's confirmed pid per name, in `names`' order; a pid that changed since is refused.
  pids: z.array(z.number().int().positive()).max(30).optional(),
});
export const projectServerSettingsSchema = z.object({
  isFixedPortsForced: z.boolean().optional(),
  seenServices: z.array(seenServiceSchema).max(30).optional(),
  // A component's « Se recompile seul »; null gives the guess back.
  reloads: z.object({ name: z.string().regex(NAME), value: z.boolean().nullable() }).optional(),
});
export const serverSettingsSchema = z.object({
  checkout: z.string().min(1).nullable(),
  name: z.string().regex(NAME),
  isKeepAlive: z.boolean().optional(),
  isRestartOnChange: z.boolean().optional(),
});
export const serverLogQuerySchema = z.object({ checkout: z.string().min(1).optional(), name: z.string().regex(NAME) });

export const serverLogSchema = z
  .object({
    state: serverStateSchema,
    command: z.string().nullable(),
    folder: z.string(),
    port: z.number().int().nullable(),
    // The latest 500 lines, read only.
    lines: z.array(z.string()),
    // Selo Ops' own lines, from the record's times.
    events: z.array(z.object({ at: z.string(), kind: z.enum(["start", "stop", "crash"]), exitCode: z.union([z.number(), z.string()]).nullable(), startedBy: startedBySchema.nullable() })),
  })
  .meta({ id: "ServerLog" });

export const projectServerSettingsResponseSchema = z
  .object({
    isFixedPortsForced: z.boolean(),
    isFixedPortsInManifest: z.boolean(),
    components: z.array(z.object({ name: z.string(), reloads: z.boolean(), isGuess: z.boolean() })),
    seenServices: z.array(seenServiceSchema),
    // `server` BR-09: known dev services running on the machine, declared nowhere.
    suggestedServices: z.array(z.object({ name: z.string(), port: z.number().int() })),
  })
  .meta({ id: "ProjectServerSettings" });

export type Server = z.infer<typeof serverSchema>;
export type ServerCheckout = z.infer<typeof checkoutSchema>;
export type ProjectServiceRow = z.infer<typeof serviceSchema>;
export type ServersProject = z.infer<typeof serversProjectSchema>;
export type ServersResponse = z.infer<typeof serversResponseSchema>;
export type ServerStartedBy = z.infer<typeof startedBySchema>;
export type ServerLog = z.infer<typeof serverLogSchema>;
export type ServerAction = z.infer<typeof serverActionSchema>;
export type ProjectServerSettingsInput = z.infer<typeof projectServerSettingsSchema>;
export type ServerSettingsInput = z.infer<typeof serverSettingsSchema>;
export type ProjectServerSettingsResponse = z.infer<typeof projectServerSettingsResponseSchema>;

const problem = (description: string) => ({ description, content: { "application/problem+json": { schema: problemDetailsSchema } } });
const json = (description: string, schema: z.ZodType) => ({ description, content: { "application/json": { schema } } });
const actionRefusals = {
  400: problem("A checkout or a name that is not valid"),
  403: problem("A Host or an Origin that is not allowed"),
  404: problem("No such project, checkout or server"),
  409: problem("A locked or demo server (server_locked), a session's server not confirmed (session_server), a take-over not confirmed or without a pid per name (confirmation_needed), its process changed since the confirmation or Selo Ops' own (pid_changed), fixed ports held by another checkout (fixed_ports_held, with `heldBy`), a browser test's turn on the instance (instance_in_test) or fixed ports forced off slot 0 (fixed_ports_slot), its port held by another program (port_held, with `held`), nothing to take over (not_foreign)"),
  422: problem("selo-flow missing (plugin_missing) or older than 3.13.0 (plugin_too_old)"),
  502: problem("The run failed (server_start_failed, server_stop_failed), its reason as the detail"),
};

registry.registerPath({ method: "get", path: "/v1/servers", summary: "Every project's servers per checkout, its services and the seen ones, read from the selo plugin's run records", responses: { 200: json("The servers", serversResponseSchema) } });
for (const [action, summary] of [
  ["start", "Starts servers of a checkout (or services) through the installed selo plugin's run.mjs, launched by Selo Ops"],
  ["stop", "Stops servers of a checkout (or services) through run.mjs --stop"],
  ["restart", "Stops then starts servers of a checkout (or services)"],
  ["take-over", "Stops the processes of servers « Lancé ailleurs » of a checkout, then starts them through Selo Ops"],
] as const)
  registry.registerPath({ method: "post", path: `/v1/servers/{id}/${action}`, summary, request: { params: serversParamsSchema, body: { content: { "application/json": { schema: serverActionSchema } } } }, responses: { 204: { description: "Done" }, ...actionRefusals } });
registry.registerPath({ method: "get", path: "/v1/servers/{id}/log", summary: "A server's or a service's latest 500 log lines and Selo Ops' own events", request: { params: serversParamsSchema, query: serverLogQuerySchema }, responses: { 200: json("Its log", serverLogSchema), 404: problem("No such project, checkout or server") } });
registry.registerPath({ method: "get", path: "/v1/servers/{id}/settings", summary: "A project's server settings and the dev services suggested", request: { params: serversParamsSchema }, responses: { 200: json("Its settings", projectServerSettingsResponseSchema), 404: problem("No such project") } });
registry.registerPath({ method: "put", path: "/v1/servers/{id}/settings", summary: "Changes a project's forced fixed ports, seen services or a component's reload", request: { params: serversParamsSchema, body: { content: { "application/json": { schema: projectServerSettingsSchema } } } }, responses: { 200: json("Its settings", projectServerSettingsResponseSchema), 400: problem("Not valid"), 403: problem("A Host or an Origin that is not allowed"), 404: problem("No such project or component") } });
registry.registerPath({ method: "put", path: "/v1/servers/{id}/server-settings", summary: "Changes a server's « Garder lancé » or « Relancer sur changement »", request: { params: serversParamsSchema, body: { content: { "application/json": { schema: serverSettingsSchema } } } }, responses: { 204: { description: "Saved" }, 400: problem("Not valid"), 403: problem("A Host or an Origin that is not allowed"), 404: problem("No such project, checkout or server") } });
