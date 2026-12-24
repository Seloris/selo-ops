import { z } from "zod";
import { problemDetailsSchema } from "../../shared/errors.js";
import { registry } from "../../shared/openapi.js";
import { devLaunchSchema, tokensSchema } from "../sessions/sessions.schema.js";
import { PRESETS, TARGET_KINDS } from "./questions.prompt.js";

export const QUESTION_TEXT_MAX = 2000;

// `question` BR-04: « En file » (`queued`), « En cours », « Répondu », « Échec ».
export const questionStateSchema = z.enum(["queued", "running", "answered", "failed"]).meta({ id: "QuestionState" });
// `interrupted`, `missing-binary` and `run-failed`: an old headless run's; `timeout`: unanswered 15 minutes into its turn;
// `agent-stopped`: the researcher stopped in error; `agent-failed`: it could not be woken; `malformed`: a reply without
// the fixed shape (`researcher` BR-03).
export const questionErrorSchema = z
  .enum(["interrupted", "timeout", "missing-binary", "run-failed", "agent-stopped", "agent-failed", "folder-not-trusted", "malformed"])
  .meta({ id: "QuestionError" });
export const questionPresetSchema = z.enum(PRESETS).meta({ id: "QuestionPreset" });

// `researcher` BR-03, BR-04: one proposal of an answer, « Développement », « Idée » or « Bug », and the person's « Oui »
// (`accepted`) or « Non » (`refused`); `bugId`: the entry a « Bug »'s « Oui » added.
export const proposalKindSchema = z.enum(["development", "idea", "bug"]).meta({ id: "ProposalKind" });
export const proposalSchema = z
  .object({
    kind: proposalKindSchema,
    title: z.string(),
    text: z.string(),
    status: z.enum(["waiting", "accepted", "refused"]),
    settledAt: z.iso.datetime().nullable(),
    bugId: z.string().nullable(),
  })
  .meta({ id: "Proposal" });
export type Proposal = z.infer<typeof proposalSchema>;

export const questionSchema = z
  .object({
    id: z.string(),
    projectId: z.string(),
    targetKind: z.enum(TARGET_KINDS),
    // The file asked about, relative to the project's root; null for all the specs or the whole project.
    path: z.string().nullable(),
    preset: questionPresetSchema.nullable(),
    text: z.string().nullable(),
    state: questionStateSchema,
    // Markdown, in French.
    answer: z.string().nullable(),
    error: questionErrorSchema.nullable(),
    // Claude Code's own words on a failed run.
    errorDetail: z.string().nullable(),
    model: z.string().nullable(),
    durationMs: z.number().int().nullable(),
    // `question` BR-04: all the run's models together; null while running, on a failure, or for an answer kept without them.
    // Its shape inline: a nullable reference to a component also used non-null types as `Tokens & Record<string, never>` in the web.
    tokens: z.object(tokensSchema.shape).nullable(),
    // `researcher` BR-04: empty until « Répondu », and for an answer that suffices.
    proposals: z.array(proposalSchema),
    askedAt: z.string(),
    // When the researcher was sent it (« En cours »); null while « En file ».
    startedAt: z.string().nullable(),
    answeredAt: z.string().nullable(),
    // `researcher` BR-11: when « Lancer un dev » handed the whole research to the dev agent; null until then.
    developedAt: z.string().nullable(),
    // `researcher` BR-06: its research session, once started (`ticket` BR-10 records it).
    agentSessionId: z.string().nullable(),
  })
  .meta({ id: "Question" });

export const questionsResponseSchema = z.object({ questions: z.array(questionSchema) }).meta({ id: "QuestionsResponse" });

export const projectQuestionsParamsSchema = z.object({ id: z.string().min(1) });
// No path: the questions on the whole project, or on all the specs with `kind=specs`, or every question of the project
// with `kind=all` (sessions-live FR-130).
export const questionsQuerySchema = z
  .object({ path: z.string().min(1).optional(), kind: z.enum(["specs", "all"]).optional() })
  .refine((query) => query.path === undefined || query.kind === undefined, { message: "Give a path or kind=specs, not both" });

// `question` BR-03: a preset on a file, or a free text.
export const askQuestionSchema = z
  .object({
    path: z.string().min(1).nullable().optional(),
    // All the specs of the project, with no path.
    kind: z.literal("specs").optional(),
    preset: questionPresetSchema.optional(),
    text: z.string().trim().min(1).max(QUESTION_TEXT_MAX).optional(),
  })
  .superRefine((body, ctx) => {
    if ((body.preset === undefined) === (body.text === undefined)) ctx.addIssue({ code: "custom", path: ["text"], message: "Give a preset or a text, not both" });
    if (body.preset !== undefined && (body.path ?? null) === null) ctx.addIssue({ code: "custom", path: ["preset"], message: "A preset needs a file" });
    if (body.kind !== undefined && (body.path ?? null) !== null) ctx.addIssue({ code: "custom", path: ["kind"], message: "All the specs take no file" });
  })
  .meta({ id: "AskQuestion" });

export const questionParamsSchema = z.object({ id: z.string().min(1) });
export const proposalParamsSchema = questionParamsSchema.extend({ index: z.coerce.number().int().min(0).max(99) });
// `researcher` BR-04: « Oui » or « Non »; the launch choices taken by a « Oui » on a « Développement » alone (`dev-agent` BR-12).
// `researcher` BR-11: « Lancer un dev » on a whole research, with the person's launch choices (`dev-agent` BR-12).
export const developResearchSchema = z.strictObject({ launch: devLaunchSchema.optional() }).meta({ id: "DevelopResearch" });
export const settleProposalSchema = z.strictObject({ isAccepted: z.boolean(), launch: devLaunchSchema.optional() }).meta({ id: "SettleProposal" });

// `researcher` BR-06, `sessions-live` FR-135: a research's question on the whole project.
export const researchSchema = z.strictObject({ text: z.string().trim().min(1).max(QUESTION_TEXT_MAX) }).meta({ id: "Research" });

// `researcher` BR-07, `sessions-live` FR-99: the person's report of a bug seen in a session.
export const bugReportParamsSchema = z.object({ id: z.string().min(1) });
export const bugReportSchema = z.strictObject({ text: z.string().trim().min(1).max(QUESTION_TEXT_MAX) }).meta({ id: "BugReport" });

export type QuestionDto = z.infer<typeof questionSchema>;
export type AskQuestion = z.infer<typeof askQuestionSchema>;
export type Research = z.infer<typeof researchSchema>;

const problem = (description: string) => ({
  description,
  content: { "application/problem+json": { schema: problemDetailsSchema } },
});

registry.registerPath({
  method: "get",
  path: "/v1/projects/{id}/questions",
  summary: "The questions asked on one file of the project, or on the whole project, newest first",
  request: { params: projectQuestionsParamsSchema, query: questionsQuerySchema },
  responses: {
    200: { description: "The questions", content: { "application/json": { schema: questionsResponseSchema } } },
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/questions",
  summary: "Ask the project's researcher a question on a blueprint, a sheet, all the specs or the whole project, waking it",
  request: { params: projectQuestionsParamsSchema, body: { content: { "application/json": { schema: askQuestionSchema } } } },
  responses: {
    202: { description: "The question, queued or sent to the researcher (failed when it could not be woken)", content: { "application/json": { schema: questionSchema } } },
    400: problem("No preset nor text, both, an empty or too long text, a preset on all the specs or the whole project, or all the specs with a file"),
    404: problem("No such project, or a file that is no blueprint nor sheet of it"),
    409: problem("« Lancer les sessions en CLI » is off (cli_launch_off)"),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/research",
  summary: "Start a research: a question on the whole project answered by its own read-only sub-session of the researcher, the researcher started first when none is recorded",
  request: { params: projectQuestionsParamsSchema, body: { content: { "application/json": { schema: researchSchema } } } },
  responses: {
    201: { description: "The question, its sub-session started", content: { "application/json": { schema: questionSchema } } },
    400: problem("An empty or too long text"),
    404: problem("No such project"),
    409: problem("« Lancer les sessions en CLI » is off (cli_launch_off)"),
    502: problem("Claude Code was not found (claude_not_found), failed to start the session (launch_failed), or named no session (agent_unnamed)"),
    504: problem("Claude Code did not start the session within 30 s (launch_timeout)"),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/sessions/{id}/bug-report",
  summary: "Report a bug seen in a session: starts a bug research in the checkout of the project holding its folder, which creates a « Bug · Accepté » ticket once it ends",
  request: { params: bugReportParamsSchema, body: { content: { "application/json": { schema: bugReportSchema } } } },
  responses: {
    201: { description: "The bug research, its session started", content: { "application/json": { schema: questionSchema } } },
    400: problem("An empty or too long text"),
    404: problem("No such session of the export, a session outside selo, or a launch not seen yet"),
    409: problem("« Lancer les sessions en CLI » is off (cli_launch_off)"),
    422: problem("A session of the bug monitor (is_bug_monitor), or one no project holds (session_outside_project)"),
    502: problem("Claude Code was not found (claude_not_found), failed to start the session (launch_failed), or named no session (agent_unnamed)"),
    504: problem("Claude Code did not start the session within 30 s (launch_timeout)"),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/questions/{id}/proposals/{index}",
  summary: "Settle a proposal of the researcher's answer: « Oui » hands a development to the dev agent, notes an idea or a bug; « Non » refuses it",
  request: { params: proposalParamsSchema, body: { content: { "application/json": { schema: settleProposalSchema } } } },
  responses: {
    200: { description: "The question, its proposal settled", content: { "application/json": { schema: questionSchema } } },
    404: problem("No such question, or no such proposal"),
    409: problem("The proposal is settled already or being settled (proposal_settled), or the project has no dev agent (no_dev_agent)"),
    422: problem("A « Bug » outside Selo Ops' own project (bug_elsewhere)"),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/questions/{id}/develop",
  summary: "Hand a whole answered research to the project's dev agent, its question and answer as the work's context, then archive its session",
  request: { params: questionParamsSchema, body: { content: { "application/json": { schema: developResearchSchema } } } },
  responses: {
    200: { description: "The question, sent to the dev agent, its « Développement » proposals waiting accepted", content: { "application/json": { schema: questionSchema } } },
    404: problem("No such question"),
    409: problem("The question is not answered (question_not_answered), was sent already (research_developed), or the project has no dev agent (no_dev_agent)"),
  },
});

registry.registerPath({
  method: "delete",
  path: "/v1/questions/{id}",
  summary: "Delete a question, taking it out of the researcher's queue, its answer left unread",
  request: { params: questionParamsSchema },
  responses: {
    204: { description: "Deleted" },
    404: problem("No such question"),
  },
});
