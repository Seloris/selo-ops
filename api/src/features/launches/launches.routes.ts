import { Router } from "express";
import { inputOf, validate } from "../../shared/validate.js";
import { launchParamsSchema, publicLaunchSessionSchema } from "./launches.schema.js";
import type { LaunchService } from "./launches.service.js";

const launchInput = { params: launchParamsSchema, body: publicLaunchSessionSchema };

// Public, like the whole application (see app.ts).
export function launchesRoutes({ launches }: { launches: LaunchService }): Router {
  const router = Router();
  router.post("/v1/projects/:id/sessions", validate(launchInput), async (_req, res) => {
    const { params, body } = inputOf<typeof launchInput>(res);
    const launched = await launches.launch(params.id, body);
    res.status(launched.queuedAfter === undefined ? 201 : 202).json(launched);
  });
  return router;
}
