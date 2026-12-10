import { Router, type Request } from "express";
import { inputOf, validate } from "../../shared/validate.js";
import { answerWaitSchema, askResearchSchema, CALLER_HEADER, chainAfterSchema, handOffSchema, launchChildSchema, replyChildSchema } from "./agent-tools.schema.js";
import type { AgentToolService } from "./agent-tools.service.js";

const launchChild = { body: launchChildSchema };
const replyChild = { body: replyChildSchema };
const answerWait = { body: answerWaitSchema };
const chainAfter = { body: chainAfterSchema };
const handOff = { body: handOffSchema };
const askResearch = { body: askResearchSchema };

// `session` BR-76: scoped to the calling session, its header not authenticated, like a launch's `parentSessionId`: the API
// listens on loopback behind the Host guard (`app` FR-14) and these routes grant nothing the others do not.
const callerOf = (req: Request) => req.get(CALLER_HEADER);

// Public, like the whole application (see app.ts); each route checks its caller in the service.
export function agentToolsRoutes({ agentTools }: { agentTools: AgentToolService }): Router {
  const router = Router();
  router.get("/v1/agent-tools", async (req, res) => {
    res.json(await agentTools.catalogue(callerOf(req)));
  });
  router.get("/v1/agent-tools/list_children", async (req, res) => {
    res.json(await agentTools.listChildren(callerOf(req)));
  });
  router.get("/v1/agent-tools/list_projects", async (req, res) => {
    res.json(await agentTools.listProjects(callerOf(req)));
  });
  router.post("/v1/agent-tools/launch_child", validate(launchChild), async (req, res) => {
    res.status(201).json(await agentTools.launchChild(callerOf(req), inputOf<typeof launchChild>(res).body));
  });
  router.post("/v1/agent-tools/reply_child", validate(replyChild), async (req, res) => {
    res.json(await agentTools.replyChild(callerOf(req), inputOf<typeof replyChild>(res).body));
  });
  router.post("/v1/agent-tools/answer_wait", validate(answerWait), async (req, res) => {
    res.json(await agentTools.answerWait(callerOf(req), inputOf<typeof answerWait>(res).body));
  });
  router.post("/v1/agent-tools/chain_after", validate(chainAfter), async (req, res) => {
    res.json(await agentTools.chainAfter(callerOf(req), inputOf<typeof chainAfter>(res).body));
  });
  router.post("/v1/agent-tools/hand_off", validate(handOff), async (req, res) => {
    res.status(202).json(await agentTools.handOff(callerOf(req), inputOf<typeof handOff>(res).body));
  });
  router.post("/v1/agent-tools/ask_research", validate(askResearch), async (req, res) => {
    res.status(201).json(await agentTools.askResearch(callerOf(req), inputOf<typeof askResearch>(res).body));
  });
  return router;
}
