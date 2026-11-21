import { Router } from "express";
import { inputOf, validate } from "../../shared/validate.js";
import type { BugMonitor } from "../sessions/sessions.bugmonitor.js";
import { bugNoteBodySchema, bugParamsSchema, bugStatusBodySchema } from "./bugs.schema.js";
import type { BugService } from "./bugs.service.js";

const byId = { params: bugParamsSchema };
const statusInput = { params: bugParamsSchema, body: bugStatusBodySchema };
const noteInput = { body: bugNoteBodySchema };

// Public, like the whole application (see app.ts).
export function bugsRoutes({ bugs, bugMonitor }: { bugs: BugService; bugMonitor: Pick<BugMonitor, "note"> }): Router {
  const router = Router();
  router.get("/v1/bugs", async (_req, res) => {
    res.json(await bugs.list());
  });
  router.post("/v1/bugs/open-folder", async (_req, res) => {
    await bugs.openFolder();
    res.status(204).end();
  });
  router.post("/v1/bugs/notes", validate(noteInput), async (_req, res) => {
    const { body } = inputOf<typeof noteInput>(res);
    await bugMonitor.note(body.text, body.model);
    res.status(204).end();
  });
  router.delete("/v1/bugs/:id", validate(byId), async (_req, res) => {
    await bugs.remove(inputOf<typeof byId>(res).params.id);
    res.status(204).end();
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
