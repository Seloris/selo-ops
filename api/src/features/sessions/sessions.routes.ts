import { Router } from "express";
import { inputOf, validate } from "../../shared/validate.js";
import type { BugMonitor } from "./sessions.bugmonitor.js";
import type { DevAgents } from "./sessions.devagents.js";
import { bugAnalysisBodySchema, conversationQuerySchema, fileDiffQuerySchema, nameBodySchema, noteBodySchema, replyBodySchema, sessionParamsSchema, waitAnswerBodySchema, waitParamsSchema } from "./sessions.schema.js";
import type { SessionService } from "./sessions.service.js";

const byId = { params: sessionParamsSchema };
const bugAnalysis = { params: sessionParamsSchema, body: bugAnalysisBodySchema };
const note = { params: sessionParamsSchema, body: noteBodySchema };
const name = { params: sessionParamsSchema, body: nameBodySchema };
const reply = { params: sessionParamsSchema, body: replyBodySchema };
const diff = { params: sessionParamsSchema, query: fileDiffQuerySchema };
const answer = { params: waitParamsSchema, body: waitAnswerBodySchema };
const conversation = { params: sessionParamsSchema, query: conversationQuerySchema };

// Public, like the whole application (see app.ts).
export function sessionsRoutes({ sessions, bugMonitor, devAgents }: { sessions: SessionService; bugMonitor: Pick<BugMonitor, "analyse">; devAgents: Pick<DevAgents, "open"> }): Router {
  const router = Router();
  router.post("/v1/projects/:id/dev-agent", validate(byId), async (_req, res) => {
    res.json(await devAgents.open(inputOf<typeof byId>(res).params.id));
  });
  router.post("/v1/sessions/:id/bug-analysis", validate(bugAnalysis), async (_req, res) => {
    const { params, body } = inputOf<typeof bugAnalysis>(res);
    await bugMonitor.analyse(params.id, body.text);
    res.status(204).end();
  });
  router.get("/v1/sessions", async (_req, res) => {
    res.json(await sessions.list());
  });
  router.put("/v1/sessions/:id/archive", validate(byId), async (_req, res) => {
    await sessions.archive(inputOf<typeof byId>(res).params.id);
    res.status(204).end();
  });
  router.post("/v1/sessions/:id/stop", validate(byId), async (_req, res) => {
    await sessions.stop(inputOf<typeof byId>(res).params.id);
    res.status(204).end();
  });
  router.post("/v1/sessions/:id/reply", validate(reply), async (_req, res) => {
    const { params, body } = inputOf<typeof reply>(res);
    await sessions.reply(params.id, body);
    res.status(204).end();
  });
  router.post("/v1/sessions/:id/waits/:stamp/answer", validate(answer), (_req, res) => {
    const { params, body } = inputOf<typeof answer>(res);
    sessions.answerWait(params.id, params.stamp, body);
    res.status(204).end();
  });
  router.delete("/v1/sessions/:id/archive", validate(byId), async (_req, res) => {
    await sessions.unarchive(inputOf<typeof byId>(res).params.id);
    res.status(204).end();
  });
  router.put("/v1/sessions/:id/note", validate(note), async (_req, res) => {
    const { params, body } = inputOf<typeof note>(res);
    await sessions.saveNote(params.id, body.text);
    res.status(204).end();
  });
  router.put("/v1/sessions/:id/name", validate(name), async (_req, res) => {
    const { params, body } = inputOf<typeof name>(res);
    await sessions.saveName(params.id, body.text);
    res.status(204).end();
  });
  router.get("/v1/sessions/:id/trails", validate(byId), async (_req, res) => {
    res.json(await sessions.trails(inputOf<typeof byId>(res).params.id));
  });
  router.get("/v1/sessions/:id/files", validate(byId), async (_req, res) => {
    res.json(await sessions.fileSummary(inputOf<typeof byId>(res).params.id));
  });
  router.get("/v1/sessions/:id/diff", validate(diff), async (_req, res) => {
    const { params, query } = inputOf<typeof diff>(res);
    res.json(await sessions.fileDiff(params.id, query.file));
  });
  router.get("/v1/sessions/:id/screen", validate(byId), async (_req, res) => {
    res.json(await sessions.screen(inputOf<typeof byId>(res).params.id));
  });
  router.get("/v1/sessions/:id/conversation", validate(conversation), async (_req, res) => {
    const { params, query } = inputOf<typeof conversation>(res);
    res.json(await sessions.conversation(params.id, query));
  });
  return router;
}
