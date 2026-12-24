import { Router, type ErrorRequestHandler } from "express";
import { requireOrigin } from "../../shared/hosts.js";
import { inputOf, validate } from "../../shared/validate.js";
import { refusedFolderParamsSchema, TRUST_STEP_HEADER } from "./trust.schema.js";
import { FolderNotTrustedError, type TrustService } from "./trust.service.js";

const refused = { params: refusedFolderParamsSchema };

// Public, like the whole application (see app.ts), but for the writes: `project` BR-66, a page of Selo Ops alone.
// shortcut: a session with a shell runs as the person and could forge the Origin, or edit Claude Code's file itself.
export function trustRoutes({ trust }: { trust: TrustService }): Router {
  const router = Router();
  router.get("/v1/refused-folders", (_req, res) => {
    res.json(trust.waiting());
  });
  router.get("/v1/refused-folders/:id", validate(refused), (_req, res) => {
    res.json(trust.step(inputOf<typeof refused>(res).params.id));
  });
  router.post("/v1/refused-folders/:id/trust", requireOrigin, validate(refused), async (_req, res) => {
    await trust.trust(inputOf<typeof refused>(res).params.id);
    res.status(204).end();
  });
  router.post("/v1/refused-folders/:id/terminal", requireOrigin, validate(refused), async (_req, res) => {
    res.json(await trust.openTerminal(inputOf<typeof refused>(res).params.id));
  });
  router.post("/v1/refused-folders/:id/hide", requireOrigin, validate(refused), (_req, res) => {
    trust.hide(inputOf<typeof refused>(res).params.id);
    res.status(204).end();
  });
  return router;
}

// Before the error handler: the refusal of a request whose page opens the step.
export const trustStepOpened = ({ trust }: { trust: TrustService }): ErrorRequestHandler => (error, req, _res, next) => {
  if (error instanceof FolderNotTrustedError && req.get(TRUST_STEP_HEADER) !== undefined) trust.stepOpened(error);
  next(error);
};
