import { z } from "zod";
import { registry } from "../../shared/openapi.js";
import { builtVersionsSchema } from "../builds/builds.schema.js";

export const healthResponseSchema = z.object({
  status: z.literal("ok"),
  time: z.iso.datetime(),
  // `app` FR-03: the app's version this API process started with, MAJOR.MINOR; null when its VERSION file is unreadable.
  version: z.string().nullable(),
  // `app` FR-27: what the rebuild on landing last built, read on each request, for the update badge.
  built: builtVersionsSchema,
  // `app` FR-30: the address a phone on the tailnet opens, from the first allowed name; null when none is set.
  phoneUrl: z.string().nullable(),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;

registry.registerPath({
  method: "get",
  path: "/health",
  summary: "Liveness of the API",
  responses: {
    200: {
      description: "The API is up",
      content: { "application/json": { schema: healthResponseSchema } },
    },
  },
});
