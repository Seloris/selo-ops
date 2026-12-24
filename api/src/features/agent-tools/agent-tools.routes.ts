import { Router, type Request } from "express";
import { inputOf, validate } from "../../shared/validate.js";
import {
  answerWaitSchema,
  askResearchSchema,
  CALLER_HEADER,
  chainAfterSchema,
  cleanWorktreesSchema,
  createTicketSchema,
  dropHeldSchema,
  handOffSchema,
  landSchema,
  launchChildSchema,
  launchTicketSchema,
  listChildrenSchema,
  listSessionsSchema,
  listTicketsSchema,
  readConversationSchema,
  removeLandingSchema,
  replyChildSchema,
  ticketRefSchema,
  updateTicketSchema,
} from "./agent-tools.schema.js";
import type { AgentToolService } from "./agent-tools.service.js";

const listChildren = { query: listChildrenSchema };
const launchChild = { body: launchChildSchema };
const replyChild = { body: replyChildSchema };
const answerWait = { body: answerWaitSchema };
const chainAfter = { body: chainAfterSchema };
const dropHeld = { body: dropHeldSchema };
const readConversation = { body: readConversationSchema };
const handOff = { body: handOffSchema };
const askResearch = { body: askResearchSchema };
const listTickets = { body: listTicketsSchema };
const createTicket = { body: createTicketSchema };
const updateTicket = { body: updateTicketSchema };
const ticketRef = { body: ticketRefSchema };
const launchTicket = { body: launchTicketSchema };
const land = { body: landSchema };
const removeLanding = { body: removeLandingSchema };
const cleanWorktrees = { body: cleanWorktreesSchema };
const listSessions = { body: listSessionsSchema };

// `session` BR-76: scoped to the calling session, its header not authenticated, like a launch's `parentSessionId`: the API
// listens on loopback behind the Host guard (`app` FR-14) and these routes grant nothing the others do not.
const callerOf = (req: Request) => req.get(CALLER_HEADER);

// Public, like the whole application (see app.ts); each route checks its caller in the service.
export function agentToolsRoutes({ agentTools }: { agentTools: AgentToolService }): Router {
  const router = Router();
  router.get("/v1/agent-tools", async (req, res) => {
    res.json(await agentTools.catalogue(callerOf(req)));
  });
  router.get("/v1/agent-tools/list_children", validate(listChildren), async (req, res) => {
    res.json(await agentTools.listChildren(callerOf(req), inputOf<typeof listChildren>(res).query));
  });
  router.get("/v1/agent-tools/list_projects", async (req, res) => {
    res.json(await agentTools.listProjects(callerOf(req)));
  });
  router.post("/v1/agent-tools/launch_child", validate(launchChild), async (req, res) => {
    const launched = await agentTools.launchChild(callerOf(req), inputOf<typeof launchChild>(res).body);
    res.status(launched.queuedAfter === undefined ? 201 : 202).json(launched);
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
  router.post("/v1/agent-tools/drop_held", validate(dropHeld), async (req, res) => {
    res.json(await agentTools.dropHeld(callerOf(req), inputOf<typeof dropHeld>(res).body));
  });
  router.post("/v1/agent-tools/read_conversation", validate(readConversation), async (req, res) => {
    res.json(await agentTools.readConversation(callerOf(req), inputOf<typeof readConversation>(res).body));
  });
  router.post("/v1/agent-tools/hand_off", validate(handOff), async (req, res) => {
    res.status(202).json(await agentTools.handOff(callerOf(req), inputOf<typeof handOff>(res).body));
  });
  router.post("/v1/agent-tools/ask_research", validate(askResearch), async (req, res) => {
    res.status(201).json(await agentTools.askResearch(callerOf(req), inputOf<typeof askResearch>(res).body));
  });
  router.post("/v1/agent-tools/list_tickets", validate(listTickets), async (req, res) => {
    res.json(await agentTools.listTickets(callerOf(req), inputOf<typeof listTickets>(res).body));
  });
  router.post("/v1/agent-tools/create_ticket", validate(createTicket), async (req, res) => {
    res.status(201).json(await agentTools.createTicket(callerOf(req), inputOf<typeof createTicket>(res).body));
  });
  router.post("/v1/agent-tools/update_ticket", validate(updateTicket), async (req, res) => {
    res.json(await agentTools.updateTicket(callerOf(req), inputOf<typeof updateTicket>(res).body));
  });
  router.post("/v1/agent-tools/delete_ticket", validate(ticketRef), async (req, res) => {
    res.json(await agentTools.deleteTicket(callerOf(req), inputOf<typeof ticketRef>(res).body));
  });
  router.post("/v1/agent-tools/research_ticket", validate(ticketRef), async (req, res) => {
    res.json(await agentTools.researchTicket(callerOf(req), inputOf<typeof ticketRef>(res).body));
  });
  router.post("/v1/agent-tools/launch_ticket", validate(launchTicket), async (req, res) => {
    res.json(await agentTools.launchTicket(callerOf(req), inputOf<typeof launchTicket>(res).body));
  });
  router.get("/v1/agent-tools/list_landings", async (req, res) => {
    res.json(await agentTools.listLandings(callerOf(req)));
  });
  router.post("/v1/agent-tools/land", validate(land), async (req, res) => {
    res.status(201).json(await agentTools.land(callerOf(req), inputOf<typeof land>(res).body));
  });
  router.post("/v1/agent-tools/remove_landing", validate(removeLanding), async (req, res) => {
    res.json(await agentTools.removeLanding(callerOf(req), inputOf<typeof removeLanding>(res).body));
  });
  router.post("/v1/agent-tools/archive_merged_sessions", async (req, res) => {
    res.json(await agentTools.archiveMergedSessions(callerOf(req)));
  });
  router.post("/v1/agent-tools/clean_worktrees", validate(cleanWorktrees), async (req, res) => {
    res.json(await agentTools.cleanWorktrees(callerOf(req), inputOf<typeof cleanWorktrees>(res).body));
  });
  router.post("/v1/agent-tools/list_sessions", validate(listSessions), async (req, res) => {
    res.json(await agentTools.listSessions(callerOf(req), inputOf<typeof listSessions>(res).body));
  });
  return router;
}
