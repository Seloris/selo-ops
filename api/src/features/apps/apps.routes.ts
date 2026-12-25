import { Router } from "express";
import { requireOrigin } from "../../shared/hosts.js";
import { inputOf, validate } from "../../shared/validate.js";
import { appParamsSchema, appSettingsInputSchema, appStopSchema } from "./apps.schema.js";
import type { AppService } from "./apps.service.js";

const start = { params: appParamsSchema };
const frame = { params: appParamsSchema };
const stop = { params: appParamsSchema, body: appStopSchema };
const settings = { params: appParamsSchema, body: appSettingsInputSchema };

// Public, like the whole application (see app.ts); the writes pass hostGuard's Origin check (`app` FR-14).
export function appsRoutes({ apps }: { apps: AppService }): Router {
  const router = Router();
  router.get("/v1/apps", async (_req, res) => {
    res.json(await apps.list());
  });
  router.get("/v1/apps/:project/:component/frame", validate(frame), async (_req, res) => {
    const { params } = inputOf<typeof frame>(res);
    res.json(await apps.frame(params.project, params.component));
  });
  router.post("/v1/apps/:project/:component/start", validate(start), async (_req, res) => {
    const { params } = inputOf<typeof start>(res);
    await apps.start(params.project, params.component);
    res.status(204).end();
  });
  // As « Serveurs »' stop (`server` BR-14).
  router.post("/v1/apps/:project/:component/stop", requireOrigin, validate(stop), async (_req, res) => {
    const { params, body } = inputOf<typeof stop>(res);
    await apps.stop(params.project, params.component, body);
    res.status(204).end();
  });
  router.put("/v1/apps/:project/:component/settings", validate(settings), async (_req, res) => {
    const { params, body } = inputOf<typeof settings>(res);
    res.json(await apps.saveSettings(params.project, params.component, body));
  });
  return router;
}
