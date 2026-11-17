import { Router } from "express";
import { inputOf, validate } from "../../shared/validate.js";
import { bugParamsSchema, bugStatusBodySchema } from "./bugs.schema.js";
import type { BugService } from "./bugs.service.js";

const byId = { params: bugParamsSchema };
const statusInput = { params: bugParamsSchema, body: bugStatusBodySchema };

// Public, like the whole application (see app.ts).
export function bugsRoutes({ bugs }: { bugs: BugService }): Router {
  const router = Router();
  router.get("/v1/bugs", async (_req, res) => {
    res.json(await bugs.list());
  });
  router.patch("/v1/bugs/:id", validate(statusInput), async (_req, res) => {
    const { params, body } = inputOf<typeof statusInput>(res);
    res.json(await bugs.setStatus(params.id, body.status));
  });
  router.post("/v1/bugs/:id/send", validate(byId), async (_req, res) => {
    res.json(await bugs.send(inputOf<typeof byId>(res).params.id));
  });
  return router;
}
