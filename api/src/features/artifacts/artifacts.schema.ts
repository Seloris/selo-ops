import { z } from "zod";
import { problemDetailsSchema } from "../../shared/errors.js";
import { registry } from "../../shared/openapi.js";
import { isArtifactUrl } from "./artifacts.service.js";

export const artifactEmbedQuerySchema = z.object({
  url: z.string().refine(isArtifactUrl, "Expected a claude.ai artifact address"),
});

// sessions-live FR-146: whether claude.ai lets the artifact show in a frame of Selo Ops; false when it refuses, or
// when it cannot be read (unreachable, a redirect, an error answer).
export const artifactEmbedSchema = z.object({ isEmbeddable: z.boolean() }).meta({ id: "ArtifactEmbed" });

export type ArtifactEmbed = z.infer<typeof artifactEmbedSchema>;

registry.registerPath({
  method: "get",
  path: "/v1/artifacts/embed",
  summary: "Whether a claude.ai artifact can show in a frame of Selo Ops, read from the headers claude.ai answers",
  request: { query: artifactEmbedQuerySchema },
  responses: {
    200: { description: "Whether it can be embedded", content: { "application/json": { schema: artifactEmbedSchema } } },
    400: { description: "Not a claude.ai artifact address", content: { "application/problem+json": { schema: problemDetailsSchema } } },
  },
});
