import { Router } from "express";
import type { Remote } from "./remote.schema.js";
import type { RemoteService } from "./remote.service.js";

// Public, like the whole application (see app.ts). The phone mode is saved with the settings (`PATCH /v1/settings`).
export function remoteRoutes({ remote }: { remote: RemoteService }): Router {
  const router = Router();
  router.get("/v1/remote", (_req, res) => {
    const { phone, at } = remote.read();
    res.json({ phone, at } satisfies Remote);
  });
  return router;
}
