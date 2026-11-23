import { Router } from "express";
import { inputOf, validate } from "../../shared/validate.js";
import { artifactEmbedQuerySchema, type ArtifactEmbed } from "./artifacts.schema.js";
import type { ArtifactService } from "./artifacts.service.js";

const schemas = { query: artifactEmbedQuerySchema };

// Public, like the whole application (see app.ts).
export function artifactsRoutes({ artifacts }: { artifacts: ArtifactService }): Router {
  const router = Router();
  router.get("/v1/artifacts/embed", validate(schemas), async (_req, res) => {
    const { query } = inputOf<typeof schemas>(res);
    res.json({ isEmbeddable: await artifacts.isEmbeddable(query.url) } satisfies ArtifactEmbed);
  });
  return router;
}
