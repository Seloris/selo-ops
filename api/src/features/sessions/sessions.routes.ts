import { Router } from "express";
import { requireOrigin } from "../../shared/hosts.js";
import { inputOf, validate } from "../../shared/validate.js";
import type { Agents } from "./sessions.agents.js";
import type { DevAgents } from "./sessions.devagents.js";
import type { QuestionSheetService } from "../question-sheets/question-sheets.service.js";
import type { GuidedReviewService } from "./sessions.guided.js";
import type { LaunchedReviewService } from "./sessions.launched.js";
import type { InstanceTurns } from "./sessions.instance.js";
import type { InstanceLoans } from "./sessions.loan.js";
import type { ProjectLogoService } from "./sessions.logos.js";
import type { OrchestratorEvents } from "./sessions.orchestrators.js";
import type { ReplyQueue } from "./sessions.queue.js";
import type { ReviewService } from "./sessions.review.js";
import { agentParamsSchema, agentSwitchBodySchema, attentionReadBodySchema, chainedWorkBodySchema, consultBodySchema, devAgentWorkBodySchema, conversationQuerySchema, fileDiffQuerySchema, fileSummaryQuerySchema, instanceHandOverSchema, instanceQueueQuerySchema, guidedCommentBodySchema, guidedFileQuerySchema, guidedReplyBodySchema, guidedValidateBodySchema, nameBodySchema, noteBodySchema, projectLogoChangeSchema, queuedReplyBodySchema, queuedReplyParamsSchema, replyBodySchema, reviewCommentBodySchema, reviewCommentParamsSchema, reviewCommentPatchSchema, reviewCorrectionsBodySchema, reviewValidateBodySchema, runIdSchema, sessionParamsSchema, testChoiceBodySchema, waitAnswerBodySchema, waitParamsSchema } from "./sessions.schema.js";
import type { TestQueueService } from "../projects/projects.testqueue.js";
import type { SessionService } from "./sessions.service.js";

const byId = { params: sessionParamsSchema };
const agent = { params: agentParamsSchema };
const work = { params: sessionParamsSchema, body: devAgentWorkBodySchema };
const agentSwitch = { params: agentParamsSchema, body: agentSwitchBodySchema };
const note = { params: sessionParamsSchema, body: noteBodySchema };
const name = { params: sessionParamsSchema, body: nameBodySchema };
const consult = { params: sessionParamsSchema, body: consultBodySchema };
const attentionRead = { params: sessionParamsSchema, body: attentionReadBodySchema };
const reply = { params: sessionParamsSchema, body: replyBodySchema };
const queued = { params: sessionParamsSchema, body: queuedReplyBodySchema };
const sendNow = { params: sessionParamsSchema, body: queuedReplyBodySchema.optional() };
const queuedItem = { params: queuedReplyParamsSchema };
const chained = { params: sessionParamsSchema, body: chainedWorkBodySchema };
const diff = { params: sessionParamsSchema, query: fileDiffQuerySchema };
const files = { params: sessionParamsSchema, query: fileSummaryQuerySchema };
const answer = { params: waitParamsSchema, body: waitAnswerBodySchema };
const conversation = { params: sessionParamsSchema, query: conversationQuerySchema };
const testChoice = { params: sessionParamsSchema, body: testChoiceBodySchema };
const instanceQueue = { query: instanceQueueQuerySchema };
const instanceHandOver = { params: sessionParamsSchema, body: instanceHandOverSchema.optional() };
const logo = { body: projectLogoChangeSchema };
const reviewValidate = { params: sessionParamsSchema, body: reviewValidateBodySchema };
const reviewCorrections = { params: sessionParamsSchema, body: reviewCorrectionsBodySchema };
const reviewComment = { params: sessionParamsSchema, body: reviewCommentBodySchema };
const reviewCommentPatch = { params: reviewCommentParamsSchema, body: reviewCommentPatchSchema };
const reviewCommentItem = { params: reviewCommentParamsSchema };
const guidedFile = { params: sessionParamsSchema, query: guidedFileQuerySchema };
const guidedValidate = { params: sessionParamsSchema, body: guidedValidateBodySchema };
const guidedComment = { params: sessionParamsSchema, body: guidedCommentBodySchema };
const launchedReview = { params: sessionParamsSchema, body: runIdSchema };
const guidedReply = { params: sessionParamsSchema, body: guidedReplyBodySchema };

// Public, like the whole application (see app.ts).
export function sessionsRoutes({
  sessions,
  devAgents,
  agents,
  replyQueue,
  orchestratorEvents,
  questionSheets,
  logos,
  reviews,
  guidedReviews,
  testQueue,
  launchedReviews,
  instanceTurns,
  instanceLoans,
}: {
  sessions: SessionService;
  devAgents: Pick<DevAgents, "open" | "handOff">;
  agents: Pick<Agents, "listFor" | "setEnabled" | "setModel" | "reset" | "openBugMonitor">;
  replyQueue: ReplyQueue;
  orchestratorEvents: Pick<OrchestratorEvents, "chain">;
  questionSheets: Pick<QuestionSheetService, "summaries">;
  logos: ProjectLogoService;
  reviews: ReviewService;
  guidedReviews: GuidedReviewService;
  testQueue: Pick<TestQueueService, "choicesOf" | "setForSession">;
  launchedReviews: Pick<LaunchedReviewService, "launch" | "cancel">;
  instanceTurns: Pick<InstanceTurns, "canResume">;
  instanceLoans: Pick<InstanceLoans, "handOver">;
}): Router {
  const router = Router();
  router.get("/v1/instance-queue", validate(instanceQueue), async (_req, res) => {
    res.json({ canResume: await instanceTurns.canResume(inputOf<typeof instanceQueue>(res).query.session) });
  });
  // `server` BR-14: the person's click alone, no agent's request.
  // shortcut: a session with a shell runs as the person and could forge the Origin, as `project` BR-66's.
  router.post("/v1/sessions/:id/instance", requireOrigin, validate(instanceHandOver), async (_req, res) => {
    const { params, body } = inputOf<typeof instanceHandOver>(res);
    res.json(await instanceLoans.handOver(params.id, body?.programs));
  });
  router.get("/v1/project-logos", async (_req, res) => {
    res.json({ logos: await logos.list() });
  });
  router.put("/v1/project-logos", validate(logo), async (_req, res) => {
    const { body } = inputOf<typeof logo>(res);
    res.json({ logos: await logos.save(body.projectId, body.logo) });
  });
  router.post("/v1/projects/:id/dev-agent", validate(byId), async (_req, res) => {
    res.json(await devAgents.open(inputOf<typeof byId>(res).params.id));
  });
  router.post("/v1/projects/:id/bug-monitor", validate(byId), async (_req, res) => {
    res.json(await agents.openBugMonitor(inputOf<typeof byId>(res).params.id));
  });
  router.post("/v1/projects/:id/dev-agent/work", validate(work), async (_req, res) => {
    const { params, body } = inputOf<typeof work>(res);
    res.status(202).json(await devAgents.handOff(params.id, body));
  });
  router.put("/v1/projects/:id/agents/:kind", validate(agentSwitch), async (_req, res) => {
    const { params, body } = inputOf<typeof agentSwitch>(res);
    if (body.model !== undefined) await agents.setModel(params.id, params.kind, body.model);
    if (body.isEnabled !== undefined) await agents.setEnabled(params.id, params.kind, body.isEnabled);
    res.status(204).end();
  });
  router.post("/v1/projects/:id/agents/:kind/reset", validate(agent), async (_req, res) => {
    const { params } = inputOf<typeof agent>(res);
    await agents.reset(params.id, params.kind);
    res.status(204).end();
  });
  router.get("/v1/sessions", async (_req, res) => {
    // `session` BR-64: the agents read from the whole list, the response cut to what the list shows.
    const { list, all } = await sessions.both();
    res.json({ ...(await sessions.shown(list)), agents: await agents.listFor(list), questionSheets: await questionSheets.summaries(all.sessions), testChoices: await testQueue.choicesOf(list) });
  });
  // Before `/v1/sessions/:id`, which would take « archived » as an id.
  router.get("/v1/sessions/archived", async (_req, res) => {
    res.json({ sessions: await sessions.olderArchived() });
  });
  router.get("/v1/sessions/:id", validate(byId), async (_req, res) => {
    res.json(await sessions.one(inputOf<typeof byId>(res).params.id));
  });
  router.put("/v1/sessions/:id/test-choice", validate(testChoice), async (_req, res) => {
    const { params, body } = inputOf<typeof testChoice>(res);
    res.json(await testQueue.setForSession(params.id, body.isTested));
  });
  router.put("/v1/sessions/:id/archive", validate(byId), async (_req, res) => {
    await sessions.archive(inputOf<typeof byId>(res).params.id);
    res.status(204).end();
  });
  router.put("/v1/sessions/:id/consulted", validate(consult), async (_req, res) => {
    const { params, body } = inputOf<typeof consult>(res);
    await sessions.consult(params.id, body.runId);
    res.status(204).end();
  });
  router.post("/v1/sessions/:id/stop", validate(byId), async (_req, res) => {
    await sessions.stop(inputOf<typeof byId>(res).params.id);
    res.status(204).end();
  });
  router.post("/v1/sessions/:id/turn/stop", validate(byId), async (_req, res) => {
    await sessions.stopTurn(inputOf<typeof byId>(res).params.id);
    res.status(204).end();
  });
  router.post("/v1/sessions/:id/reply", validate(reply), async (_req, res) => {
    const { params, body } = inputOf<typeof reply>(res);
    await replyQueue.reply(params.id, body);
    res.status(204).end();
  });
  router.get("/v1/sessions/:id/queue", validate(byId), async (_req, res) => {
    res.json({ items: await replyQueue.list(inputOf<typeof byId>(res).params.id) });
  });
  router.post("/v1/sessions/:id/queue", validate(queued), async (_req, res) => {
    const { params, body } = inputOf<typeof queued>(res);
    res.status(201).json(await replyQueue.queue(params.id, body));
  });
  // `session` BR-71: a work the orchestrator chains after one of its children.
  router.post("/v1/sessions/:id/chained", validate(chained), async (_req, res) => {
    const { params, body } = inputOf<typeof chained>(res);
    await orchestratorEvents.chain(params.id, body.afterSessionId, body.work);
    res.status(202).end();
  });
  router.post("/v1/sessions/:id/queue/send", validate(sendNow), async (_req, res) => {
    const { params, body } = inputOf<typeof sendNow>(res);
    await replyQueue.sendNow(params.id, body);
    res.status(204).end();
  });
  router.delete("/v1/sessions/:id/queue/:itemId", validate(queuedItem), async (_req, res) => {
    const { params } = inputOf<typeof queuedItem>(res);
    await replyQueue.cancel(params.id, params.itemId);
    res.status(204).end();
  });
  // sessions-live FR-254.
  router.delete("/v1/sessions/:id/quota-wait", validate(byId), async (_req, res) => {
    await replyQueue.cancelQuotaResume(inputOf<typeof byId>(res).params.id);
    res.status(204).end();
  });
  router.post("/v1/sessions/:id/waits/:stamp/answer", validate(answer), (_req, res) => {
    const { params, body } = inputOf<typeof answer>(res);
    sessions.answerWait(params.id, params.stamp, body);
    res.status(204).end();
  });
  router.post("/v1/sessions/:id/attention/read", validate(attentionRead), async (_req, res) => {
    const { params, body } = inputOf<typeof attentionRead>(res);
    await sessions.readAttention(params.id, body.runId, body.stamps);
    res.status(204).end();
  });
  router.delete("/v1/sessions/:id/archive", validate(byId), async (_req, res) => {
    await sessions.unarchive(inputOf<typeof byId>(res).params.id);
    res.status(204).end();
  });
  router.put("/v1/sessions/:id/note", validate(note), async (_req, res) => {
    const { params, body } = inputOf<typeof note>(res);
    await sessions.saveNote(params.id, body.text);
    res.status(204).end();
  });
  router.put("/v1/sessions/:id/name", validate(name), async (_req, res) => {
    const { params, body } = inputOf<typeof name>(res);
    await sessions.saveName(params.id, body.text);
    res.status(204).end();
  });
  router.get("/v1/sessions/:id/trails", validate(byId), async (_req, res) => {
    res.json(await sessions.trails(inputOf<typeof byId>(res).params.id));
  });
  router.get("/v1/sessions/:id/files", validate(files), async (_req, res) => {
    const { params, query } = inputOf<typeof files>(res);
    res.json(await sessions.fileSummary(params.id, query.since));
  });
  router.get("/v1/sessions/:id/diff", validate(diff), async (_req, res) => {
    const { params, query } = inputOf<typeof diff>(res);
    res.json(await sessions.fileDiff(params.id, query.file));
  });
  router.get("/v1/sessions/:id/conversation", validate(conversation), async (_req, res) => {
    const { params, query } = inputOf<typeof conversation>(res);
    res.json(await sessions.conversation(params.id, query));
  });
  // `session` BR-94, sessions-live FR-216, FR-217.
  router.post("/v1/sessions/:id/review/validate", validate(reviewValidate), async (_req, res) => {
    const { params, body } = inputOf<typeof reviewValidate>(res);
    res.json(await reviews.validate(params.id, body.runId, body.sha));
  });
  router.post("/v1/sessions/:id/review/corrections", validate(reviewCorrections), async (_req, res) => {
    const { params, body } = inputOf<typeof reviewCorrections>(res);
    await reviews.corrections(params.id, body);
    res.status(204).end();
  });
  // `session` BR-97 to BR-100, sessions-live FR-224 to FR-228.
  router.get("/v1/sessions/:id/guided-review/file", validate(guidedFile), async (_req, res) => {
    const { params, query } = inputOf<typeof guidedFile>(res);
    res.json(await guidedReviews.file(params.id, query.path));
  });
  router.post("/v1/sessions/:id/guided-review/validate", validate(guidedValidate), async (_req, res) => {
    const { params, body } = inputOf<typeof guidedValidate>(res);
    await guidedReviews.validate(params.id, body);
    res.status(204).end();
  });
  router.put("/v1/sessions/:id/guided-review/comment", validate(guidedComment), async (_req, res) => {
    const { params, body } = inputOf<typeof guidedComment>(res);
    await guidedReviews.keepComment(params.id, body);
    res.status(204).end();
  });
  router.delete("/v1/sessions/:id/guided-review/comment", validate(guidedFile), async (_req, res) => {
    const { params, query } = inputOf<typeof guidedFile>(res);
    await guidedReviews.dropComment(params.id, query.path);
    res.status(204).end();
  });
  router.post("/v1/sessions/:id/guided-review/comments/send", validate(guidedReply), async (_req, res) => {
    const { params, body } = inputOf<typeof guidedReply>(res);
    await guidedReviews.sendComments(params.id, body.runId);
    res.status(204).end();
  });
  router.post("/v1/sessions/:id/guided-review/finish", validate(guidedReply), async (_req, res) => {
    const { params, body } = inputOf<typeof guidedReply>(res);
    await guidedReviews.finish(params.id, body.runId);
    res.status(204).end();
  });
  router.post("/v1/sessions/:id/guided-review/finish-alone", validate(guidedReply), async (_req, res) => {
    const { params, body } = inputOf<typeof guidedReply>(res);
    await guidedReviews.finishAlone(params.id, body.runId);
    res.status(204).end();
  });
  // `session` BR-109, BR-110, sessions-live FR-245, FR-246.
  router.put("/v1/sessions/:id/launched-review", validate(launchedReview), async (_req, res) => {
    const { params, body } = inputOf<typeof launchedReview>(res);
    await launchedReviews.launch(params.id, body.runId);
    res.status(202).end();
  });
  router.delete("/v1/sessions/:id/launched-review", validate(byId), async (_req, res) => {
    await launchedReviews.cancel(inputOf<typeof byId>(res).params.id);
    res.status(204).end();
  });
  router.get("/v1/sessions/:id/review/comments", validate(byId), async (_req, res) => {
    res.json({ comments: await reviews.comments(inputOf<typeof byId>(res).params.id) });
  });
  router.post("/v1/sessions/:id/review/comments", validate(reviewComment), async (_req, res) => {
    const { params, body } = inputOf<typeof reviewComment>(res);
    res.status(201).json(await reviews.addComment(params.id, body));
  });
  router.patch("/v1/sessions/:id/review/comments/:commentId", validate(reviewCommentPatch), async (_req, res) => {
    const { params, body } = inputOf<typeof reviewCommentPatch>(res);
    res.json(await reviews.editComment(params.id, params.commentId, body.text));
  });
  router.delete("/v1/sessions/:id/review/comments/:commentId", validate(reviewCommentItem), async (_req, res) => {
    const { params } = inputOf<typeof reviewCommentItem>(res);
    await reviews.removeComment(params.id, params.commentId);
    res.status(204).end();
  });
  return router;
}
