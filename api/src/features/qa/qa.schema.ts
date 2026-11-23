import { z } from "zod";
import { problemDetailsSchema } from "../../shared/errors.js";
import { registry } from "../../shared/openapi.js";
import { launchedSessionSchema } from "../launches/launches.schema.js";
import { devLaunchSchema, handedWorkSchema } from "../sessions/sessions.schema.js";
import { launchModelSchema } from "../settings/settings.models.js";

// The person's text, bounded so that the recette's rules fit beside it in the first prompt (`session` BR-43's budget).
export const QA_REQUEST_MAX = 9_000;

export const qaParamsSchema = z.object({ id: z.string().min(1) });
// `runId`: a recette's `id` (`qa` BR-06).
export const qaRunParamsSchema = qaParamsSchema.extend({ runId: z.string().min(1).max(200) });
export const qaCheckParamsSchema = qaRunParamsSchema.extend({ index: z.coerce.number().int().min(0).max(999) });
// `workbench` FR-32, `dev-agent` BR-12: the launch choices of « Confier la correction »; no body hands it with the dev agent's own.
export const qaHandOffBodySchema = z.strictObject({ launch: devLaunchSchema.optional() }).optional();

// `qa` BR-01, BR-02: a « Ciblée » recette of the person's text, or a « Libre » one of the whole app.
// `qa` BR-07: `model`, named for this recette alone (null: « Selon Claude Code »); absent, « Modèle du qa-tester ».
export const launchQaBodySchema = z
  .discriminatedUnion("mode", [
    z.strictObject({ mode: z.literal("targeted"), request: z.string().trim().min(1).max(QA_REQUEST_MAX), model: launchModelSchema.optional() }),
    z.strictObject({ mode: z.literal("free"), model: launchModelSchema.optional() }),
  ])
  .meta({ id: "LaunchQa" });

export const QA_VERDICTS = ["passed", "failed", "blocked"] as const;
export const QA_SEVERITIES = ["blocker", "major", "minor"] as const;

// `qa` BR-04: one check of a report, as the recette wrote it; `severity` for a « KO » (`failed`) only.
export const qaCheckSchema = z
  .object({
    title: z.string(),
    verdict: z.enum(QA_VERDICTS),
    steps: z.array(z.string()),
    expected: z.string(),
    observed: z.string(),
    // Claude's Markdown: screenshots' paths, console errors, text read.
    evidence: z.string(),
    severity: z.enum(QA_SEVERITIES).nullable(),
  })
  .meta({ id: "QaCheck" });

// `qa` BR-05: « En cours », « Terminée », « Sans rapport ».
export const qaStateSchema = z.enum(["running", "reported", "no-report"]).meta({ id: "QaState" });

export const qaRunSchema = z
  .object({
    // The recette's own id; an old « {project}/qa » recette's is its session's.
    id: z.string(),
    // The session that ran it: the project's qa-tester (`qa` BR-06), or an old recette's own session.
    sessionId: z.string(),
    mode: z.enum(["targeted", "free"]),
    // The person's text of a targeted recette; null for a free one.
    request: z.string().nullable(),
    launchedAt: z.iso.datetime(),
    state: qaStateSchema,
    // The session's last message holds a `qa-report` block that is not a well-formed report.
    isMalformed: z.boolean(),
    // `workbench` FR-29: once reported.
    counts: z.object({ passed: z.number().int(), failed: z.number().int(), blocked: z.number().int() }).nullable(),
  })
  .meta({ id: "QaRun" });

export const qaRunsResponseSchema = z.object({ runs: z.array(qaRunSchema) }).meta({ id: "QaRuns" });

// `workbench` FR-31, FR-32: the report's checks in the order written (a check's index is its place), each with its hand-off.
export const qaRunDetailSchema = qaRunSchema
  .extend({
    report: z
      .object({
        summary: z.string(),
        checks: z.array(qaCheckSchema.extend({ handedAt: z.iso.datetime().nullable() })),
      })
      .nullable(),
  })
  .meta({ id: "QaRunDetail" });

export type LaunchQa = z.infer<typeof launchQaBodySchema>;
export type QaCheck = z.infer<typeof qaCheckSchema>;
export type QaRunView = z.infer<typeof qaRunSchema>;
export type QaRunDetail = z.infer<typeof qaRunDetailSchema>;

const problem = (description: string) => ({
  description,
  content: { "application/problem+json": { schema: problemDetailsSchema } },
});

registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/qa-runs",
  summary: "Send a recette of the project to its qa-tester, woken (started in auto mode when it has none): selo's browser test, read-only, on the worktree « qa »",
  request: { params: qaParamsSchema, body: { content: { "application/json": { schema: launchQaBodySchema } } } },
  responses: {
    201: { description: "The recette sent; `id` is the job id of a qa-tester just started, null when resumed", content: { "application/json": { schema: launchedSessionSchema } } },
    400: problem("An unknown mode, or a targeted recette with an empty or too long text"),
    404: problem("No such project"),
    409: problem("« Lancer les sessions en CLI » is off (cli_launch_off), a recette of the project is running (qa_running), or the qa-tester is at work (agent_busy)"),
    502: problem("Claude Code was not found, failed to start the session, or started it without naming its session or its job (agent_unnamed)"),
    504: problem("Claude Code did not return within 30 s"),
  },
});

registry.registerPath({
  method: "get",
  path: "/v1/projects/{id}/qa-runs",
  summary: "The project's recettes, newest first, each with its state and its verdicts' counts once reported",
  request: { params: qaParamsSchema },
  responses: {
    200: { description: "The recettes", content: { "application/json": { schema: qaRunsResponseSchema } } },
    404: problem("No such project"),
  },
});

registry.registerPath({
  method: "get",
  path: "/v1/projects/{id}/qa-runs/{runId}",
  summary: "One recette with its report (the qa-tester's reply to it, or an old recette's session's last message), each check with its hand-off",
  request: { params: qaRunParamsSchema },
  responses: {
    200: { description: "The recette", content: { "application/json": { schema: qaRunDetailSchema } } },
    404: problem("No such project, or no such recette of the project"),
  },
});

registry.registerPath({
  method: "post",
  path: "/v1/projects/{id}/qa-runs/{runId}/checks/{index}/hand-off",
  summary: "Hand a « KO » check of a recette to the project's dev agent, asked to reproduce it first, then fix it; once per check",
  request: { params: qaCheckParamsSchema, body: { content: { "application/json": { schema: qaHandOffBodySchema } } } },
  responses: {
    202: { description: "The fix handed to the dev agent", content: { "application/json": { schema: handedWorkSchema } } },
    404: problem("No such project, no such recette of the project, or no such check in its report"),
    409: problem("The check is no « KO » (qa_check_not_failed), it was handed already (already_handed), or the project has no dev agent (no_dev_agent)"),
  },
});
