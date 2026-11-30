import { Router } from "express";
import { inputOf, validate } from "../../shared/validate.js";
import type { Agents } from "./sessions.agents.js";
import type { DevAgents } from "./sessions.devagents.js";
import type { ProjectLogoService } from "./sessions.logos.js";
import type { ReplyQueue } from "./sessions.queue.js";
import { agentParamsSchema, agentSwitchBodySchema, consultBodySchema, devAgentWorkBodySchema, conversationQuerySchema, fileDiffQuerySchema, nameBodySchema, noteBodySchema, projectLogoChangeSchema, queuedReplyBodySchema, queuedReplyParamsSchema, replyBodySchema, sessionParamsSchema, waitAnswerBodySchema, waitParamsSchema } from "./sessions.schema.js";
import type { SessionService } from "./sessions.service.js";

const byId = { params: sessionParamsSchema };
const agent = { params: agentParamsSchema };
const work = { params: sessionParamsSchema, body: devAgentWorkBodySchema };
const agentSwitch = { params: agentParamsSchema, body: agentSwitchBodySchema };
const note = { params: sessionParamsSchema, body: noteBodySchema };
const name = { params: sessionParamsSchema, body: nameBodySchema };
const consult = { params: sessionParamsSchema, body: consultBodySchema };
const reply = { params: sessionParamsSchema, body: replyBodySchema };
const queued = { params: sessionParamsSchema, body: queuedReplyBodySchema };
const queuedItem = { params: queuedReplyParamsSchema };
const diff = { params: sessionParamsSchema, query: fileDiffQuerySchema };
const answer = { params: waitParamsSchema, body: waitAnswerBodySchema };
const waitRead = { params: waitParamsSchema };
const conversation = { params: sessionParamsSchema, query: conversationQuerySchema };
const logo = { body: projectLogoChangeSchema };

// Public, like the whole application (see app.ts).
export function sessionsRoutes({
  sessions,
  devAgents,
  agents,
  replyQueue,
  logos,
}: {
  sessions: SessionService;
  devAgents: Pick<DevAgents, "open" | "handOff">;
  agents: Pick<Agents, "listFor" | "setEnabled" | "setModel" | "reset" | "openBugMonitor">;
  replyQueue: ReplyQueue;
  logos: ProjectLogoService;
}): Router {
  const router = Router();
  router.get("/v1/project-logos", async (_req, res) => {
    res.json({ logos: await logos.list() });
  });
  router.put("/v1/project-logos", validate(logo), async (_req, res) => {
    const { body } = inputOf<typeof logo>(res);
    res.json({ logos: await logos.save(body.projectId, body.logo) });
  });
  router.post("/v1/projects/:id/dev-agent", validate(byId), async (_req, res) => {
    res.json(await devAgents.open(inputOf<typeof byId>(res).params.id));
  });
  router.post("/v1/projects/:id/bug-monitor", validate(byId), async (_req, res) => {
    res.json(await agents.openBugMonitor(inputOf<typeof byId>(res).params.id));
  });
  router.post("/v1/projects/:id/dev-agent/work", validate(work), async (_req, res) => {
    const { params, body } = inputOf<typeof work>(res);
    res.status(202).json(await devAgents.handOff(params.id, body));
  });
  router.put("/v1/projects/:id/agents/:kind", validate(agentSwitch), async (_req, res) => {
    const { params, body } = inputOf<typeof agentSwitch>(res);
    if (body.model !== undefined) await agents.setModel(params.id, params.kind, body.model);
    if (body.isEnabled !== undefined) await agents.setEnabled(params.id, params.kind, body.isEnabled);
    res.status(204).end();
  });
  router.post("/v1/projects/:id/agents/:kind/reset", validate(agent), async (_req, res) => {
    const { params } = inputOf<typeof agent>(res);
    await agents.reset(params.id, params.kind);
    res.status(204).end();
  });
  router.get("/v1/sessions", async (_req, res) => {
    // `session` BR-64: the agents read from the whole list, the response cut to what the list shows.
    const list = await sessions.list();
    res.json({ ...(await sessions.shown(list)), agents: await agents.listFor(list) });
  });
  // Before `/v1/sessions/:id`, which would take « archived » as an id.
  router.get("/v1/sessions/archived", async (_req, res) => {
    res.json({ sessions: await sessions.olderArchived() });
  });
  router.get("/v1/sessions/:id", validate(byId), async (_req, res) => {
    res.json(await sessions.one(inputOf<typeof byId>(res).params.id));
  });
  router.put("/v1/sessions/:id/archive", validate(byId), async (_req, res) => {
    await sessions.archive(inputOf<typeof byId>(res).params.id);
    res.status(204).end();
  });
  router.put("/v1/sessions/:id/consulted", validate(consult), async (_req, res) => {
    const { params, body } = inputOf<typeof consult>(res);
    await sessions.consult(params.id, body.runId);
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
  router.get("/v1/sessions/:id/queue", validate(byId), async (_req, res) => {
    res.json({ items: await replyQueue.list(inputOf<typeof byId>(res).params.id) });
  });
  router.post("/v1/sessions/:id/queue", validate(queued), async (_req, res) => {
    const { params, body } = inputOf<typeof queued>(res);
    res.status(201).json(await replyQueue.queue(params.id, body));
  });
  router.post("/v1/sessions/:id/queue/send", validate(byId), async (_req, res) => {
    await replyQueue.sendNow(inputOf<typeof byId>(res).params.id);
    res.status(204).end();
  });
  router.delete("/v1/sessions/:id/queue/:itemId", validate(queuedItem), async (_req, res) => {
    const { params } = inputOf<typeof queuedItem>(res);
    await replyQueue.cancel(params.id, params.itemId);
    res.status(204).end();
  });
  router.post("/v1/sessions/:id/waits/:stamp/answer", validate(answer), (_req, res) => {
    const { params, body } = inputOf<typeof answer>(res);
    sessions.answerWait(params.id, params.stamp, body);
    res.status(204).end();
  });
  router.post("/v1/sessions/:id/waits/:stamp/read", validate(waitRead), async (_req, res) => {
    const { params } = inputOf<typeof waitRead>(res);
    await sessions.readWait(params.id, params.stamp);
    res.status(204).end();
  });
  router.post("/v1/sessions/:id/question/read", validate(consult), async (_req, res) => {
    const { params, body } = inputOf<typeof consult>(res);
    await sessions.readQuestion(params.id, body.runId);
    res.status(204).end();
  });
  router.post("/v1/sessions/:id/proposals/read", validate(byId), async (_req, res) => {
    await sessions.readProposals(inputOf<typeof byId>(res).params.id);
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
