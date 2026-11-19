import { Router } from "express";
import { inputOf, validate } from "../../shared/validate.js";
import type { QueueService } from "../queue/queue.service.js";
import { launchParamsSchema, launchSessionSchema } from "./launches.schema.js";

const launchInput = { params: launchParamsSchema, body: launchSessionSchema };

// Public, like the whole application (see app.ts). `task-queue` BR-04: through the project's task queue.
export function launchesRoutes({ queue }: { queue: Pick<QueueService, "launch"> }): Router {
  const router = Router();
  router.post("/v1/projects/:id/sessions", validate(launchInput), async (_req, res) => {
    const { params, body } = inputOf<typeof launchInput>(res);
    const result = await queue.launch(params.id, body);
    if ("started" in result) res.status(201).json(result.started);
    else res.status(202).json(result.queued);
  });
  return router;
}
