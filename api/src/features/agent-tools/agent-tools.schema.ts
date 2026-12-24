import { z } from "zod";
import { problemDetailsSchema } from "../../shared/errors.js";
import { registry } from "../../shared/openapi.js";
import { attachmentIdsSchema } from "../attachments/attachments.schema.js";
import { launchedSessionSchema, publicLaunchSessionSchema } from "../launches/launches.schema.js";
import { questionSchema, researchSchema } from "../questions/questions.schema.js";
import { WORKTREE_NAME } from "../projects/projects.landings.js";
import { cleanupPreviewSchema, cleanupRequestSchema, cleanupResultSchema, landingEntrySchema, landingsResponseSchema } from "../projects/projects.schema.js";
import { chainedWorkBodySchema, conversationSchema, devAgentWorkBodySchema, devLaunchSchema, handedWorkSchema, replyBodySchema, sessionSchema, waitAnswerBodySchema, waitParamsSchema } from "../sessions/sessions.schema.js";
import { RETIRED_TICKET_STATUSES, TICKET_STATUSES, ticketEstimateSchema, ticketInputSchema, ticketPatchSchema, ticketStatusSchema, ticketViewSchema } from "../tickets/tickets.schema.js";

// `session` BR-76: the tools Selo Ops gives an orchestrator, a dev agent included, through the selo plugin's proxy, which
// knows no tool and relays this catalogue; the caller is the session the proxy runs in.

export const CALLER_HEADER = "x-selo-session-id";

const projectId = z.string().min(1).max(200);
// `session` BR-76: a GET, its argument in the query, so that a session that read the catalogue before still calls it.
export const CHILDREN_PAGE = 20;
export const listChildrenSchema = z.strictObject({ archivedOffset: z.coerce.number().int().nonnegative().optional() });
// `session` BR-114: a session's id also taken as a reference writes it, « @{id} », its « @ » dropped once parsed, so that the
// published input schema stays the string's.
const sessionRef = z.string().min(1).max(200).transform((id) => id.replace(/^@/, ""));
const childId = sessionRef;

// `ticket` BR-31: nor the test choice, the person's alone.
// BR-38, BR-76: no parent, no orchestrator child (the catalogue stays an orchestrator's), no « Action suivante » nor free session.
export const launchChildSchema = publicLaunchSessionSchema.omit({ parentSessionId: true, isOrchestrator: true, source: true, freeSessionId: true, isTested: true }).extend({ projectId });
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
// The child named by childId (its id, as list_children gives it) or afterSessionId (the earlier name), exactly one.
export const chainAfterSchema = z
  .strictObject({ childId: childId.optional(), afterSessionId: sessionRef.optional(), work: chainedWorkBodySchema.shape.work })
  .refine((c) => (c.childId === undefined) !== (c.afterSessionId === undefined), "childId, or afterSessionId, not both");
export const handOffSchema = devAgentWorkBodySchema.extend({ projectId, source: devAgentWorkBodySchema.shape.source.unwrap().extend({ sessionId: sessionRef }).optional() });
export const askResearchSchema = researchSchema.extend({ projectId });
// `session` BR-81: a held work, by the id list_children gave.
export const dropHeldSchema = z.strictObject({ heldId: z.string().min(1).max(100) });
// `session` BR-81, BR-27: the free session attached to the caller, or a session of its dev agent's project (`dev-agent` BR-18), page by page, as GET /v1/sessions/{id}/conversation.
export const readConversationSchema = z
  .strictObject({ childId, before: z.number().int().nonnegative().optional(), from: z.number().int().nonnegative().optional() })
  .refine((q) => q.before === undefined || q.from === undefined, "before or from, not both");

// `ticket` BR-22: no projectId, the caller's own project alone; BR-23: any status, set by hand as the person's.
const ticketId = z.number().int().positive();
// `ticket` BR-07: a status read before the steps lists the steps it became (« En cours » its session's first two, « Prêt à
// merger » « Review »).
const readAs = (s: string): string[] => (s === "in_progress" ? ["framing", "building"] : s === "ready" ? ["review"] : [s]);
export const listTicketsSchema = z.strictObject({
  status: z
    .array(z.union([ticketStatusSchema, z.enum(RETIRED_TICKET_STATUSES)]))
    .min(1)
    .max(TICKET_STATUSES.length + RETIRED_TICKET_STATUSES.length)
    .transform((list) => [...new Set(list.flatMap(readAs))])
    .optional(),
});
export const createTicketSchema = ticketInputSchema.pick({ type: true, title: true, fields: true, status: true, dueDate: true }).extend({ size: ticketPatchSchema.shape.size });
export const updateTicketSchema = ticketPatchSchema
  .pick({ type: true, title: true, fields: true, status: true, size: true, dueDate: true })
  .extend({ ticketId })
  .refine((u) => Object.keys(u).some((k) => k !== "ticketId"), "type, title, fields, status, size or dueDate");
export const ticketRefSchema = z.strictObject({ ticketId });
export const launchTicketSchema = z.strictObject({ ticketId, launch: devLaunchSchema.optional() });

// `dev-agent` BR-17: the merge tools, on the caller's own project's « File de merge ».
const worktree = z.string().regex(WORKTREE_NAME);
export const landSchema = z.strictObject({
  worktrees: z
    .array(worktree)
    .min(1)
    .max(50)
    .refine((w) => new Set(w).size === w.length, "Each worktree once"),
  isQuotaOverride: z.boolean().optional(),
});
export const removeLandingSchema = z.strictObject({ worktree });
// `dev-agent` BR-18, BR-19: without projectId, the caller's own project.
export const SESSIONS_PAGE = 50;
export const listSessionsSchema = z.strictObject({ projectId: projectId.optional(), offset: z.number().int().nonnegative().optional() });
export const cleanWorktreesSchema = z.strictObject({ worktrees: cleanupRequestSchema.shape.worktrees.optional() });

export type ListChildren = z.infer<typeof listChildrenSchema>;
export type LaunchChild = z.infer<typeof launchChildSchema>;
export type ReplyChild = z.infer<typeof replyChildSchema>;
export type AnswerWait = z.infer<typeof answerWaitSchema>;
export type HandOff = z.infer<typeof handOffSchema>;
export type CreateTicket = z.infer<typeof createTicketSchema>;
export type UpdateTicket = z.infer<typeof updateTicketSchema>;
export type LaunchTicket = z.infer<typeof launchTicketSchema>;
export type ChainAfter = z.infer<typeof chainAfterSchema>;
export type ReadConversation = z.infer<typeof readConversationSchema>;
export type ListTickets = z.infer<typeof listTicketsSchema>;
export type Land = z.infer<typeof landSchema>;
export type ListSessions = z.infer<typeof listSessionsSchema>;

export const childSchema = sessionSchema.pick({ id: true, name: true, request: true, folder: true, state: true, runId: true, isArchived: true, question: true, recap: true, waits: true, canReply: true }).meta({ id: "AgentToolChild" });
// `session` BR-81: a work chained after a child (BR-71), or a launch queued behind a session holding its sheets (BR-78).
export const heldSchema = z
  .discriminatedUnion("kind", [
    z.object({ heldId: z.string(), kind: z.literal("chained"), childId: z.string(), work: z.string(), at: z.string().nullable() }),
    z.object({ heldId: z.string(), kind: z.literal("queued"), behindSessionId: z.string(), behindName: z.string().nullable(), name: z.string().nullable(), touches: z.array(z.string()), at: z.string().nullable() }),
  ])
  .meta({ id: "AgentToolHeld" });
export type Held = z.infer<typeof heldSchema>;
export const childrenSchema = z.object({ children: z.array(childSchema), archivedCount: z.number().int().nonnegative(), held: z.array(heldSchema) });
export const toolProjectsSchema = z.object({
  projects: z.array(z.object({ id: z.string(), root: z.string(), baseBranch: z.string(), worktrees: z.array(z.object({ root: z.string(), branch: z.string().nullable() })) })),
});
export const toolSessionsSchema = z.object({
  total: z.number().int().nonnegative(),
  sessions: z.array(sessionSchema.pick({ id: true, title: true, state: true, folder: true, isArchived: true, isResearch: true, parentId: true, updatedAt: true })),
});
export const toolTicketsSchema = z.object({
  tickets: z.array(ticketViewSchema.pick({ id: true, type: true, status: true, title: true, fields: true, stall: true, handedAt: true, sessionId: true }).extend({ size: ticketEstimateSchema.shape.size, dueDate: z.string().nullable() })),
});
// `dev-agent` BR-17: « File de merge » as the Dashboard Projet reads it and the merged sessions to archive.
export const toolLandingsSchema = landingsResponseSchema.extend({
  entries: z.array(landingEntrySchema.omit({ files: true, body: true }).extend({ ticketId: z.number().int().nullable() })),
  mergedSessionCount: z.number().int().nonnegative(),
});
// `failed`: the sessions whose archive failed, each with its reason, the others archived all the same.
export const archivedSessionsSchema = z.object({ archived: z.array(z.string()), failed: z.array(z.object({ id: z.string(), reason: z.string() })) });
// `ticket` BR-22: what a ticket created, edited or launched answers; list_tickets gives the rest.
export const ticketAnswerSchema = ticketViewSchema.pick({ id: true, status: true, title: true, stall: true });
// `handedToProjectId`: a bug's fix handed to the dev agent of the project holding its defect (`bug-monitor` BR-17), else null.
export const launchedTicketSchema = ticketAnswerSchema.extend({ handedToProjectId: z.string().nullable() });
// What a tool that returns nothing of its own answers: a blank result reads to an agent as nothing done.
export const toolDoneSchema = z.object({ isDone: z.literal(true) });

const NO_INPUT = z.strictObject({});

// The catalogue, in the order an orchestrator meets them; `input` gives the tool's JSON Schema; a tool with arguments is
// POST, its arguments the JSON body, but list_children. `ticket` BR-22, `dev-agent` BR-17, BR-18: the ticket and merge tools and the
// project's sessions, a dev agent's alone, last.
export const AGENT_TOOLS = [
  { name: "list_children", method: "GET", input: listChildrenSchema, description: "Your open child sessions: id, name, request, folder, state, runId (its current run, for reply_child), isArchived, question, recap (request and recap cut short), waits (each with its stamp, for answer_wait, kind, isWaiting, questions or toolName and summary) and canReply; archivedCount, your archived ones, given in their place 20 at a time, the last written first, with archivedOffset (0 for the first page); and held, the works Selo Ops holds for you: each chained after a child (kind chained, its childId and work) or each launch queued behind a session holding its spec sheets (kind queued, behindSessionId, behindName, the launch's name and touches), with its heldId and when it was held (at)." },
  { name: "list_projects", method: "GET", input: NO_INPUT, description: "The projects Selo Ops lists: id, root (the project's checkout), baseBranch (its selo.yaml's) and worktrees (root, branch)." },
  { name: "launch_child", method: "POST", input: launchChildSchema, description: "Start a child session of yours in a project's checkout or worktree (projectId and folder from list_projects): its command, title, name and options, and touches, the spec sheets the work touches, each whole ({slug}) or only the part it changes ({slug}#{zone}, {slug}#FR-nn, {slug}#BR-nn; one the sheet has not is refused sheet_part_unknown); a launch whose sheet another work holds answers queuedAfter: Selo Ops holds it and starts it itself once free, never launch it again; you are its parent." },
  { name: "reply_child", method: "POST", input: replyChildSchema, description: "Send a prompt to one of your children whose turn ended (canReply true), on the run list_children just gave (its runId); refused run_changed once the child moved to another run." },
  { name: "answer_wait", method: "POST", input: answerWaitSchema, description: "Answer a wait of one of your children, named by the stamp list_children just gave (refused wait_changed once that wait no longer waits): answers for a question wait (each question's text to an option's label or a free text, a list of labels for a multiSelect one), behavior allow or deny (with an optional message) for a permission wait." },
  { name: "chain_after", method: "POST", input: chainAfterSchema, description: "Hold a work until one of your open children ends (childId): Selo Ops gives it back with that child's « Job done » or failure, and you launch it then." },
  { name: "drop_held", method: "POST", input: dropHeldSchema, description: "Drop a work Selo Ops holds for you (its heldId from list_children's held), only on the person's request: Selo Ops forgets it and never gives it back (held_unknown once gone)." },
  { name: "read_conversation", method: "POST", input: readConversationSchema, description: "Read the conversation of the free session attached to you (childId), the person's exchange you were given at your launch, or, when you are a project's dev agent, of any session of your project (of every project when yours is Selo Ops' own), a research included, whoever started it, its id from list_sessions: its newest messages, oldest first, then an older page with before (the page's before), or every message from an offset with from; any other session is refused not_your_child." },
  { name: "hand_off", method: "POST", input: handOffSchema, description: "Hand a work to another project's dev agent (projectId from list_projects): request, the work with its decisions; when it has one, title, ticketId (its ticket, originProjectId's when given), origin (the idea, bug or todo it comes from, its kind and its id as key; a bug refused bug_fix_elsewhere outside the project holding its defect), attachments (its files' ids, their references in the request), launch (the person's launch choices), folder (the checkout or worktree it goes on in) and source (the session and run whose next step it is). originProjectId, the project it is handed on from: only with it is a missing dev agent started, and a work refused agent_disabled (its dev agent off) or handoff_same_project; without it, a project with no dev agent is refused no_dev_agent." },
  { name: "ask_research", method: "POST", input: askResearchSchema, description: "Ask Selo Ops' research a question on a project (projectId from list_projects): text, the question with its context, 2000 characters at most; its answer comes in the project's « Recherches », which the project's dev agent also reads with read_conversation, its childId the agentSessionId answered." },
  { name: "list_tickets", method: "POST", input: listTicketsSchema, description: "Your project's tickets: id (its number), type, status (new « À trier », accepted « À lancer », framing « Cadrage », building « Construction », review « Review », done « Mergé », archived « Archivé »: a launched ticket's step follows its session), title, fields (its fiche), size, dueDate, stall (why a handed ticket runs nowhere, else null; queued: its launch waits behind a session holding its spec sheets, Selo Ops starting it itself once free, or was given back to you, its start refused), handedAt (null while never launched) and sessionId; those neither done nor archived unless status lists the statuses you want (in_progress reads framing and building, ready review)." },
  { name: "create_ticket", method: "POST", input: createTicketSchema, description: "Create a ticket in your project, with its next number: its type, title, fiche (fields), size, dueDate and status new (« À trier », the default) or accepted (« À lancer »); answers its id, status, title and stall." },
  { name: "update_ticket", method: "POST", input: updateTicketSchema, description: "Edit one of your project's tickets: its type (the fiche's other texts kept), title, fiche texts of its type (field_outside_fiche for another type's), size, dueDate (null clears it) and status as the person's drag: new, accepted or archived set by hand for a ticket not launched (the links no longer move it until it is launched again), framing or building to launch it (or launch it again while it stalls), done to mark it delivered without a merge, new, accepted or archived to stop its session; review and a move its session's step decides are refused (step_follows_session), in_progress and ready too (status_retired), and from review to building a correction asks for its text (move_needs_choice): reply to its session yourself; answers its id, status, title and stall." },
  { name: "delete_ticket", method: "POST", input: ticketRefSchema, description: "Delete one of your project's tickets, only one the person named in your session (else archive it with update_ticket): its number is never given again." },
  { name: "research_ticket", method: "POST", input: ticketRefSchema, description: "Deepen an idea ticket of your project (ticketId) through Selo Ops' research (« Approfondir »), recorded on the ticket: a reply to the ticket's earlier research, refused with its reason while that one takes none for now, or a new research when it has none or that one is gone." },
  { name: "launch_ticket", method: "POST", input: launchTicketSchema, description: "Launch one of your project's tickets: Selo Ops hands its work to you as a handed work event, the ticket in « Cadrage » (already_launched once handed, unless it stalls), with the launch choices given; answers its id, status, title and stall, and handedToProjectId, the other project whose dev agent got it instead (a bug's fix whose defect lives there), else null." },
  { name: "list_landings", method: "GET", input: NO_INPUT, description: "Your project's « File de merge »: the landing running (runningLanding, its worktrees), each entry (worktree, status, an « Échec »'s reason, subject, ticketId, readyAt, isOrphan, stall, isHeld: « Retenu » until the person validates its review, isInGuidedReview: until the person ends its guided review, never landed; test.isAwaiting: in « File de test » until the person tested it, never landed) and mergedSessionCount (the merged sessions archive_merged_sessions would archive)." },
  { name: "land", method: "POST", input: landSchema, description: "Land entries of your project's « File de merge », only on the person's explicit request (worktrees: one, an « Échec » one included, or several « Prêt » or interrupted ones as one release train, oldest first); refused landing_running, landing_guided_review (the person's guided review of it under way), landing_launched, landing_orphan, landing_not_ready, landing_on_base, landing_awaiting_test or branch_under_test (« File de test »: the person's test first), test_queue_unreadable or quota_near (isQuotaOverride only when the person asks)." },
  { name: "remove_landing", method: "POST", input: removeLandingSchema, description: "Remove an entry of your project's « File de merge » (its worktree), only on the person's request: its worktree and branch are left as they are." },
  { name: "archive_merged_sessions", method: "POST", input: NO_INPUT, description: "Archive your project's merged sessions (the landing sessions ended and the works they landed, none running, waiting or pinned), only on the person's request; answers the ids archived and those that failed (failed, each with its reason)." },
  { name: "clean_worktrees", method: "POST", input: cleanWorktreesSchema, description: "Without worktrees: the worktrees of your project « Nettoyer » would remove (their work landed), each with its size and its skip reason. With worktrees (names from that list), only on the person's request: removes them, answering what was removed and what was not." },
  { name: "list_sessions", method: "POST", input: listSessionsSchema, description: `The sessions of your project, whoever started them, archived ones included, the last written first, ${SESSIONS_PAGE} from offset (0 by default): id (read_conversation's childId), title, state, folder, isArchived, isResearch, parentId and updatedAt, with their total. A session written meanwhile moves to the first page: read offset 0 again before saying none matches. projectId (from list_projects) names another project only when yours is Selo Ops' own, else refused not_your_project. Read-only: you still drive your own children alone.` },
] as const satisfies readonly { name: string; method: "GET" | "POST"; input: z.ZodType; description: string }[];

export type AgentToolName = (typeof AGENT_TOOLS)[number]["name"];
export const TICKET_TOOLS: readonly AgentToolName[] = ["list_tickets", "create_ticket", "update_ticket", "delete_ticket", "research_ticket", "launch_ticket"];
export const MERGE_TOOLS: readonly AgentToolName[] = ["list_landings", "land", "remove_landing", "archive_merged_sessions", "clean_worktrees"];
// A project's dev agent's own tools, refused not_dev_agent to any other caller.
export const DEV_AGENT_TOOLS: readonly AgentToolName[] = [...TICKET_TOOLS, ...MERGE_TOOLS, "list_sessions"];
// The six tools nearly every dev agent's session searched for as it started (2026-12): loaded with it, no search. The others
// stay deferred, their definitions out of its first turn.
export const ALWAYS_LOADED_TOOLS: readonly AgentToolName[] = ["list_children", "launch_child", "list_tickets", "create_ticket", "launch_ticket", "list_landings"];

export const agentToolSchema = z.object({
  name: z.string(),
  description: z.string(),
  inputSchema: z.record(z.string(), z.unknown()),
  method: z.enum(["GET", "POST"]),
  path: z.string(),
  isAlwaysLoaded: z.boolean().meta({ description: "Loaded with the session, never searched for: the proxy relays it as _meta anthropic/alwaysLoad" }),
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
const unreadable = problem("The caller is no orchestrator (not_orchestrator), or the session named is neither the free session attached to it nor a session its dev agent may read (not_your_child)");

registry.registerPath({
  method: "get",
  path: "/v1/agent-tools",
  summary: "The tools Selo Ops gives the calling session: the orchestrator tools to an orchestrator, the ticket, merge and sessions tools too to a project's dev agent, none to any other session",
  request: { headers },
  responses: { 200: json("The catalogue, empty for a caller that gets no tool", agentToolsSchema) },
});

const responses: Record<AgentToolName, Record<number, unknown>> = {
  list_children: { 200: json("The caller's children", childrenSchema) },
  list_projects: { 200: json("The projects", toolProjectsSchema) },
  launch_child: {
    201: json("The child started", launchedSessionSchema),
    202: json("Nothing started: a sheet of its touches is held, the launch queued behind that session (queuedAfter), which Selo Ops starts itself once free", launchedSessionSchema),
    ...like("POST /v1/projects/{id}/sessions", [404, 409, 422, 502, 504]),
    400: problem("As POST /v1/projects/{id}/sessions, a parentSessionId, isOrchestrator, source, freeSessionId or any other key it does not take included"),
  },
  reply_child: { 200: json("The prompt sent", toolDoneSchema), 409: problem("As POST /v1/sessions/{id}/reply") },
  answer_wait: { 200: json("The wait answered", toolDoneSchema), 400: problem("An answer whose shape does not match its wait's kind (answer_kind_mismatch)"), 409: problem("The wait named no longer waits (wait_changed), or as POST /v1/sessions/{id}/waits/{stamp}/answer") },
  chain_after: { 200: json("The work chained", toolDoneSchema), 400: problem("childId and afterSessionId both, or neither"), 409: problem("As POST /v1/sessions/{id}/chained") },
  drop_held: { 200: json("The work forgotten", toolDoneSchema), 404: problem("No work of the caller held under this id (held_unknown)") },
  read_conversation: { 200: json("A page of the conversation", conversationSchema), ...like("GET /v1/sessions/{id}/conversation", [400, 404]), 403: unreadable },
  hand_off: { 202: json("The work handed", handedWorkSchema), ...like("POST /v1/projects/{id}/dev-agent/work", [400, 404, 409, 422, 502]) },
  ask_research: { 201: json("The research asked", questionSchema), ...like("POST /v1/projects/{id}/research", [400, 404, 409, 502, 504]) },
  list_tickets: { 200: json("The caller's project's tickets", toolTicketsSchema), ...like("GET /v1/projects/{id}/tickets", [404, 503]) },
  create_ticket: {
    201: json("The ticket created", ticketAnswerSchema),
    ...like("POST /v1/projects/{id}/tickets", [404, 503]),
    400: problem("An invalid ticket, or a field outside its type's fiche (field_outside_fiche)"),
    500: problem("The tickets file could not be written (tickets_write_failed)"),
  },
  update_ticket: {
    200: json("The ticket", ticketAnswerSchema),
    ...like("PATCH /v1/projects/{id}/tickets/{ticketId}", [404, 503]),
    400: problem("An invalid change, or a field outside its type's fiche (field_outside_fiche)"),
    500: problem("The tickets file could not be written (tickets_write_failed)"),
  },
  delete_ticket: { 200: json("The ticket deleted", toolDoneSchema), ...like("DELETE /v1/projects/{id}/tickets/{ticketId}", [404, 500, 503]) },
  research_ticket: { 200: json("The ticket, its research recorded", ticketViewSchema), ...like("POST /v1/projects/{id}/tickets/{ticketId}/research", [404, 409, 502]) },
  launch_ticket: {
    200: json("The ticket, in « Cadrage », with the other project whose dev agent got its work, else null", launchedTicketSchema),
    ...like("POST /v1/projects/{id}/tickets/{ticketId}/launch", [400, 404, 409, 503]),
    500: problem("The tickets file could not be written (tickets_write_failed)"),
  },
  list_landings: { 200: json("The caller's project's « File de merge »", toolLandingsSchema), 404: problem("No such project") },
  land: {
    201: json("The landing session started, a release train's for several worktrees", launchedSessionSchema),
    ...like("POST /v1/projects/{id}/landings/{worktree}/launch and POST /v1/projects/{id}/landings/train", [400, 404, 409, 502, 504]),
  },
  remove_landing: { 200: json("The entry removed", toolDoneSchema), ...like("DELETE /v1/projects/{id}/landings/{worktree}", [404, 409, 500]) },
  archive_merged_sessions: { 200: json("The ids of the sessions archived", archivedSessionsSchema) },
  clean_worktrees: {
    200: json("Without worktrees, the cleanup's preview; with them, what was removed and what was not", z.union([cleanupPreviewSchema, cleanupResultSchema])),
    ...like("GET and POST /v1/projects/{id}/worktrees/cleanup", [400, 404, 409, 502]),
  },
  list_sessions: {
    200: json("A page of the project's sessions", toolSessionsSchema),
    403: problem("The caller is no project's dev agent (not_dev_agent), or names another project while its own is not Selo Ops' (not_your_project)"),
    404: problem("No such project"),
  },
};

for (const tool of AGENT_TOOLS) {
  registry.registerPath({
    method: tool.method === "GET" ? "get" : "post",
    path: `/v1/agent-tools/${tool.name}`,
    summary: tool.description,
    request: tool.method === "GET" ? { headers, ...(tool.input === NO_INPUT ? {} : { query: tool.input }) } : { headers, body: { content: { "application/json": { schema: tool.input } } } },
    responses: { 403: DEV_AGENT_TOOLS.includes(tool.name) ? notDevAgent : refused, ...responses[tool.name] } as Parameters<typeof registry.registerPath>[0]["responses"],
  });
}
