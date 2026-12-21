import { Router } from "express";
import type { PluginVersions } from "./plugin-versions.schema.js";
import type { PluginVersionService } from "./plugin-versions.service.js";

// Public, like the whole application (see app.ts).
export function pluginVersionsRoutes({ pluginVersions }: { pluginVersions: PluginVersionService }): Router {
  const router = Router();
  router.get("/v1/plugin-versions", async (_req, res) => {
    res.json((await pluginVersions.read()) satisfies PluginVersions);
  });
  return router;
}
