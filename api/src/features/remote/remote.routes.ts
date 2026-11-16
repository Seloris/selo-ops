import { Router } from "express";
import { inputOf, validate } from "../../shared/validate.js";
import { remoteBodySchema } from "./remote.schema.js";
import type { RemoteService } from "./remote.service.js";

const save = { body: remoteBodySchema };

// Public, like the whole application (see app.ts); a write from a foreign page is refused by hostGuard (`app` FR-14).
export function remoteRoutes({ remote }: { remote: RemoteService }): Router {
  const router = Router();
  router.get("/v1/remote", (_req, res) => {
    res.json(remote.read());
  });
  router.put("/v1/remote", validate(save), (_req, res) => {
    res.json(remote.save(inputOf<typeof save>(res).body.phone));
  });
  return router;
}
