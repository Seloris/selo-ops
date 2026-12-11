import { z } from "zod";
import { problemDetailsSchema } from "../../shared/errors.js";
import { registry } from "../../shared/openapi.js";
import { attachmentIdsSchema } from "../attachments/attachments.schema.js";
import { launchedSessionSchema, publicLaunchSessionSchema } from "../launches/launches.schema.js";
import { questionSchema, researchSchema } from "../questions/questions.schema.js";
import { chainedWorkBodySchema, devAgentWorkBodySchema, devLaunchSchema, handedWorkSchema, replyBodySchema, sessionSchema, waitAnswerBodySchema, waitParamsSchema } from "../sessions/sessions.schema.js";
import { ticketInputSchema, ticketPatchSchema, ticketViewSchema } from "../tickets/tickets.schema.js";

// `session` BR-76: the tools Selo Ops gives an orchestrator, a dev agent included, through the selo plugin's proxy, which
// knows no tool and relays this catalogue; the caller is the session the proxy runs in.

export const CALLER_HEADER = "x-selo-session-id";

const projectId = z.string().min(1).max(200);
const childId = z.string().min(1).max(200);

// BR-38, BR-76: no parent, no orchestrator child (the catalogue stays an orchestrator's), no « Action suivante » nor free session.
export const launchChildSchema = publicLaunchSessionSchema.omit({ parentSessionId: true, isOrchestrator: true, source: true, freeSessionId: true }).extend({ projectId });
// `session` BR-28: the run list_children gave, so that a reply never lands on a run the caller did not read.
export const replyChildSchema = z.strictObject({ childId, runId: replyBodySchema.shape.runId, prompt: replyBodySchema.shape.prompt, attachments: attachmentIdsSchema.optional() });
// One object rather than a union, so that the tool's input schema stays an object; its kind is checked against the wait.
// `session` BR-33: the stamp list_children gave, so that an answer never lands on a wait the caller did not read.
export const answerWaitSchema = z
  .strictObject({
    childId,
    stamp: waitParamsSchema.shape.stamp,
    answers: waitAnswerBodySchema.options[0].shape.answers.optional(),
    behavior: waitAnswerBodySchema.options[1].shape.behavior.optional(),
    message: waitAnswerBodySchema.options[1].shape.message,
  })
  .refine((a) => (a.answers === undefined) !== (a.behavior === undefined), "answers, or behavior, not both")
  .refine((a) => a.message === undefined || a.behavior !== undefined, "message only with behavior");
export const chainAfterSchema = z.strictObject(chainedWorkBodySchema.shape);
export const handOffSchema = devAgentWorkBodySchema.extend({ projectId });
export const askResearchSchema = researchSchema.extend({ projectId });

// `ticket` BR-22: no projectId, the caller's own project alone; BR-23: the statuses the dev agent may set.
const ticketId = z.number().int().positive();
export const createTicketSchema = ticketInputSchema.pick({ type: true, title: true, fields: true, status: true });
export const updateTicketSchema = ticketPatchSchema
  .pick({ title: true, fields: true })
  .extend({ ticketId, status: z.enum(["new", "accepted", "archived"]).optional() })
  .refine((u) => u.title !== undefined || u.fields !== undefined || u.status !== undefined, "title, fields or status");
export const launchTicketSchema = z.strictObject({ ticketId, launch: devLaunchSchema.optional() });

export type LaunchChild = z.infer<typeof launchChildSchema>;
export type ReplyChild = z.infer<typeof replyChildSchema>;
export type AnswerWait = z.infer<typeof answerWaitSchema>;
export type HandOff = z.infer<typeof handOffSchema>;
export type CreateTicket = z.infer<typeof createTicketSchema>;
export type UpdateTicket = z.infer<typeof updateTicketSchema>;
export type LaunchTicket = z.infer<typeof launchTicketSchema>;

export const childSchema = sessionSchema.pick({ id: true, name: true, request: true, folder: true, state: true, runId: true, isArchived: true, question: true, recap: true, waits: true, canReply: true }).meta({ id: "AgentToolChild" });
export const childrenSchema = z.object({ children: z.array(childSchema) });
export const toolProjectsSchema = z.object({
  projects: z.array(z.object({ id: z.string(), root: z.string(), baseBranch: z.string(), worktrees: z.array(z.object({ root: z.string(), branch: z.string().nullable() })) })),
});
export const toolTicketsSchema = z.object({
  tickets: z.array(ticketViewSchema.pick({ id: true, type: true, status: true, title: true, fields: true, stall: true, handedAt: true, sessionId: true }).extend({ dueDate: z.string().nullable() })),
});
// `handedToProjectId`: a bug's fix handed to the dev agent of the project holding its defect (`bug-monitor` BR-17), else null.
export const launchedTicketSchema = ticketViewSchema.extend({ handedToProjectId: z.string().nullable() });
// What a tool that returns nothing of its own answers: a blank result reads to an agent as nothing done.
export const toolDoneSchema = z.object({ isDone: z.literal(true) });

const NO_INPUT = z.strictObject({});

// The catalogue, in the order an orchestrator meets them; `input` gives the tool's JSON Schema. `ticket` BR-22: the ticket
// tools, a dev agent's alone, last.
export const AGENT_TOOLS = [
  { name: "list_children", method: "GET", input: NO_INPUT, description: "Your child sessions, open ones and those archived lately: id, name, request, folder, state, runId (its current run, for reply_child), isArchived, question, recap, waits (each with its stamp, for answer_wait, kind, isWaiting, questions or toolName and summary) and canReply." },
  { name: "list_projects", method: "GET", input: NO_INPUT, description: "The projects Selo Ops lists: id, root (the project's checkout), baseBranch (its selo.yaml's) and worktrees (root, branch)." },
  { name: "launch_child", method: "POST", input: launchChildSchema, description: "Start a child session of yours in a project's checkout or worktree (projectId and folder from list_projects): its command, title, name and options, and touches, the spec sheets the work touches (a launch whose sheet another work holds answers queuedAfter: Selo Ops gives it back in that session's event once free); you are its parent." },
  { name: "reply_child", method: "POST", input: replyChildSchema, description: "Send a prompt to one of your children whose turn ended (canReply true), on the run list_children just gave (its runId); refused run_changed once the child moved to another run." },
  { name: "answer_wait", method: "POST", input: answerWaitSchema, description: "Answer a wait of one of your children, named by the stamp list_children just gave (refused wait_changed once that wait no longer waits): answers for a question wait (each question's text to an option's label or a free text, a list of labels for a multiSelect one), behavior allow or deny (with an optional message) for a permission wait." },
  { name: "chain_after", method: "POST", input: chainAfterSchema, description: "Hold a work until one of your open children ends: Selo Ops gives it back with that child's « Job done » or failure, and you launch it then." },
  { name: "hand_off", method: "POST", input: handOffSchema, description: "Hand a work to another project's dev agent (projectId from list_projects), started when that project has none." },
  { name: "ask_research", method: "POST", input: askResearchSchema, description: "Ask Selo Ops' research a question on a project (projectId from list_projects); its answer comes in the project's « Recherches »." },
  { name: "list_tickets", method: "GET", input: NO_INPUT, description: "Your project's tickets: id (its number), type, status, title, fields (its fiche), dueDate, stall (why a handed ticket runs nowhere, else null), handedAt (null while never launched) and sessionId." },
  { name: "create_ticket", method: "POST", input: createTicketSchema, description: "Create a ticket in your project, with its next number: its type, title, fiche (fields) and status new (« À trier », the default) or accepted (« Accepté »)." },
  { name: "update_ticket", method: "POST", input: updateTicketSchema, description: "Edit one of your project's tickets: its title, its type's fiche texts (field_outside_fiche for another type's), its status new or accepted only while never launched, archived from any status but done (status_not_allowed otherwise); « En cours », « Prêt à merger » and « Livré » come from Selo Ops alone." },
  { name: "launch_ticket", method: "POST", input: launchTicketSchema, description: "Launch one of your project's tickets: Selo Ops hands its work to you as a handed work event, the ticket « En cours » (already_launched once handed, unless it stalls), with the launch choices given; handedToProjectId names the other project whose dev agent got it instead (a bug's fix whose defect lives there), else null." },
] as const satisfies readonly { name: string; method: "GET" | "POST"; input: z.ZodType; description: string }[];

export type AgentToolName = (typeof AGENT_TOOLS)[number]["name"];
export const TICKET_TOOLS: readonly AgentToolName[] = ["list_tickets", "create_ticket", "update_ticket", "launch_ticket"];

export const agentToolSchema = z.object({
  name: z.string(),
  description: z.string(),
  inputSchema: z.record(z.string(), z.unknown()),
  method: z.enum(["GET", "POST"]),
  path: z.string(),
});
export const agentToolsSchema = z.object({ tools: z.array(agentToolSchema) }).meta({ id: "AgentTools" });
export type AgentTool = z.infer<typeof agentToolSchema>;

const problem = (description: string) => ({ description, content: { "application/problem+json": { schema: problemDetailsSchema } } });
const headers = z.object({ [CALLER_HEADER]: z.string().optional().meta({ description: "The calling session's Claude Code session id" }) });
const json = (description: string, schema: z.ZodType) => ({ description, content: { "application/json": { schema } } });
// The statuses a tool's source route answers, its own description there.
const like = (route: string, statuses: number[]) => Object.fromEntries(statuses.map((s) => [s, problem(`As ${route}`)]));
const notDevAgent = problem("The caller is no project's dev agent (not_dev_agent)");
const refused = problem("The caller is no orchestrator (not_orchestrator), or the child named is not one of its own or is archived (not_your_child)");

registry.registerPath({
  method: "get",
  path: "/v1/agent-tools",
  summary: "The tools Selo Ops gives the calling session: the orchestrator tools to an orchestrator, the ticket tools too to a project's dev agent, none to any other session",
  request: { headers },
  responses: { 200: json("The catalogue, empty for a caller that gets no tool", agentToolsSchema) },
});

const responses: Record<AgentToolName, Record<number, unknown>> = {
  list_children: { 200: json("The caller's children", childrenSchema) },
  list_projects: { 200: json("The projects", toolProjectsSchema) },
  launch_child: {
    201: json("The child started", launchedSessionSchema),
    202: json("Nothing started: a sheet of its touches is held, the launch queued behind that session (queuedAfter) and given back in its event once free", launchedSessionSchema),
    ...like("POST /v1/projects/{id}/sessions", [404, 409, 422, 502, 504]),
    400: problem("As POST /v1/projects/{id}/sessions, a parentSessionId, isOrchestrator, source, freeSessionId or any other key it does not take included"),
  },
  reply_child: { 200: json("The prompt sent", toolDoneSchema), 409: problem("As POST /v1/sessions/{id}/reply") },
  answer_wait: { 200: json("The wait answered", toolDoneSchema), 400: problem("An answer whose shape does not match its wait's kind (answer_kind_mismatch)"), 409: problem("The wait named no longer waits (wait_changed), or as POST /v1/sessions/{id}/waits/{stamp}/answer") },
  chain_after: { 200: json("The work chained", toolDoneSchema), 409: problem("As POST /v1/sessions/{id}/chained") },
  hand_off: { 202: json("The work handed", handedWorkSchema), ...like("POST /v1/projects/{id}/dev-agent/work", [400, 404, 409, 422, 502]) },
  ask_research: { 201: json("The research asked", questionSchema), ...like("POST /v1/projects/{id}/research", [400, 404, 409, 502, 504]) },
  list_tickets: { 200: json("The caller's project's tickets", toolTicketsSchema), ...like("GET /v1/projects/{id}/tickets", [404, 503]) },
  create_ticket: {
    201: json("The ticket created", ticketViewSchema),
    ...like("POST /v1/projects/{id}/tickets", [404, 503]),
    400: problem("An invalid ticket, or a field outside its type's fiche (field_outside_fiche)"),
    500: problem("The tickets file could not be written (tickets_write_failed)"),
  },
  update_ticket: {
    200: json("The ticket", ticketViewSchema),
    ...like("PATCH /v1/projects/{id}/tickets/{ticketId}", [404, 503]),
    400: problem("An invalid change, or a field outside its type's fiche (field_outside_fiche)"),
    409: problem("A move to « À trier » or « Accepté » of a ticket launched once, or any move of a landed one (status_not_allowed)"),
    500: problem("The tickets file could not be written (tickets_write_failed)"),
  },
  launch_ticket: {
    200: json("The ticket, « En cours », with the other project whose dev agent got its work, else null", launchedTicketSchema),
    ...like("POST /v1/projects/{id}/tickets/{ticketId}/launch", [400, 404, 409, 503]),
    500: problem("The tickets file could not be written (tickets_write_failed)"),
  },
};

for (const tool of AGENT_TOOLS) {
  registry.registerPath({
    method: tool.method === "GET" ? "get" : "post",
    path: `/v1/agent-tools/${tool.name}`,
    summary: tool.description,
    request: tool.method === "GET" ? { headers } : { headers, body: { content: { "application/json": { schema: tool.input } } } },
    responses: { ...responses[tool.name], 403: TICKET_TOOLS.includes(tool.name) ? notDevAgent : refused } as Parameters<typeof registry.registerPath>[0]["responses"],
  });
}
