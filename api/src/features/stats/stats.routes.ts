import { Router } from "express";
import { inputOf, validate } from "../../shared/validate.js";
import type { DiskUsageService } from "./stats.disk.js";
import { statsQuerySchema } from "./stats.schema.js";
import type { StatsService } from "./stats.service.js";

const read = { query: statsQuerySchema };

// Public, like the whole application (see app.ts).
export function statsRoutes({ stats, disk }: { stats: StatsService; disk: DiskUsageService }): Router {
  const router = Router();
  router.get("/v1/stats", validate(read), async (_req, res) => {
    res.json(await stats.read(inputOf<typeof read>(res).query));
  });
  router.get("/v1/stats/disk", async (_req, res) => {
    res.json(await disk.read());
  });
  return router;
}
