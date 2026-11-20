import { Router } from "express";
import { inputOf, validate } from "../../shared/validate.js";
import { launchQaBodySchema, qaCheckParamsSchema, qaParamsSchema, qaRunParamsSchema } from "./qa.schema.js";
import type { QaService } from "./qa.service.js";

const launch = { params: qaParamsSchema, body: launchQaBodySchema };
const project = { params: qaParamsSchema };
const run = { params: qaRunParamsSchema };
const check = { params: qaCheckParamsSchema };

// Public, like the whole application (see app.ts).
export function qaRoutes({ qa }: { qa: QaService }): Router {
  const router = Router();
  router.post("/v1/projects/:id/qa-runs", validate(launch), async (_req, res) => {
    const { params, body } = inputOf<typeof launch>(res);
    res.status(201).json(await qa.launch(params.id, body));
  });
  router.get("/v1/projects/:id/qa-runs", validate(project), async (_req, res) => {
    res.json({ runs: await qa.list(inputOf<typeof project>(res).params.id) });
  });
  router.get("/v1/projects/:id/qa-runs/:sessionId", validate(run), async (_req, res) => {
    const { params } = inputOf<typeof run>(res);
    res.json(await qa.detail(params.id, params.sessionId));
  });
  router.post("/v1/projects/:id/qa-runs/:sessionId/checks/:index/hand-off", validate(check), async (_req, res) => {
    const { params } = inputOf<typeof check>(res);
    res.status(202).json(await qa.handOff(params.id, params.sessionId, params.index));
  });
  return router;
}
