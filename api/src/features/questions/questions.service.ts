import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Clock } from "../../shared/clock.js";
import { AppError, BusinessRuleError, ConflictError, NotFoundError } from "../../shared/errors.js";
import { RESEARCH_ANSWER_FENCE, researcherInstructionsOf } from "../launches/launches.prompt.js";
import type { LaunchService } from "../launches/launches.service.js";
import type { QuestionTarget } from "../projects/projects.service.js";
import { lastFencedBlockOf } from "../qa/qa.service.js";
import { messageOf } from "../sessions/sessions.orchestrators.js";
import type { Session, SessionsResponse } from "../sessions/sessions.schema.js";
import type { SessionService } from "../sessions/sessions.service.js";
import { quietly, READ_ONLY, type Sleepers } from "../sessions/sessions.sleepers.js";
import { promptOf, type TargetKind } from "./questions.prompt.js";
import type { QuestionOutcome, QuestionRepository, QuestionScope } from "./questions.repository.js";
import { proposalKindSchema, type AskQuestion, type Proposal, type QuestionDto, type Research } from "./questions.schema.js";
import type { Question } from "./questions.table.js";

// `question` BR-04: unanswered this long into its turn, a question fails and the researcher is stopped.
export const TURN_TIMEOUT_MS = 15 * 60_000;

// `researcher` BR-03: its reply's fixed shape; a « Bug » outside Selo Ops reads as the « Développement » it is there.
const answerSchema = z.object({
  questionId: z.string(),
  answer: z.string(),
  proposals: z.array(z.object({ kind: proposalKindSchema, title: z.string().trim().min(1), text: z.string().trim().min(1) })),
});

// A turn that ended: its reply is there to read.
const ENDED = new Set<Session["state"]>(["turn-ended", "job-done", "awaiting-commit", "stopped"]);

const toDto = (q: Question): QuestionDto => ({
  id: q.id,
  projectId: q.projectId,
  targetKind: q.targetKind as QuestionDto["targetKind"],
  path: q.path,
  preset: q.preset as QuestionDto["preset"],
  text: q.text,
  state: q.state as QuestionDto["state"],
  answer: q.answer,
  error: q.error as QuestionDto["error"],
  errorDetail: q.errorDetail,
  model: q.model,
  durationMs: q.durationMs,
  tokens:
    q.inputTokens === null || q.cacheReadTokens === null || q.cacheWriteTokens === null || q.outputTokens === null
      ? null
      : { input: q.inputTokens, cacheRead: q.cacheReadTokens, cacheWrite: q.cacheWriteTokens, output: q.outputTokens },
  proposals: q.proposals,
  askedAt: q.askedAt.toISOString(),
  startedAt: q.startedAt?.toISOString() ?? null,
  answeredAt: q.answeredAt?.toISOString() ?? null,
});

const failure = (error: string, errorDetail: string | null, at: Date): QuestionOutcome => ({
  state: "failed",
  answer: null,
  error,
  errorDetail,
  model: null,
  durationMs: null,
  inputTokens: null,
  cacheReadTokens: null,
  cacheWriteTokens: null,
  outputTokens: null,
  proposals: [],
  answeredAt: at,
});

export function createQuestionService({
  questions,
  projects,
  sleepers,
  launches,
  sessions,
  appSettings,
  devAgents,
  ideas,
  bugs,
  seloOps,
  clock,
}: {
  questions: QuestionRepository;
  projects: { questionTarget(id: string, path: string | null, isSpecs: boolean): QuestionTarget };
  sleepers: Pick<Sleepers, "wake" | "sleep" | "recordedOf" | "replace">;
  launches: Pick<LaunchService, "launch">;
  sessions: Pick<SessionService, "lastExchange" | "stop">;
  appSettings: { isCliLaunch(): Promise<boolean> };
  devAgents: { handOff(projectId: string, input: { title: string; request: string }): Promise<unknown> };
  ideas: { appendIdea(projectId: string, input: { text: string }): unknown };
  bugs: { add(input: { sessionId: string; project: { name: string; folder: string } | null; title: string; text: string }): { id: string } };
  // Selo Ops' own project, the only one whose « Bug » goes to the bug list (`bug-monitor` BR-06).
  seloOps: () => { id: string; name: string; folder: string } | null;
  clock: Clock;
}) {
  // One drive at a time per project: an ask and the watch's tick never send two questions.
  const drives = new Map<string, Promise<void>>();
  // One settling at a time per question: its proposals are written back whole, and a double « Oui » hands its work once.
  const settlings = new Map<string, Promise<unknown>>();

  // `researcher` BR-02: the oldest question « En file » sent to the researcher, woken, while none is « En cours » and it is
  // not at work; one that cannot be sent fails, and the next one is tried.
  const driveNow = async (projectId: string): Promise<void> => {
    for (;;) {
      // A running research holds it too: the researcher reads « En cours » meanwhile (`researcher` BR-06).
      if ((await questions.listRunning()).some((q) => q.projectId === projectId)) return;
      const next = await questions.oldestQueued(projectId);
      if (next === undefined) return;
      try {
        const target = projects.questionTarget(projectId, next.path, next.targetKind === "specs");
        const prompt = promptOf({ id: next.id, kind: next.targetKind as TargetKind, folder: target.root, path: next.path, preset: next.preset as "explain" | null, text: next.text });
        const { sessionId, fromRunId } = await sleepers.wake(projectId, "researcher", prompt);
        await questions.start(next.id, { agentSessionId: sessionId, sentFromRunId: fromRunId, startedAt: clock.now() });
        return;
      } catch (error) {
        // Still answering a question deleted meanwhile, or a reply on its way: tried again on the next tick.
        if (error instanceof ConflictError && (error.code === "agent_busy" || error.code === "reply_in_progress")) return;
        await questions.finish(next.id, failure("agent-failed", messageOf(error), clock.now()));
      }
    }
  };
  const drive = (projectId: string): Promise<void> => {
    const next = (drives.get(projectId) ?? Promise.resolve()).then(() => driveNow(projectId));
    const kept = next.catch((error: unknown) => console.error("question not sent:", messageOf(error)));
    drives.set(projectId, kept);
    return kept;
  };

  // `question` BR-04, `researcher` BR-03: the researcher's reply read once its turn ended, else a failure 15 minutes in.
  const settle = async (q: Question, session: Session | undefined): Promise<boolean> => {
    const now = clock.now();
    const startedAt = q.startedAt ?? q.askedAt;
    const hasReplied = session !== undefined && session.runId !== q.sentFromRunId && ENDED.has(session.state);
    if (!hasReplied) {
      if (now.getTime() - startedAt.getTime() < TURN_TIMEOUT_MS) return false;
      if (q.agentSessionId !== null) await quietly(sessions.stop(q.agentSessionId)).catch((error: unknown) => console.error("researcher not stopped:", messageOf(error)));
      await questions.finish(q.id, failure("timeout", null, now));
      return true;
    }
    let body: string | undefined;
    try {
      const { page } = await sessions.lastExchange(session.id);
      body = page === null ? undefined : lastFencedBlockOf(page.messages, RESEARCH_ANSWER_FENCE);
    } catch (error) {
      if (!(error instanceof NotFoundError)) throw error;
    }
    let json: unknown;
    try {
      json = body === undefined ? null : JSON.parse(body);
    } catch {
      json = null;
    }
    const parsed = answerSchema.safeParse(json);
    if (!parsed.success || parsed.data.questionId !== q.id) {
      await questions.finish(q.id, failure(session.state === "stopped" ? "agent-stopped" : "malformed", session.error, now));
      return true;
    }
    const isSeloOps = seloOps()?.id === q.projectId;
    const tokens = session.runUsage?.tokens ?? null;
    await questions.finish(q.id, {
      state: "answered",
      answer: parsed.data.answer,
      error: null,
      errorDetail: null,
      model: session.model,
      durationMs: now.getTime() - startedAt.getTime(),
      inputTokens: tokens?.input ?? null,
      cacheReadTokens: tokens?.cacheRead ?? null,
      cacheWriteTokens: tokens?.cacheWrite ?? null,
      outputTokens: tokens?.output ?? null,
      proposals: parsed.data.proposals.map((p) => ({ kind: p.kind === "bug" && !isSeloOps ? "development" : p.kind, title: p.title, text: p.text, status: "waiting", settledAt: null, bugId: null })),
      answeredAt: now,
    });
    return true;
  };

  return {
    async list(projectId: string, scope: QuestionScope): Promise<QuestionDto[]> {
      return (await questions.list(projectId, scope)).map(toDto);
    },

    // `question` BR-01, `researcher` BR-02: queued, then sent to the researcher, woken; refused while the CLI mode is off.
    async ask(projectId: string, input: AskQuestion): Promise<QuestionDto> {
      const path = input.path ?? null;
      const target = projects.questionTarget(projectId, path, input.kind === "specs");
      if (!(await appSettings.isCliLaunch())) throw new ConflictError("cli_launch_off", "« Lancer les sessions en CLI » is off");
      const question: Question = {
        id: randomUUID(),
        projectId,
        targetKind: target.kind,
        path,
        preset: input.preset ?? null,
        text: input.text ?? null,
        state: "queued",
        answer: null,
        error: null,
        errorDetail: null,
        model: null,
        durationMs: null,
        inputTokens: null,
        cacheReadTokens: null,
        cacheWriteTokens: null,
        outputTokens: null,
        runSessionId: null,
        isResearch: false,
        agentSessionId: null,
        sentFromRunId: null,
        startedAt: null,
        proposals: [],
        askedAt: clock.now(),
        answeredAt: null,
      };
      await questions.insert(question);
      await drive(projectId);
      return toDto((await questions.find(question.id)) ?? question);
    },

    // `researcher` BR-06: a question on the whole project sent to its own sub-session of the researcher, read-only, on
    // « Modèle du researcher », the researcher started first when none is recorded, its switch left as it is.
    async research(projectId: string, input: Research): Promise<QuestionDto> {
      const { root } = projects.questionTarget(projectId, null, false);
      if (!(await appSettings.isCliLaunch())) throw new ConflictError("cli_launch_off", "« Lancer les sessions en CLI » is off");
      const researcherId = (await sleepers.recordedOf(projectId, "researcher")) ?? (await sleepers.replace(projectId, "researcher"));
      const id = randomUUID();
      const prompt = promptOf({ id, kind: "project", folder: root, path: null, preset: null, text: input.text });
      const launched = await launches.launch(
        projectId,
        { folder: root, command: `${researcherInstructionsOf({ isSeloOps: seloOps()?.id === projectId })}\n\n${prompt}`, title: input.text, isAutoMode: true, parentSessionId: researcherId },
        { agent: "researcher", disallowedTools: READ_ONLY },
      );
      if (launched.sessionId === null) throw new AppError(502, "agent_unnamed", "Claude Code started the research without naming its session");
      const now = clock.now();
      const question: Question = {
        id,
        projectId,
        targetKind: "project",
        path: null,
        preset: null,
        text: input.text,
        state: "running",
        answer: null,
        error: null,
        errorDetail: null,
        model: null,
        durationMs: null,
        inputTokens: null,
        cacheReadTokens: null,
        cacheWriteTokens: null,
        outputTokens: null,
        proposals: [],
        answeredAt: null,
        runSessionId: null,
        isResearch: true,
        agentSessionId: launched.sessionId,
        sentFromRunId: null,
        startedAt: now,
        askedAt: now,
      };
      await questions.insert(question);
      return toDto(question);
    },

    // `question` BR-06: « En file », out of the queue; « En cours », its answer left unread.
    // `researcher` BR-02: the researcher put back to sleep once the one it answered goes and none waits.
    async remove(id: string): Promise<void> {
      const q = await questions.find(id);
      if (q === undefined) throw new NotFoundError("Question", id);
      await questions.remove(id);
      if (q.state === "running" && !q.isResearch && !(await questions.queuedProjectIds()).includes(q.projectId)) await sleepers.sleep(q.projectId, "researcher");
    },

    // `researcher` BR-04: « Oui » hands a « Développement » to the dev agent, notes an « Idée » or a « Bug »; « Non » refuses
    // it; a refused « Oui » keeps it waiting.
    async settleProposal(id: string, index: number, isAccepted: boolean): Promise<QuestionDto> {
      const settleNow = async (): Promise<QuestionDto> => {
        const q = await questions.find(id);
        if (q === undefined) throw new NotFoundError("Question", id);
        const proposal = q.proposals[index];
        if (proposal === undefined) throw new NotFoundError("Proposal", index);
        if (proposal.status !== "waiting") throw new ConflictError("proposal_settled", "The proposal is settled already");
        let bugId: string | null = null;
        if (isAccepted && proposal.kind === "development") await devAgents.handOff(q.projectId, { title: proposal.title, request: proposal.text });
        if (isAccepted && proposal.kind === "idea") ideas.appendIdea(q.projectId, { text: `${proposal.title} : ${proposal.text}` });
        if (isAccepted && proposal.kind === "bug") {
          const own = seloOps();
          if (own?.id !== q.projectId) throw new BusinessRuleError("bug_elsewhere", "A « Bug » goes to the bug list of Selo Ops' own project alone");
          bugId = bugs.add({ sessionId: q.agentSessionId ?? "", project: { name: own.name, folder: own.folder }, title: proposal.title, text: proposal.text }).id;
        }
        const settled: Proposal = { ...proposal, status: isAccepted ? "accepted" : "refused", settledAt: clock.now().toISOString(), bugId };
        const proposals = q.proposals.map((p, i) => (i === index ? settled : p));
        await questions.setProposals(id, proposals);
        return toDto({ ...q, proposals });
      };
      const run = (settlings.get(id) ?? Promise.resolve()).catch(() => undefined).then(settleNow);
      settlings.set(id, run);
      try {
        return await run;
      } finally {
        if (settlings.get(id) === run) settlings.delete(id);
      }
    },

    // `researcher` BR-05: the proposals waiting, by project id.
    async pendingProposals(): Promise<Map<string, number>> {
      const counts = new Map<string, number>();
      for (const q of await questions.listWithProposals()) {
        const waiting = q.proposals.filter((p) => p.status === "waiting").length;
        if (waiting > 0) counts.set(q.projectId, (counts.get(q.projectId) ?? 0) + waiting);
      }
      return counts;
    },

    // On the watch's tick: each question « En cours » settled when its reply is there; then each project's next question
    // sent, and the researcher put back to sleep once a question settled and none waits (`researcher` BR-02).
    watch() {
      return {
        async tick(list: SessionsResponse): Promise<void> {
          try {
            const settledProjects = new Set<string>();
            for (const q of await questions.listRunning()) {
              const session = list.sessions.find((s) => s.id === q.agentSessionId);
              // A research leaves the researcher's switch as it is (`researcher` BR-06).
              if ((await settle(q, session)) && !q.isResearch) settledProjects.add(q.projectId);
            }
            const queued = new Set(await questions.queuedProjectIds());
            for (const projectId of queued) await drive(projectId);
            for (const projectId of settledProjects) if (!queued.has(projectId)) await sleepers.sleep(projectId, "researcher");
          } catch (error) {
            console.error("questions failed:", messageOf(error));
          }
        },
      };
    },
  };
}

export type QuestionService = ReturnType<typeof createQuestionService>;
