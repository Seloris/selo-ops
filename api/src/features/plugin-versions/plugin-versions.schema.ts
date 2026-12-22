import { z } from "zod";
import { registry } from "../../shared/openapi.js";
import { sessionStateSchema } from "../sessions/sessions.schema.js";

// `project` BR-39: a version compared with the developed one.
export const VERSION_STATES = ["upToDate", "behind", "newer", "unknown"] as const;
export const versionStateSchema = z.enum(VERSION_STATES).meta({ id: "VersionState" });

// app FR-44: the project whose base checkout holds the « selo » marketplace (`project` BR-38).
export const pluginReferenceSchema = z
  .object({ projectId: z.string(), name: z.string(), root: z.string(), branch: z.string().nullable() })
  .meta({ id: "PluginReference" });

// app FR-45: an open session, not archived, using the plugin « En retard » or « Inconnue » (`session` BR-101).
export const pluginSessionSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    // The session's own state, as Sessions live lists it.
    sessionState: sessionStateSchema,
    projectId: z.string(),
    projectName: z.string(),
    branch: z.string().nullable(),
    version: z.string().nullable(),
    state: z.enum(["behind", "unknown"]),
  })
  .meta({ id: "PluginSession" });

// app FR-45: a project whose selo version (`project` BR-40) is « En retard », with its update session while it is open (BR-44).
export const pluginProjectSchema = z
  .object({ id: z.string(), name: z.string(), version: z.string(), updateSessionId: z.string().nullable() })
  .meta({ id: "PluginProject" });

export const pluginVersionSchema = z
  .object({
    name: z.string(),
    // Null when no project holds the marketplace, or its plugin.json gives none.
    developed: z.string().nullable(),
    // Claude Code's installed versions of the plugin, highest first; empty when it lists none.
    installed: z.array(z.object({ version: z.string(), state: versionStateSchema })),
    sessions: z.array(pluginSessionSchema),
    // selo-flow only (`project` BR-40): every project counted, those « En retard » listed; null for the other plugins.
    projects: z.object({ count: z.number().int().nonnegative(), behind: z.array(pluginProjectSchema) }).nullable(),
  })
  .meta({ id: "PluginVersion" });

export const pluginVersionsSchema = z
  .object({
    // Null: the developed versions are unknown (`project` BR-38).
    reference: pluginReferenceSchema.nullable(),
    plugins: z.array(pluginVersionSchema),
  })
  .meta({ id: "PluginVersions" });

export type VersionState = z.infer<typeof versionStateSchema>;
export type PluginReference = z.infer<typeof pluginReferenceSchema>;
export type PluginSession = z.infer<typeof pluginSessionSchema>;
export type PluginVersion = z.infer<typeof pluginVersionSchema>;
export type PluginVersions = z.infer<typeof pluginVersionsSchema>;

registry.registerPath({
  method: "get",
  path: "/v1/plugin-versions",
  summary:
    "The selo plugins' versions (app FR-44): the developed one of each plugin of the « selo » marketplace, read in the base checkout of the project that holds it (`project` BR-38), the installed ones with their state (`project` BR-39), the open sessions not archived using it « En retard » or « Inconnue » (`session` BR-101), and for selo-flow the projects « En retard » (`project` BR-40), each with its update session still open (`project` BR-44); with no such project, the installed selo plugins with no developed version and no session nor project listed",
  responses: { 200: { description: "The plugins' versions", content: { "application/json": { schema: pluginVersionsSchema } } } },
});
