import { Router } from "express";
import { inputOf, validate } from "../../shared/validate.js";
import { askQuestionSchema, bugReportParamsSchema, developResearchSchema, bugReportSchema, projectQuestionsParamsSchema, proposalParamsSchema, questionParamsSchema, questionsQuerySchema, researchSchema, settleProposalSchema } from "./questions.schema.js";
import type { QuestionService } from "./questions.service.js";

const listInput = { params: projectQuestionsParamsSchema, query: questionsQuerySchema };
const askInput = { params: projectQuestionsParamsSchema, body: askQuestionSchema };
const researchInput = { params: projectQuestionsParamsSchema, body: researchSchema };
const bugReportInput = { params: bugReportParamsSchema, body: bugReportSchema };
const developInput = { params: questionParamsSchema, body: developResearchSchema };
const removeInput = { params: questionParamsSchema };
const settleInput = { params: proposalParamsSchema, body: settleProposalSchema };

// Public, like the whole application (see app.ts).
export function questionsRoutes({ questions }: { questions: QuestionService }): Router {
  const router = Router();
  router.get("/v1/projects/:id/questions", validate(listInput), async (_req, res) => {
    const { params, query } = inputOf<typeof listInput>(res);
    const scope = query.path !== undefined ? { path: query.path } : { kind: query.kind ?? ("project" as const) };
    res.json({ questions: await questions.list(params.id, scope) });
  });
  router.post("/v1/projects/:id/questions", validate(askInput), async (_req, res) => {
    const { params, body } = inputOf<typeof askInput>(res);
    res.status(202).json(await questions.ask(params.id, body));
  });
  router.post("/v1/projects/:id/research", validate(researchInput), async (_req, res) => {
    const { params, body } = inputOf<typeof researchInput>(res);
    res.status(201).json(await questions.research(params.id, body));
  });
  router.post("/v1/sessions/:id/bug-report", validate(bugReportInput), async (_req, res) => {
    const { params, body } = inputOf<typeof bugReportInput>(res);
    res.status(201).json(await questions.reportBug(params.id, body.text));
  });
  router.post("/v1/questions/:id/proposals/:index", validate(settleInput), async (_req, res) => {
    const { params, body } = inputOf<typeof settleInput>(res);
    res.json(await questions.settleProposal(params.id, params.index, body.isAccepted, body.launch));
  });
  router.post("/v1/questions/:id/develop", validate(developInput), async (_req, res) => {
    const { params, body } = inputOf<typeof developInput>(res);
    res.json(await questions.develop(params.id, body.launch));
  });
  router.delete("/v1/questions/:id", validate(removeInput), async (_req, res) => {
    const { params } = inputOf<typeof removeInput>(res);
    await questions.remove(params.id);
    res.status(204).end();
  });
  return router;
}
