import { Router } from "express";
import type { BugService } from "./bugs.service.js";

// Public, like the whole application (see app.ts).
export function bugsRoutes({ bugs }: { bugs: BugService }): Router {
  const router = Router();
  router.get("/v1/bugs", async (_req, res) => {
    res.json(await bugs.list());
  });
  return router;
}
