import { z } from "zod";
import { problemDetailsSchema } from "../../shared/errors.js";
import { registry } from "../../shared/openapi.js";

// `question-sheet` BR-01: a session's « Fiche de questions », named by its session.
export const sheetParamsSchema = z.object({ id: z.string().min(1) });
export const sheetPointParamsSchema = sheetParamsSchema.extend({ number: z.string().regex(/^[DQ][1-9]\d{0,2}$/) });

// Asked and not there yet, its first reply unreadable, open, closed.
const sheetStateSchema = z.enum(["requested", "unreadable", "open", "closed"]).meta({ id: "QuestionSheetState" });

const countsFields = {
  // The points the session has not withdrawn, and those « Validé » or « Répondu ».
  pointCount: z.number().int(),
  treatedCount: z.number().int(),
};

// What the sessions list carries of each sheet (sessions-live FR-166, FR-168): its discussions not ended, one of them at work.
export const sheetSummarySchema = z
  .object({ sessionId: z.string(), state: sheetStateSchema, ...countsFields, discussionCount: z.number().int(), isDiscussionWorking: z.boolean() })
  .meta({ id: "QuestionSheetSummary" });
export type SheetSummary = z.infer<typeof sheetSummarySchema>;

export const sheetPointSchema = z
  .object({
    number: z.string(),
    kind: z.enum(["decision", "question"]),
    title: z.string(),
    context: z.string(),
    // Null on a question without a recommendation: « D'accord » is not offered.
    proposal: z.string().nullable(),
    // The sub-session it comes from, null for the sheet's own session.
    source: z.object({ sessionId: z.string(), name: z.string() }).nullable(),
    // `question-sheet` BR-05.
    status: z.enum(["open", "validated", "answered", "discussed"]),
    // The discussion it is « En discussion » in.
    discussionId: z.string().nullable(),
    // The person's text as they typed it: the answer, or a note beside « D'accord ».
    text: z.string(),
    isAgreed: z.boolean(),
    // `question-sheet` BR-07: « Nouveau », « Retiré par la session », and « Modifié » with the text the person had treated.
    isNew: z.boolean(),
    isWithdrawn: z.boolean(),
    previous: z.object({ title: z.string(), context: z.string(), proposal: z.string().nullable(), at: z.iso.datetime(), status: z.enum(["validated", "answered"]) }).nullable(),
    // `question-sheet` BR-09: « en attente », « envoyé » or « changé, à renvoyer »; `at`: when its last answer went.
    send: z.object({ state: z.enum(["queued", "sent", "changed"]), at: z.iso.datetime().nullable() }).nullable(),
  })
  .meta({ id: "SheetPoint" });

export const sheetDiscussionSchema = z
  .object({
    id: z.string(),
    // « Fiche », one per sheet; else one opened apart, named by its points.
    isMain: z.boolean(),
    // Its own session, in no list; read whole, waited on and queued for as any session by its id.
    sessionId: z.string(),
    // `question-sheet` BR-12: « Claude répond… », « Conclusion à valider », « À toi de répondre », « Terminée ».
    state: z.enum(["answering", "to-validate", "your-turn", "ended"]),
    numbers: z.array(z.string()),
    startedAt: z.iso.datetime(),
    endedAt: z.iso.datetime().nullable(),
    // `question-sheet` BR-11, oldest first; `offset`: the message of the thread that proposed it.
    conclusions: z.array(
      z.object({
        id: z.string(),
        number: z.string(),
        text: z.string(),
        at: z.iso.datetime(),
        offset: z.number().int(),
        state: z.enum(["waiting", "accepted", "refused", "replaced", "dropped"]),
        settledAt: z.iso.datetime().nullable(),
      }),
    ),
    // Queued, or not read in the thread yet; one the thread gives too has its id in `messageIds`.
    pendingMessages: z.array(z.object({ id: z.string(), text: z.string(), numbers: z.array(z.string()), at: z.iso.datetime(), isQueued: z.boolean() })),
  })
  .meta({ id: "SheetDiscussion" });
export type SheetDiscussionDto = z.infer<typeof sheetDiscussionSchema>;

export const questionSheetSchema = z
  .object({
    sessionId: z.string(),
    id: z.string(),
    state: sheetStateSchema,
    // When the session's last shape was kept; null until the first one.
    preparedAt: z.iso.datetime().nullable(),
    closedAt: z.iso.datetime().nullable(),
    isWithSubSessions: z.boolean(),
    // The request under way, its message cancelled or sent now through the session's queue while `queueItemId` is set.
    request: z.object({ askedAt: z.iso.datetime(), queueItemId: z.string().nullable() }).nullable(),
    // `question-sheet` BR-03: why the last request gave no sheet, and its raw text, to show as text only.
    unreadable: z.object({ reason: z.string(), raw: z.string(), at: z.iso.datetime() }).nullable(),
    ...countsFields,
    decisionCount: z.number().int(),
    validatedDecisionCount: z.number().int(),
    lastSend: z.object({ count: z.number().int(), openCount: z.number().int(), at: z.iso.datetime() }).nullable(),
    // Oldest first, the ended ones included.
    discussions: z.array(sheetDiscussionSchema),
    points: z.array(sheetPointSchema),
  })
  .meta({ id: "QuestionSheet" });
export type QuestionSheetDto = z.infer<typeof questionSheetSchema>;

// The session's own text only, for the session to copy; never an answer.
export const sheetSourceSchema = z
  .object({
    sheetId: z.string(),
    points: z.array(z.object({ number: z.string(), title: z.string(), context: z.string(), proposal: z.string().nullable(), sessionId: z.string().nullable() })),
  })
  .meta({ id: "QuestionSheetSource" });
export type SheetSource = z.infer<typeof sheetSourceSchema>;

export const askSheetSchema = z.strictObject({ isWithSubSessions: z.boolean().default(false) }).meta({ id: "AskQuestionSheet" });

export const SHEET_TEXT_MAX = 2000;
// `question-sheet` BR-05, BR-06: the text as typed, « D'accord » pressed or withdrawn; what is absent stays as it is.
export const answerPointSchema = z
  .strictObject({ text: z.string().max(SHEET_TEXT_MAX).optional(), isAgreed: z.boolean().optional() })
  .refine((body) => body.text !== undefined || body.isAgreed !== undefined, "text or isAgreed")
  .meta({ id: "AnswerSheetPoint" });
export type AnswerPoint = z.infer<typeof answerPointSchema>;

// `question-sheet` BR-08: the points picked; absent, every treated one not sent yet or changed since.
export const sendSheetSchema = z.strictObject({ numbers: z.array(z.string().max(10)).min(1).max(1000).optional() }).meta({ id: "SendQuestionSheet" });
export const sheetPreviewSchema = z.object({ message: z.string(), numbers: z.array(z.string()), openNumbers: z.array(z.string()) }).meta({ id: "QuestionSheetPreview" });
export type SheetPreview = z.infer<typeof sheetPreviewSchema>;

// `question-sheet` BR-14: « Envoyer et clore », or « Clore sans envoyer ».
export const closeSheetSchema = z.strictObject({ isSending: z.boolean() }).meta({ id: "CloseQuestionSheet" });

// `question-sheet` BR-10: to « Fiche » (started or resumed), to one opened apart by its id, or opening one for its points;
// `isQuotaOverride`: the person's « lancer quand même » (`session` BR-68).
export const discussionMessageSchema = z
  .strictObject({
    discussion: z.union([z.enum(["main", "new"]), z.uuid()]),
    text: z.string().trim().min(1).max(SHEET_TEXT_MAX),
    numbers: z.array(z.string().max(10)).max(1000).default([]),
    isQuotaOverride: z.boolean().default(false),
  })
  .refine((body) => body.discussion !== "new" || body.numbers.length > 0, { message: "A discussion opened apart has its points", path: ["numbers"] })
  .meta({ id: "SendSheetDiscussionMessage" });
export type DiscussionMessage = z.infer<typeof discussionMessageSchema>;
export const discussionParamsSchema = sheetParamsSchema.extend({ discussionId: z.uuid() });
export const conclusionParamsSchema = discussionParamsSchema.extend({ conclusionId: z.uuid() });
// `question-sheet` BR-11: « Accepter », « Remplacer ma réponse », « Non ».
export const settleConclusionSchema = z.strictObject({ action: z.enum(["accept", "replace", "refuse"]) }).meta({ id: "SettleSheetConclusion" });
export type SettleConclusion = z.infer<typeof settleConclusionSchema>;

const problem = (description: string) => ({ description, content: { "application/problem+json": { schema: problemDetailsSchema } } });
const json = <T extends z.ZodType>(description: string, schema: T) => ({ description, content: { "application/json": { schema } } });
const body = <T extends z.ZodType>(schema: T) => ({ content: { "application/json": { schema } } });
const sheet = (description: string) => json(description, questionSheetSchema);
const missing = problem("The session has no question sheet");
const refused = "archived (session_archived), or the reply refused as POST /v1/sessions/{id}/reply says";
const failed = { 502: problem("Claude Code failed to stop or resume the session, or started a copy"), 504: problem("Claude Code or the session's process timed out") };
const PATH = "/v1/sessions/{id}/question-sheet";

registry.registerPath({ method: "get", path: PATH, summary: "A session's question sheet, its points and the person's answers", request: { params: sheetParamsSchema }, responses: { 200: sheet("The sheet"), 404: missing } });
registry.registerPath({
  method: "get",
  path: `${PATH}/source`,
  summary: "The sheet's current points as the session wrote them, for the session to copy; never an answer",
  request: { params: sheetParamsSchema },
  responses: { 200: json("The session's own text", sheetSourceSchema), 404: missing },
});
registry.registerPath({
  method: "post",
  path: `${PATH}/ask`,
  summary: "Ask the session to prepare or update its question sheet: as a reply, or queued while it works in the background",
  request: { params: sheetParamsSchema, body: body(askSheetSchema) },
  responses: {
    202: sheet("The sheet, its request under way"),
    404: problem("The session is not listed"),
    409: problem(`A request is already under way (sheet_request_pending) or an action on the sheet is (sheet_busy), the session is outside the export or not seen yet (sheet_unavailable), no orchestrator nor dev agent while sub-sessions are asked (sheet_no_sub_sessions), ${refused}`),
    ...failed,
  },
});
registry.registerPath({
  method: "put",
  path: `${PATH}/points/{number}`,
  summary: "Save the person's answer to one point: their text, « D'accord »; the last write wins",
  request: { params: sheetPointParamsSchema, body: body(answerPointSchema) },
  responses: {
    200: sheet("The sheet"),
    400: problem("A text over 2000 characters, or nothing to save"),
    404: problem("No such sheet or point"),
    409: problem("The sheet is closed (sheet_closed), or the point has no decision nor recommendation to agree with (sheet_no_proposal)"),
  },
});
registry.registerPath({
  method: "post",
  path: `${PATH}/preview`,
  summary: "The very message a send of these points gives the session; nothing is sent",
  request: { params: sheetParamsSchema, body: body(sendSheetSchema) },
  responses: {
    200: json("The message, the points it carries and those left open", sheetPreviewSchema),
    404: missing,
    409: problem("The sheet is closed (sheet_closed)"),
    422: problem("Nothing treated to send (sheet_nothing_to_send), a point picked that is not treated (sheet_point_not_treated), or a message over 20 000 characters (sheet_message_too_long)"),
  },
});
registry.registerPath({
  method: "post",
  path: `${PATH}/send`,
  summary: "Send the session the answers of these points, or of every treated one not sent yet: one reply, or one queued message",
  request: { params: sheetParamsSchema, body: body(sendSheetSchema) },
  responses: {
    200: sheet("The sheet, its points marked"),
    404: missing,
    409: problem(`The sheet is closed (sheet_closed), an action on it is under way (sheet_busy), ${refused}`),
    422: problem("As the preview"),
    ...failed,
  },
});
registry.registerPath({
  method: "post",
  path: `${PATH}/close`,
  summary: "Close the sheet, read-only; with isSending, what is treated and not sent goes first, a refused send leaving it open",
  request: { params: sheetParamsSchema, body: body(closeSheetSchema) },
  responses: {
    200: sheet("The sheet closed"),
    404: missing,
    409: problem(`The sheet is closed already (sheet_closed), has no point yet (sheet_not_ready), an action on it is under way (sheet_busy); with isSending, ${refused}`),
    422: problem("The message is over 20 000 characters (sheet_message_too_long)"),
    ...failed,
  },
});
registry.registerPath({
  method: "post",
  path: `${PATH}/reopen`,
  summary: "Reopen a closed sheet",
  request: { params: sheetParamsSchema },
  responses: { 200: sheet("The sheet open"), 404: missing, 409: problem("The sheet is not closed (sheet_not_closed), or an action on it is under way (sheet_busy)") },
});
registry.registerPath({
  method: "post",
  path: `${PATH}/discussions/messages`,
  summary: "Send a discussion the person's message: the first one starts its session, read-only; queued while it works, else a reply",
  request: { params: sheetParamsSchema, body: body(discussionMessageSchema) },
  responses: {
    202: sheet("The sheet, the message's points in that discussion"),
    400: problem("A blank text or one over 2000 characters, or no point for a discussion opened apart"),
    404: problem("No such sheet, point or discussion"),
    409: problem(`The sheet is closed (sheet_closed) or has no point yet (sheet_not_ready), an action on it is under way (sheet_busy), the discussion is closed (discussion_ended), a point is in another one opened apart (sheet_point_elsewhere), the quota is near its threshold (quota_near, the first message), the CLI mode is off (cli_launch_off), the queue refuses it (not_queueable, queue_full), ${refused}`),
    422: problem("No project holds the session's folder (session_outside_project)"),
    502: problem("Claude Code failed to start, stop or resume the discussion's session"),
    504: problem("Claude Code or the session's process timed out"),
  },
});
registry.registerPath({
  method: "post",
  path: `${PATH}/discussions/{discussionId}/close`,
  summary: "Close a discussion opened apart, its session stopped",
  request: { params: discussionParamsSchema },
  responses: { 200: sheet("The sheet"), 404: problem("No such sheet or discussion"), 409: problem("« Fiche » closes with the sheet (discussion_is_main), closed already (discussion_ended), sheet_closed or sheet_busy") },
});
registry.registerPath({
  method: "post",
  path: `${PATH}/discussions/{discussionId}/conclusions/{conclusionId}`,
  summary: "Settle a conclusion a discussion proposed: make it the point's answer, or drop it",
  request: { params: conclusionParamsSchema, body: body(settleConclusionSchema) },
  responses: {
    200: sheet("The sheet"),
    404: problem("No such sheet, discussion or conclusion"),
    409: problem("It no longer waits (conclusion_settled), the discussion is closed (discussion_ended), « accept » on a point with a text of the person's (sheet_text_present), sheet_closed or sheet_busy"),
  },
});
