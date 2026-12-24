import { z } from "zod";
import { problemDetailsSchema } from "../../shared/errors.js";
import { registry } from "../../shared/openapi.js";

export const SELO_PLUGIN_NAMES = ["selo-flow", "selo-feed"] as const;

export const seloPluginNameSchema = z.enum(SELO_PLUGIN_NAMES).meta({ id: "SeloPluginName" });
// The folder of the add, which may not exist yet: git's identity is then read outside any project.
export const prerequisitesQuerySchema = z.object({ path: z.string().trim().min(1).max(1_000).optional() });
export const pluginInstallParamsSchema = z.object({ name: seloPluginNameSchema });

// `project` BR-67: installed and enabled for the person (their user scope), installed there but off, or not installed there.
export const seloPluginStateSchema = z.enum(["ready", "disabled", "missing"]).meta({ id: "SeloPluginState" });
export const prerequisitesSchema = z
  .object({
    isClaudeFound: z.boolean(),
    // `commands`: what its installation would run now, as the person reads it (`projects` FR-43).
    plugins: z.array(z.object({ name: seloPluginNameSchema, state: seloPluginStateSchema, commands: z.array(z.string()) })),
    // `project` BR-68: where the plugins come from, a folder or a repository; not known: added first.
    marketplace: z.object({ source: z.string(), isKnown: z.boolean() }),
    // `hasName` and `hasEmail` false when git itself is not found.
    git: z.object({ isFound: z.boolean(), hasName: z.boolean(), hasEmail: z.boolean() }),
    // The plugin being installed now, by this window or one closed since.
    installing: z.union([seloPluginNameSchema, z.null()]),
  })
  .meta({ id: "Prerequisites" });

export type SeloPluginName = z.infer<typeof seloPluginNameSchema>;
export type SeloPluginState = z.infer<typeof seloPluginStateSchema>;
export type Prerequisites = z.infer<typeof prerequisitesSchema>;

const problem = (description: string) => ({ description, content: { "application/problem+json": { schema: problemDetailsSchema } } });

registry.registerPath({
  method: "get",
  path: "/v1/prerequisites",
  summary: "What an added project needs on this machine: Claude Code, the selo plugins and git's identity; « Lancer les sessions en CLI » is the settings'",
  request: { query: prerequisitesQuerySchema },
  responses: {
    200: { description: "The prerequisites", content: { "application/json": { schema: prerequisitesSchema } } },
    400: problem("An empty path"),
    502: problem("git could not read its configuration (git_failed)"),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/prerequisites/plugins/{name}/install",
  summary: "Install a selo plugin for the person's user scope, on their click: from the « selo » marketplace Claude Code knows, else from Selo Ops' own main checkout",
  request: { params: pluginInstallParamsSchema },
  responses: {
    204: { description: "The plugin is installed and enabled" },
    400: problem("Not a selo plugin"),
    403: problem("Not asked by a page of Selo Ops: no Origin, or one off the list"),
    409: problem("Another installation is running (install_running)"),
    502: problem("Claude Code was not found (claude_not_found), refused the marketplace (marketplace_add_failed), or left the plugin not installed or off (plugin_install_failed); its own message in the detail"),
    504: problem("Claude Code did not return within 2 minutes (install_timeout)"),
  },
});
