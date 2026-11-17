import { Router } from "express";
import type { PendingBuilds } from "./builds.schema.js";
import type { BuildService } from "./builds.service.js";

// Public, like the whole application (see app.ts).
export function buildsRoutes({ builds }: { builds: BuildService }): Router {
  const router = Router();
  router.get("/v1/builds/pending", (_req, res) => {
    res.json({ pending: builds.pending() } satisfies PendingBuilds);
  });
  return router;
}
