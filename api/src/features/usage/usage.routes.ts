import { Router } from "express";
import type { UsageAnswer } from "./usage.schema.js";
import type { UsageService } from "./usage.service.js";

// Public, like the whole application (see app.ts).
export function usageRoutes({ usage }: { usage: UsageService }): Router {
  const router = Router();
  router.get("/v1/usage", async (_req, res) => {
    res.json({ ...(await usage.quotas()), hold: await usage.hold() } satisfies UsageAnswer);
  });
  return router;
}
