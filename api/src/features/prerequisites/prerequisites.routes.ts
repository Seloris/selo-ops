import { Router } from "express";
import { requireOrigin } from "../../shared/hosts.js";
import { inputOf, validate } from "../../shared/validate.js";
import { pluginInstallParamsSchema, prerequisitesQuerySchema } from "./prerequisites.schema.js";
import type { PrerequisiteService } from "./prerequisites.service.js";

const read = { query: prerequisitesQuerySchema };
const install = { params: pluginInstallParamsSchema };

// Public, like the whole application (see app.ts), but for the installation: `project` BR-68, a page of Selo Ops alone.
// shortcut: a session with a shell runs as the person and could forge the Origin, or run the commands itself.
export function prerequisitesRoutes({ prerequisites }: { prerequisites: PrerequisiteService }): Router {
  const router = Router();
  router.get("/v1/prerequisites", validate(read), async (_req, res) => {
    res.json(await prerequisites.read(inputOf<typeof read>(res).query.path));
  });
  router.post("/v1/prerequisites/plugins/:name/install", requireOrigin, validate(install), async (_req, res) => {
    await prerequisites.install(inputOf<typeof install>(res).params.name);
    res.status(204).end();
  });
  return router;
}
