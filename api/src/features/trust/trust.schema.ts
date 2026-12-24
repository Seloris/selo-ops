import { z } from "zod";
import { problemDetailsSchema } from "../../shared/errors.js";
import { registry } from "../../shared/openapi.js";

// `app` FR-47: sent by the page with a request whose refusal it turns into « Faire confiance à ce dossier ? » itself.
export const TRUST_STEP_HEADER = "X-Trust-Step";

export const refusedFolderParamsSchema = z.object({ id: z.uuid() });

// `app` FR-48: a launch refused because Claude Code does not trust `root`, waiting for the person.
export const refusedFolderSchema = z.object({ id: z.string(), root: z.string() }).meta({ id: "RefusedFolder" });
export const refusedFoldersSchema = z.object({ folders: z.array(refusedFolderSchema) }).meta({ id: "RefusedFolders" });

export const declaredByFolderSchema = z
  .object({
    // `run`: its command, address or prompt.
    hooks: z.array(z.object({ event: z.string(), matcher: z.string().nullable(), run: z.string() })),
    // The commands run by the settings themselves (`statusLine`, `apiKeyHelper`…).
    commands: z.array(z.object({ setting: z.string(), command: z.string() })),
    mcpServers: z.array(z.object({ name: z.string(), run: z.string() })),
    allowRules: z.array(z.string()),
    // `permissions.defaultMode`, one per settings file that sets it.
    permissionModes: z.array(z.string()),
    extraFolders: z.array(z.string()),
    // The names alone: a value may be a secret.
    envNames: z.array(z.string()),
    plugins: z.array(z.string()),
    // The files that cannot be read, or not whole: they may declare more than what is listed.
    unreadable: z.array(z.string()),
  })
  .meta({ id: "DeclaredByFolder" });

// `app` FR-47: what the step shows. `command`: what opens Claude Code's own dialog by hand.
export const trustStepSchema = refusedFolderSchema.extend({ declared: declaredByFolderSchema, command: z.string() }).meta({ id: "TrustStep" });

// `isOpened`: false where no window can be opened, the step's `command` then to copy.
export const openedTerminalSchema = z.object({ isOpened: z.boolean() }).meta({ id: "OpenedTerminal" });

export type RefusedFolders = z.infer<typeof refusedFoldersSchema>;
export type DeclaredByFolder = z.infer<typeof declaredByFolderSchema>;
export type TrustStep = z.infer<typeof trustStepSchema>;

const problem = (description: string) => ({ description, content: { "application/problem+json": { schema: problemDetailsSchema } } });
const request = { params: refusedFolderParamsSchema };
const notPage = problem("Not asked by a page of Selo Ops: no Origin, or one off the list");
const unknown = problem("No launch was refused for that folder since Selo Ops started, or the folder is gone");

registry.registerPath({
  method: "get",
  path: "/v1/refused-folders",
  summary: "The folders a launch waits on because Claude Code does not trust them, those hidden, trusted since or gone left out",
  responses: { 200: { description: "The folders, oldest refusal first", content: { "application/json": { schema: refusedFoldersSchema } } } },
});

registry.registerPath({
  method: "get",
  path: "/v1/refused-folders/{id}",
  summary: "What trusting a refused folder allows: what its root's Claude Code settings and .mcp.json declare",
  request,
  responses: { 200: { description: "The step", content: { "application/json": { schema: trustStepSchema } } }, 404: unknown },
});

registry.registerPath({
  method: "post",
  path: "/v1/refused-folders/{id}/trust",
  summary: "« Faire confiance », the person's click: Claude Code's mark written for that root alone; nothing is started",
  request,
  responses: {
    204: { description: "Trusted, or trusted already" },
    403: notPage,
    404: unknown,
    409: problem("Claude Code's configuration absent (trust_config_missing), unreadable, a link or of an unknown shape (trust_config_unreadable), held by another program for 5 s (trust_config_busy) or that would not take the mark (trust_not_recorded), or the home folder or one holding it (trust_home_folder): no trust given"),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/refused-folders/{id}/terminal",
  summary: "« Ouvrir Claude Code ici »: a terminal window of Selo Ops' machine in that folder, with Claude Code's own dialog",
  request,
  responses: { 200: { description: "Whether a window opened", content: { "application/json": { schema: openedTerminalSchema } } }, 403: notPage, 404: unknown },
});

registry.registerPath({
  method: "post",
  path: "/v1/refused-folders/{id}/hide",
  summary: "« Masquer »: the notice goes, until another launch than those refused so far is refused there",
  request,
  responses: { 204: { description: "Hidden" }, 403: notPage, 404: unknown },
});
