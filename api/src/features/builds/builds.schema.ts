import { z } from "zod";
import { registry } from "../../shared/openapi.js";

// `app` FR-22: what the rebuild on landing builds, in this order.
export const BUILD_TARGETS = ["api", "web", "desktop"] as const;

// `app` FR-22: a target whose last rebuild was skipped for an install to run, or failed, and since when.
export const pendingBuildSchema = z
  .object({ target: z.enum(BUILD_TARGETS), reason: z.enum(["install", "failed"]), since: z.iso.datetime() })
  .meta({ id: "PendingBuild" });

export const pendingBuildsSchema = z.object({ pending: z.array(pendingBuildSchema) }).meta({ id: "PendingBuilds" });

export type PendingBuild = z.infer<typeof pendingBuildSchema>;
export type PendingBuilds = z.infer<typeof pendingBuildsSchema>;

registry.registerPath({
  method: "get",
  path: "/v1/builds/pending",
  summary: "The rebuilds on landing skipped for an install or failed, read from the rebuild script's state file: none when it is absent or unreadable",
  responses: { 200: { description: "The pending builds", content: { "application/json": { schema: pendingBuildsSchema } } } },
});
