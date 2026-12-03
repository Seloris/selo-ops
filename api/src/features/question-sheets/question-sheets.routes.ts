import { Router } from "express";
import { inputOf, validate } from "../../shared/validate.js";
import { conversationQuerySchema } from "../sessions/sessions.schema.js";
import { answerPointSchema, askSheetSchema, closeSheetSchema, conclusionParamsSchema, discussionMessageSchema, discussionParamsSchema, sendSheetSchema, settleConclusionSchema, sheetParamsSchema, sheetPointParamsSchema } from "./question-sheets.schema.js";
import type { QuestionSheetService } from "./question-sheets.service.js";

const byId = { params: sheetParamsSchema };
const ask = { params: sheetParamsSchema, body: askSheetSchema };
const answer = { params: sheetPointParamsSchema, body: answerPointSchema };
const send = { params: sheetParamsSchema, body: sendSheetSchema };
const close = { params: sheetParamsSchema, body: closeSheetSchema };
const message = { params: sheetParamsSchema, body: discussionMessageSchema };
const discussion = { params: discussionParamsSchema };
const thread = { params: discussionParamsSchema, query: conversationQuerySchema };
const conclusion = { params: conclusionParamsSchema, body: settleConclusionSchema };
const PATH = "/v1/sessions/:id/question-sheet";

// Public, like the whole application (see app.ts).
export function questionSheetsRoutes({ questionSheets }: { questionSheets: QuestionSheetService }): Router {
  const router = Router();
  router.get(PATH, validate(byId), async (_req, res) => {
    res.json(await questionSheets.read(inputOf<typeof byId>(res).params.id));
  });
  router.get(`${PATH}/source`, validate(byId), async (_req, res) => {
    res.json(await questionSheets.source(inputOf<typeof byId>(res).params.id));
  });
  router.post(`${PATH}/ask`, validate(ask), async (_req, res) => {
    const { params, body } = inputOf<typeof ask>(res);
    res.status(202).json(await questionSheets.ask(params.id, body.isWithSubSessions));
  });
  router.put(`${PATH}/points/:number`, validate(answer), async (_req, res) => {
    const { params, body } = inputOf<typeof answer>(res);
    res.json(await questionSheets.answer(params.id, params.number, body));
  });
  router.post(`${PATH}/preview`, validate(send), async (_req, res) => {
    const { params, body } = inputOf<typeof send>(res);
    res.json(await questionSheets.preview(params.id, body.numbers));
  });
  router.post(`${PATH}/send`, validate(send), async (_req, res) => {
    const { params, body } = inputOf<typeof send>(res);
    res.json(await questionSheets.send(params.id, body.numbers));
  });
  router.post(`${PATH}/close`, validate(close), async (_req, res) => {
    const { params, body } = inputOf<typeof close>(res);
    res.json(await questionSheets.close(params.id, body.isSending));
  });
  router.post(`${PATH}/reopen`, validate(byId), async (_req, res) => {
    res.json(await questionSheets.reopen(inputOf<typeof byId>(res).params.id));
  });
  router.post(`${PATH}/discussions/messages`, validate(message), async (_req, res) => {
    const { params, body } = inputOf<typeof message>(res);
    res.status(202).json(await questionSheets.message(params.id, body));
  });
  router.post(`${PATH}/discussions/:discussionId/close`, validate(discussion), async (_req, res) => {
    const { params } = inputOf<typeof discussion>(res);
    res.json(await questionSheets.closeDiscussion(params.id, params.discussionId));
  });
  router.get(`${PATH}/discussions/:discussionId/conversation`, validate(thread), async (_req, res) => {
    const { params, query } = inputOf<typeof thread>(res);
    res.json(await questionSheets.conversation(params.id, params.discussionId, query));
  });
  router.post(`${PATH}/discussions/:discussionId/conclusions/:conclusionId`, validate(conclusion), async (_req, res) => {
    const { params, body } = inputOf<typeof conclusion>(res);
    res.json(await questionSheets.settleConclusion(params.id, params.discussionId, params.conclusionId, body));
  });
  return router;
}
