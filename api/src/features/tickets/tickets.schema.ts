import { z } from "zod";
import { problemDetailsSchema } from "../../shared/errors.js";
import { registry } from "../../shared/openapi.js";
import { attachedFileSchema, attachmentIdsSchema } from "../attachments/attachments.schema.js";
import { projectParamsSchema } from "../projects/projects.schema.js";
import { devLaunchSchema, testChoiceBodySchema, testChoiceSchema, tokensSchema } from "../sessions/sessions.schema.js";
import { REVIEW_KINDS } from "../sessions/sessions.export.js";
import { SIZES } from "../todos/todos.file.js";

// `ticket` BR-01: a project's tickets, `.planning/tickets.json` of its base checkout.
export const TICKET_TYPES = ["dev", "idea", "bug"] as const;
// `ticket` BR-07: the statuses stored in the file, `in_progress` and `ready` written before the steps (`session` BR-91) and
// by a launch, read from its session; the statuses a read gives, `framing`, `building` and `review` its session's step.
export const STORED_TICKET_STATUSES = ["new", "accepted", "in_progress", "ready", "done", "archived"] as const;
export const TICKET_STATUSES = ["new", "accepted", "framing", "building", "review", "done", "archived"] as const;
// `ticket` BR-29: the statuses retired as a move's target (`status_retired`).
export const RETIRED_TICKET_STATUSES = ["in_progress", "ready"] as const;
export const ticketTypeSchema = z.enum(TICKET_TYPES).meta({ id: "TicketType" });
export const storedTicketStatusSchema = z.enum(STORED_TICKET_STATUSES).meta({ id: "StoredTicketStatus" });
export const ticketStatusSchema = z.enum(TICKET_STATUSES).meta({ id: "TicketStatus" });
// A move's or a patch's target: a status a read gives, or a retired one, refused with its reason.
const ticketTargetSchema = z.enum([...TICKET_STATUSES, ...RETIRED_TICKET_STATUSES]);

const text = (max: number) => z.string().trim().max(max);
// `ticket` BR-21: a due date, a day with no time (YYYY-MM-DD, a real calendar day).
const dueDateSchema = z.iso.date();
// The fiche of each type (`ticket` BR-02); a field of another type is kept, so that a type switched back finds it.
export const ticketFieldsSchema = z
  .strictObject({
    description: text(4000).optional(),
    text: text(4000).optional(),
    scope: text(100).optional(),
    steps: text(4000).optional(),
    expected: text(2000).optional(),
    observed: text(2000).optional(),
    where: text(200).optional(),
    evidence: text(8000).optional(),
  })
  .meta({ id: "TicketFields" });

// `todo` BR-02, BR-03: a dev ticket's size, estimated or chosen.
export const ticketEstimateSchema = z
  .object({
    size: z.enum(SIZES).nullable(),
    weeklyPercent: z.number().nullable(),
    fiveHourPercent: z.number().nullable(),
    duration: z.string().nullable(),
    isSizeChosen: z.boolean(),
  })
  .meta({ id: "TicketEstimate" });

// `ticket` BR-09: what the history keeps; `research_failed`: a bug research that failed or answered out of shape
// (BR-12), its error as `to`; BR-17: `reason`, why an idea became a dev on its own (launched, or accepted out of triage);
// BR-27, BR-28: why a session was recorded (it cites the ticket, resumes its session, is the next step of its session, was created with it); BR-29: a status
// moved by stopping its session (`stopped`), delivered without a merge (`delivered`) or by a correction sent (`corrected`).
export const ticketEventSchema = z
  .object({
    at: z.string(),
    kind: z.enum(["created", "type", "status", "edited", "launched", "research", "research_failed", "session", "landed"]),
    from: z.string().nullable(),
    to: z.string().nullable(),
    reason: z.enum(["launched", "accepted", "cite", "resume", "next", "created", "stopped", "delivered", "corrected", "test", "abandoned"]).optional(),
    // `ticket` BR-32: the worktree of the branch an `abandoned` event took out of « File de test », where its work goes on.
    worktree: z.string().optional(),
    // `ticket` BR-24: a `launched` event of a launch as an orchestrator.
    mode: z.literal("orchestrator").optional(),
  })
  .meta({ id: "TicketEvent" });

// `ticket` BR-04: the file, the bug or the to-do item a ticket was read from, so that it is read once; BR-12: the bug
// research (`report`, its question's id) that created it, so that it creates one; BR-20: the recette's check (`recette`,
// `{recette id}:{check index}`) it was created from, so that a generation skips it.
export const ticketSourceSchema = z.object({ kind: z.enum(["idea", "todo", "bug", "report", "recette"]), key: z.string() }).meta({ id: "TicketSource" });
const recetteSourceSchema = z.strictObject({ kind: z.literal("recette"), key: z.string().trim().min(1).max(300) });
const reportedSessionSchema = z.string().trim().min(1).max(200);

export const ticketSchema = z
  .object({
    id: z.number().int().positive(),
    type: ticketTypeSchema,
    status: storedTicketStatusSchema,
    // `ticket` BR-07: set from the person's status menu or a drag, so that no link moves it until a launch.
    isStatusManual: z.boolean(),
    title: z.string(),
    fields: ticketFieldsSchema,
    estimate: ticketEstimateSchema.nullable(),
    // `ticket` BR-03: how it was written, the text typed in Auto and the type suggested.
    // `session`: created with its session (BR-28).
    intake: z.enum(["auto", "manual", "import", "session"]),
    rawText: z.string().nullable(),
    suggestedType: ticketTypeSchema.nullable(),
    // The tokens of the analysis whose suggestion wrote it; optional so that tickets stored before it still parse.
    intakeTokens: tokensSchema.optional(),
    source: ticketSourceSchema.nullable(),
    createdAt: z.string(),
    // `ticket` BR-06: handed to the dev agent, then the session that works on it.
    handedAt: z.string().nullable(),
    sessionId: z.string().nullable(),
    // `ticket` BR-24: launched as an orchestrator, `sessionId` then that orchestrator, its children `session` events
    // whose `from` is their orchestrator; absent for a dev agent's launch, so that tickets stored before it still parse.
    launchMode: z.literal("orchestrator").optional(),
    // `ticket` BR-19: the `/v1/projects` id its session runs in when handed on to another project, whose landings and
    // changelog then move it; optional so that tickets stored before it still parse.
    workProjectId: z.string().nullable().optional(),
    // `ticket` BR-08: its landed commit, once its session's work is on the base branch.
    landed: z.object({ sha: z.string(), at: z.string().nullable() }).nullable(),
    // `ticket` BR-10: the research session of « Approfondir (recherche) ».
    researchSessionId: z.string().nullable(),
    // `ticket` BR-12: the session a bug was reported from; optional so that tickets stored before it still parse.
    reportedSessionId: z.string().nullable().optional(),
    // `ticket` BR-12: the name of that session's project, the ticket living in Selo Ops' own; optional so that tickets stored before it still parse.
    reportedProject: z.string().nullable().optional(),
    // `ticket` BR-14: its attached files; optional so that tickets stored before it still parse.
    attachments: z.array(attachedFileSchema).optional(),
    // `ticket` BR-21: its due date, null once cleared; optional so that tickets stored before it still parse.
    dueDate: dueDateSchema.nullable().optional(),
    // `ticket` BR-29: marked delivered without a merge, « Livré sans merge »; optional so that tickets stored before it still parse.
    deliveredAt: z.string().nullable().optional(),
    // `ticket` BR-30: the sessions the person refused to attach to it (« Non »), never offered again for it.
    refusedSessionIds: z.array(z.string()).optional(),
    // `ticket` BR-31: « Passer par la file de test » once the person chose, absent while it follows the project's setting;
    // `isOnCheckout`: its last launch ran « Sur le checkout », with no branch to test.
    isTested: z.boolean().optional(),
    isOnCheckout: z.literal(true).optional(),
    history: z.array(ticketEventSchema),
  })
  .meta({ id: "StoredTicket" });
export type StoredTicket = z.infer<typeof ticketSchema>;

// `ticket` BR-15: why a ticket handed to the dev agent stalls, null while it does not; `agent_question` and `agent_paused`:
// its work still waits unsent, held by its dev agent's question or by the agent switched off or « En pause »; BR-25:
// `orchestrator_waiting`, its orchestrator waiting on the person; `queued`: its launch held behind a session holding its
// spec sheets (`session` BR-78), or just given back to be launched; BR-32: `test_abandoned`, its test abandoned, nothing of
// it at work since.
export const TICKET_STALLS = ["no_session", "session_ended", "session_gone", "agent_question", "agent_paused", "orchestrator_waiting", "queued", "test_abandoned"] as const;
export const TICKET_HOLDS = ["agent_question", "agent_paused", "queued"] as const;
// `ticket` BR-15: the session a queued ticket waits behind, and the project's ticket it works on, when one recorded it.
export const queuedBehindSchema = z.object({ sessionId: z.string(), name: z.string().nullable(), ticketId: z.number().int().nullable() }).meta({ id: "QueuedBehind" });
// `ticket` BR-18: `landingWorktree`, the worktree of the landing entry that holds its work, null without one.
// `ticket` BR-19: `landingProjectId`, that entry's project when it is another one the ticket was handed on to, else null.
// `ticket` BR-07: `status`, computed on each read from its session and its work; `session` BR-92: `passage`, 1 plus its
// session's returns from « Review ».
// `workbench` FR-76: `review`, the review waiting on the person (its session's, else its held entry's), null when none
// waits; `isHeld`, its landing entry « Retenu » (`project` BR-20), its review null when it cannot be read (« review illisible »).
export const ticketReviewSchema = z.object({ kind: z.enum(REVIEW_KINDS), reason: z.string().nullable() }).meta({ id: "TicketReview" });
// `ticket` BR-31: `testChoice`, null while its project's « File de test » is off, or for a work with no branch; inline,
// since a nullable reference to a component loses its null in the front's types.
export const ticketViewSchema = ticketSchema
  .extend({ status: ticketStatusSchema, passage: z.number().int().positive(), isEstimating: z.boolean(), stall: z.enum(TICKET_STALLS).nullable(), queuedBehind: queuedBehindSchema.nullable(), landingWorktree: z.string().nullable(), landingProjectId: z.string().nullable(), review: ticketReviewSchema.nullable(), isHeld: z.boolean(), testChoice: z.object(testChoiceSchema.shape).nullable() })
  .meta({ id: "Ticket" });
export type TicketView = z.infer<typeof ticketViewSchema>;

// `ticket` BR-30: a ticket out of sync with its session, its reason and its fixes, one click each: `stalled` (its stall
// given), `attach` (`sessionId` waits to attach to it, BR-27), `undelivered` (« Livré » with neither landing nor delivery).
export const TICKET_FIXES = ["resume", "relaunch", "deliver", "attach", "refuse", "reopen"] as const;
export const ticketGapSchema = z
  .object({
    ticketId: z.number().int(),
    kind: z.enum(["stalled", "attach", "undelivered"]),
    stall: z.enum(TICKET_STALLS).nullable(),
    sessionId: z.string().nullable(),
    fixes: z.array(z.enum(TICKET_FIXES)),
  })
  .meta({ id: "TicketGap" });
export type TicketGap = z.infer<typeof ticketGapSchema>;
// `ticket` BR-26: a read leaves the archived tickets out, their count, landed works and waiting entries aside, unless it asks for them alone.
export const ticketsResponseSchema = z
  .object({
    tickets: z.array(ticketViewSchema),
    skippedCount: z.number().int(),
    archivedCount: z.number().int(),
    archivedLandedShas: z.array(z.string()),
    archivedWaitingWorktrees: z.array(z.string()),
    gaps: z.array(ticketGapSchema),
  })
  .meta({ id: "TicketsResponse" });
export const ticketsQuerySchema = z.strictObject({ status: z.literal("archived").optional() });
// `workbench` FR-73: « Archiver les livrés ».
export const archiveDeliveredResponseSchema = z.object({ archivedCount: z.number().int() }).meta({ id: "ArchiveDeliveredResponse" });
export type TicketsResponse = z.infer<typeof ticketsResponseSchema>;

const titleSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[^\r\n]*$/, "One line");

const count = z.number().int().nonnegative();

// `workbench` FR-46: a ticket created from « Nouveau ticket ».
export const ticketInputSchema = z
  .strictObject({
    type: ticketTypeSchema,
    title: titleSchema,
    fields: ticketFieldsSchema.optional(),
    status: z.enum(["new", "accepted"]).optional(),
    intake: z.enum(["auto", "manual"]).optional(),
    rawText: z.string().trim().max(2000).optional(),
    suggestedType: ticketTypeSchema.optional(),
    // The suggestion's tokens, sent back by the window that asked for it.
    intakeTokens: z.strictObject({ input: count, cacheRead: count, cacheWrite: count, output: count }).optional(),
    // `ticket` BR-14: the files stored for it, by the ids their upload gave.
    attachments: attachmentIdsSchema.optional(),
    // `ticket` BR-20: the recette's check of « Créer un bug » (`workbench` FR-32) and the recette's session.
    source: recetteSourceSchema.optional(),
    reportedSessionId: reportedSessionSchema.optional(),
    // `ticket` BR-21: its due date.
    dueDate: dueDateSchema.optional(),
  })
  .meta({ id: "TicketInput" });
export type TicketInput = z.infer<typeof ticketInputSchema>;

// `workbench` FR-61, `ticket` BR-20: « Générer les tickets », each from a recette's check, created in « À trier » in one write.
export const ticketBatchSchema = z
  .strictObject({
    tickets: z
      .array(z.strictObject({ type: z.enum(["bug", "dev"]), title: titleSchema, fields: ticketFieldsSchema.optional(), source: recetteSourceSchema, reportedSessionId: reportedSessionSchema.optional() }))
      .min(1)
      // A recette rarely holds more checks; each dev starts its estimate at once.
      .max(100),
  })
  .meta({ id: "TicketBatchInput" });
export type TicketBatch = z.infer<typeof ticketBatchSchema>;
export const ticketBatchResponseSchema = z.object({ tickets: z.array(ticketViewSchema) }).meta({ id: "TicketBatch" });

// `workbench` FR-44, FR-45: an edit, a type switched, a status moved between « À trier », « Accepté » and « Archivé » for a
// ticket no session is attached to (`ticket` BR-29; any other move goes through …/move), a size chosen.
export const ticketPatchSchema = z
  .strictObject({
    title: titleSchema.optional(),
    type: ticketTypeSchema.optional(),
    fields: ticketFieldsSchema.optional(),
    status: ticketTargetSchema.optional(),
    size: z.enum(SIZES).optional(),
    // `ticket` BR-14: the whole list of its files, one added or removed.
    attachments: attachmentIdsSchema.optional(),
    // `ticket` BR-21: a due date set or changed, null clearing it.
    dueDate: dueDateSchema.nullable().optional(),
  })
  .meta({ id: "TicketPatch" });
export type TicketPatch = z.infer<typeof ticketPatchSchema>;

// `ticket` BR-03: the text typed in Auto and the files attached to it, of which the run reads the images alone.
export const ticketSuggestBodySchema = z.strictObject({ text: z.string().trim().min(1).max(2000), attachments: attachmentIdsSchema.optional() }).meta({ id: "TicketSuggestInput" });
export const ticketSuggestionSchema = z
  .object({ type: ticketTypeSchema, reason: z.string(), title: z.string(), fields: ticketFieldsSchema, model: z.string(), tokens: tokensSchema.nullable() })
  .meta({ id: "TicketSuggestion" });
export type TicketSuggestion = z.infer<typeof ticketSuggestionSchema>;

// `ticket` BR-29: a move to a column, with the action its question chose: `launch` (« Cadrage » or « Construction » of a
// ticket not attached), `stop` (back to « À trier », « Accepté » or « Archivé », its session stopped), `deliver` (« Mergé »,
// not landed, its session stopped), `relaunch` (« Cadrage » or « Construction » while it stalls), `resume` (a reply to its
// session, BR-30), `correct` (from « Review » to « Construction », `text` sent to its session as a reply, `session` BR-92).
export const TICKET_MOVE_ACTIONS = ["launch", "stop", "deliver", "relaunch", "resume", "correct"] as const;
export const ticketMoveSchema = z
  .strictObject({ status: ticketTargetSchema, action: z.enum(TICKET_MOVE_ACTIONS).optional(), text: z.string().trim().min(1).max(2000).optional() })
  .meta({ id: "TicketMove" });
export type TicketMove = z.infer<typeof ticketMoveSchema>;
// `ticket` BR-30: « Rattacher » (`isAccepted` true) or « Non » to a session waiting to attach.
export const ticketAttachSchema = z.strictObject({ sessionId: z.string().min(1).max(200), isAccepted: z.boolean() }).meta({ id: "TicketAttach" });

export const ticketParamsSchema = projectParamsSchema.extend({ ticketId: z.string().regex(/^\d{1,6}$/).transform(Number) });
// `dev-agent` BR-12: the launch choices of the button's menu (`workbench` FR-53); no body launches with the dev agent's own.
// `ticket` BR-31: `isTested`, « Passer par la file de test », kept on the ticket, never sent to the dev agent.
// `ticket` BR-24: `mode: "orchestrator"` starts an orchestrator instead, `launch.model` and `launch.effort` alone read.
export const ticketLaunchSchema = z.strictObject({ launch: devLaunchSchema.optional(), mode: z.literal("orchestrator").optional(), isTested: z.boolean().optional() }).optional();
export { testChoiceBodySchema as ticketTestChoiceSchema };

const problem = (description: string) => ({ description, content: { "application/problem+json": { schema: problemDetailsSchema } } });
const json = (schema: z.ZodType, description: string) => ({ description, content: { "application/json": { schema } } });
const params = projectParamsSchema;
const ticketParams = z.object({ id: z.string(), ticketId: z.string() });

registry.registerPath({
  method: "get",
  path: "/v1/projects/{id}/tickets",
  summary: "A project's tickets but the archived ones, the ideas, to-do items and bugs not read yet added first; status=archived, the archived ones alone",
  request: { params, query: ticketsQuerySchema },
  responses: { 200: json(ticketsResponseSchema, "The tickets"), 404: problem("No such project"), 503: problem("The tickets file cannot be read (tickets_unreadable)") },
});
registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/tickets",
  summary: "Create a ticket with the project's next number",
  request: { params, body: { content: { "application/json": { schema: ticketInputSchema } } } },
  responses: { 201: json(ticketViewSchema, "The ticket"), 400: problem("An invalid ticket, more than 5 files or one Selo Ops does not hold (attachment_unknown)"), 404: problem("No such project"), 503: problem("The tickets file cannot be read") },
});
registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/tickets/archive-delivered",
  summary: "Archive every « Livré » ticket of the project in one write, as set by hand",
  request: { params },
  responses: {
    200: json(archiveDeliveredResponseSchema, "How many tickets were archived"),
    404: problem("No such project"),
    500: problem("The file could not be written (tickets_write_failed)"),
    503: problem("The tickets file cannot be read (tickets_unreadable)"),
  },
});
registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/tickets/batch",
  summary: "Create tickets from a recette's checks in « À trier », in one write, skipping a check a ticket already records",
  request: { params, body: { content: { "application/json": { schema: ticketBatchSchema } } } },
  responses: {
    201: json(ticketBatchResponseSchema, "The tickets created, without the checks skipped"),
    400: problem("An invalid ticket: none is created"),
    404: problem("No such project"),
    500: problem("The file could not be written (tickets_write_failed)"),
    503: problem("The tickets file cannot be read (tickets_unreadable)"),
  },
});
registry.registerPath({
  method: "patch",
  path: "/v1/projects/{id}/tickets/{ticketId}",
  summary: "Edit a ticket, switch its type, move a ticket no session is attached to between « À trier », « À lancer » and « Archivé », choose its size or set its attached files",
  request: { params: ticketParams, body: { content: { "application/json": { schema: ticketPatchSchema } } } },
  responses: {
    200: json(ticketViewSchema, "The ticket"),
    400: problem("An invalid change, more than 5 files or one Selo Ops does not hold (attachment_unknown)"),
    404: problem("No such project or ticket"),
    409: problem("A status move that acts on its session (move_needs_choice), « Review » (step_follows_session), a retired status (status_retired) or a landed ticket's (move_refused): see the move"),
  },
});
registry.registerPath({
  method: "delete",
  path: "/v1/projects/{id}/tickets/{ticketId}",
  summary: "Delete a ticket, whatever its type or status; an imported ticket's source is never read again",
  request: { params: ticketParams },
  responses: {
    204: { description: "The ticket deleted" },
    404: problem("No such project or ticket"),
    500: problem("The file could not be written (tickets_write_failed)"),
    503: problem("The tickets file cannot be read (tickets_unreadable)"),
  },
});
registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/tickets/{ticketId}/launch",
  summary: "Hand a ticket to the project's dev agent, with the launch choices the person made, or to an orchestrator Selo Ops starts (mode orchestrator)",
  request: { params: ticketParams, body: { required: false, content: { "application/json": { schema: ticketLaunchSchema } } } },
  responses: {
    200: json(ticketViewSchema, "The ticket, in « Cadrage »"),
    400: problem("An attached file Selo Ops no longer holds (attachment_unknown)"),
    404: problem("No such project or ticket"),
    409: problem("Already handed, or its orchestrator waiting on the person (already_launched), no dev agent (no_dev_agent), or, for an orchestrator, a refusal of the launch or of the reply (cli_launch_off, quota_near…)"),
    502: problem("Claude Code was not found, or failed to start the orchestrator"),
    504: problem("Claude Code did not return within 30 s"),
  },
});
registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/tickets/{ticketId}/move",
  summary: "Move a ticket to a column, acting on its session as the action chosen says, a correction from « Review » sent to its session (`ticket` BR-29, `session` BR-92)",
  request: { params: ticketParams, body: { content: { "application/json": { schema: ticketMoveSchema } } } },
  responses: {
    200: json(ticketViewSchema, "The ticket moved"),
    404: problem("No such project or ticket"),
    409: problem(
      "The move asks first (move_needs_choice, a correction without its text included), its session's step decides it (step_follows_session), a retired status (status_retired), a stop while its work waits in the merge queue (ready_follows_queue), the move is not one the ticket takes (move_refused), its session takes no reply for a correction (not_resumable), or the launch, the stop or the reply refused",
    ),
  },
});
registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/tickets/{ticketId}/attach",
  summary: "Attach a session waiting for the ticket to it, or refuse it for good (`ticket` BR-27, BR-30)",
  request: { params: ticketParams, body: { content: { "application/json": { schema: ticketAttachSchema } } } },
  responses: { 200: json(ticketViewSchema, "The ticket"), 404: problem("No such project or ticket"), 409: problem("The session no longer waits for this ticket (not_a_candidate)") },
});
registry.registerPath({
  method: "put",
  path: "/v1/projects/{id}/tickets/{ticketId}/test-choice",
  summary: "Send the ticket's work through its project's « File de test », or not: the same choice as its session's",
  request: { params: ticketParams, body: { content: { "application/json": { schema: testChoiceBodySchema } } } },
  responses: {
    200: json(ticketViewSchema, "The ticket"),
    404: problem("No such project or ticket"),
    409: problem("The ticket has no such choice (no_test_choice), its branch is under test (branch_under_test), or its merge started (merge_started)"),
  },
});
registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/tickets/{ticketId}/research",
  summary: "Start a research session on an idea ticket, recorded on it",
  request: { params: ticketParams },
  responses: { 200: json(ticketViewSchema, "The ticket"), 404: problem("No such project or ticket"), 409: problem("The CLI mode is off (cli_launch_off)") },
});
registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/tickets/suggest",
  summary: "Suggest a ticket's type and fiche from a free text and its attached images, by one headless Claude run whose only tool reads those images",
  request: { params, body: { content: { "application/json": { schema: ticketSuggestBodySchema } } } },
  responses: {
    200: json(ticketSuggestionSchema, "The suggestion"),
    400: problem("An empty or too long text, more than 5 files or one Selo Ops does not hold (attachment_unknown)"),
    404: problem("No such project"),
    502: problem("The run failed or answered out of shape (suggest_failed)"),
    504: problem("No answer within 20 s, 60 s with an image (suggest_timeout)"),
  },
});
