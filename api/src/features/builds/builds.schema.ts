import { z } from "zod";
import { problemDetailsSchema } from "../../shared/errors.js";
import { registry } from "../../shared/openapi.js";

// `app` FR-22: what the rebuild on landing builds, in this order, then the selo plugins it updates (`project` BR-43).
export const BUILD_TARGETS = ["api", "web", "desktop", "plugins"] as const;

// `app` FR-22: a target's last failed rebuild: when, its exit code (null when no command ran, 0 for a
// plugin update whose version did not move), its output's last lines.
export const buildFailureSchema = z
  .object({ at: z.iso.datetime(), exitCode: z.number().int().nullable(), lines: z.array(z.string()) })
  .meta({ id: "BuildFailure" });

// `app` FR-22: a target whose last rebuild was skipped because the install of its packages failed, or failed itself, since when,
// and its last failure (absent when unreadable, or written by an earlier version of the script).
export const pendingBuildSchema = z
  .object({ target: z.enum(BUILD_TARGETS), reason: z.enum(["install", "failed"]), since: z.iso.datetime(), failure: buildFailureSchema.optional() })
  .meta({ id: "PendingBuild" });

export const pendingBuildsSchema = z.object({ pending: z.array(pendingBuildSchema) }).meta({ id: "PendingBuilds" });

// `app` FR-27: the versions the rebuild on landing last built, MAJOR.MINOR, each null when none is known: the API and the
// interface as the rebuild recorded them, the newest installer of the checkout's `dist/` from its name.
export const builtVersionsSchema = z
  .object({ api: z.string().nullable(), web: z.string().nullable(), installer: z.string().nullable() })
  .meta({ id: "BuiltVersions" });

// `app` FR-28: the app's own changelog, as written; empty when the file is absent.
export const appChangelogSchema = z.object({ text: z.string() }).meta({ id: "AppChangelog" });

export type PendingBuild = z.infer<typeof pendingBuildSchema>;
export type PendingBuilds = z.infer<typeof pendingBuildsSchema>;
export type BuiltVersions = z.infer<typeof builtVersionsSchema>;
export type AppChangelog = z.infer<typeof appChangelogSchema>;

const problem = (description: string) => ({ description, content: { "application/problem+json": { schema: problemDetailsSchema } } });

registry.registerPath({
  method: "get",
  path: "/v1/builds/pending",
  summary: "The rebuilds on landing skipped for an install or failed, and the selo plugins' failed update, read from the rebuild script's state file: none when it is absent or unreadable",
  responses: { 200: { description: "The pending builds", content: { "application/json": { schema: pendingBuildsSchema } } } },
});

registry.registerPath({
  method: "get",
  path: "/v1/builds/changelog",
  summary: "The app's own changelog (its checkout's .planning/changelog.md), read on each request",
  responses: { 200: { description: "The changelog's text, empty when the file is absent", content: { "application/json": { schema: appChangelogSchema } } } },
});

registry.registerPath({
  method: "post",
  path: "/v1/builds/restart",
  summary: "Has the desktop app restart this API, as its « Redémarrer l'API » does: its program started detached with --restart; answers before the restart",
  responses: {
    202: { description: "The desktop app's program started" },
    409: problem("This API was not started by the desktop app in « Build » (api_restart_unavailable): the page reloads only"),
    502: problem("The desktop app's program could not be started (api_restart_failed)"),
  },
});
