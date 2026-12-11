import { Router } from "express";
import { inputOf, validate } from "../../shared/validate.js";
import { launchParamsSchema, publicLaunchSessionSchema, recreateSessionSchema } from "./launches.schema.js";
import type { LaunchService } from "./launches.service.js";

const launchInput = { params: launchParamsSchema, body: publicLaunchSessionSchema };
const recreateInput = { params: launchParamsSchema, body: recreateSessionSchema };

// Public, like the whole application (see app.ts).
export function launchesRoutes({ launches }: { launches: LaunchService }): Router {
  const router = Router();
  router.post("/v1/projects/:id/sessions", validate(launchInput), async (_req, res) => {
    const { params, body } = inputOf<typeof launchInput>(res);
    const launched = await launches.launch(params.id, body);
    res.status(launched.queuedAfter === undefined ? 201 : 202).json(launched);
  });
  // sessions-live FR-182.
  router.post("/v1/sessions/:id/recreate", validate(recreateInput), async (_req, res) => {
    const { params, body } = inputOf<typeof recreateInput>(res);
    res.status(201).json(await launches.recreate(params.id, body));
  });
  return router;
}
