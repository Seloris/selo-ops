import { Router } from "express";
import type { AppChangelog, PendingBuilds } from "./builds.schema.js";
import type { BuildService } from "./builds.service.js";

// Public, like the whole application (see app.ts); the restart is a write, so hostGuard checks its Origin (`app` FR-14).
export function buildsRoutes({ builds }: { builds: BuildService }): Router {
  const router = Router();
  router.get("/v1/builds/pending", (_req, res) => {
    res.json({ pending: builds.pending() } satisfies PendingBuilds);
  });
  router.get("/v1/builds/changelog", (_req, res) => {
    res.json({ text: builds.changelog() } satisfies AppChangelog);
  });
  router.post("/v1/builds/restart", async (_req, res) => {
    await builds.restartApi();
    res.status(202).end();
  });
  return router;
}
