import { Router } from "express";
import { requireOrigin } from "../../shared/hosts.js";
import { inputOf, validate } from "../../shared/validate.js";
import { projectServerSettingsSchema, serverActionSchema, serverLogQuerySchema, serversParamsSchema, serverSettingsSchema } from "./servers.schema.js";
import type { ServerService } from "./servers.service.js";

const project = { params: serversParamsSchema };
const action = { params: serversParamsSchema, body: serverActionSchema };
const log = { params: serversParamsSchema, query: serverLogQuerySchema };
const projectSettings = { params: serversParamsSchema, body: projectServerSettingsSchema };
const serverSettings = { params: serversParamsSchema, body: serverSettingsSchema };

// Public, like the whole application (see app.ts); the writes pass hostGuard's Origin check (`app` FR-14).
export function serversRoutes({ servers }: { servers: ServerService }): Router {
  const router = Router();
  router.get("/v1/servers", async (_req, res) => {
    res.json(await servers.list());
  });
  // `server` BR-14: what stops a server is the person's click alone: an agent's request would stop the app of a branch under test.
  for (const [path, run, ...guards] of [
    ["start", servers.start],
    ["stop", servers.stop, requireOrigin],
    ["restart", servers.restart, requireOrigin],
    ["take-over", servers.takeOver, requireOrigin],
  ] as const) {
    router.post(`/v1/servers/:id/${path}`, ...guards, validate(action), async (_req, res) => {
      const { params, body } = inputOf<typeof action>(res);
      await run(params.id, body);
      res.status(204).end();
    });
  }
  router.get("/v1/servers/:id/log", validate(log), async (_req, res) => {
    const { params, query } = inputOf<typeof log>(res);
    res.json(await servers.log(params.id, query.checkout ?? null, query.name));
  });
  router.get("/v1/servers/:id/settings", validate(project), async (_req, res) => {
    res.json(await servers.settings(inputOf<typeof project>(res).params.id));
  });
  router.put("/v1/servers/:id/settings", validate(projectSettings), async (_req, res) => {
    const { params, body } = inputOf<typeof projectSettings>(res);
    await servers.saveSettings(params.id, body);
    res.json(await servers.settings(params.id));
  });
  router.put("/v1/servers/:id/server-settings", validate(serverSettings), async (_req, res) => {
    const { params, body } = inputOf<typeof serverSettings>(res);
    await servers.saveServerSettings(params.id, body);
    res.status(204).end();
  });
  return router;
}
