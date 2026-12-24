import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Clock } from "../../shared/clock.js";
import { AppError, BusinessRuleError, ConflictError, NotFoundError } from "../../shared/errors.js";
import { BUG_REPORT_FENCE, bugResearchInstructionsOf, RESEARCH_ANSWER_FENCE, researcherInstructionsOf, TICKET_UPDATE_FENCE } from "../launches/launches.prompt.js";
import type { LaunchService } from "../launches/launches.service.js";
import type { ProjectService, QuestionTarget } from "../projects/projects.service.js";
import { lastFencedBlockOf } from "../qa/qa.service.js";
import { FolderNotTrustedError } from "../trust/trust.service.js";
import { cut, messageOf } from "../sessions/sessions.orchestrators.js";
import type { ConversationMessage, DevLaunch, Session, SessionsResponse } from "../sessions/sessions.schema.js";
import type { SessionService } from "../sessions/sessions.service.js";
import { quietly, READ_ONLY } from "../sessions/sessions.agents.js";
import { ticketPatchSchema, type TicketPatch } from "../tickets/tickets.schema.js";
import { cutTitle, type ReportedBug } from "../tickets/tickets.service.js";
import { bugReportPromptOf, PRESET_INSTRUCTIONS, PRESET_TITLES, promptOf, type Preset, type TargetKind } from "./questions.prompt.js";
import type { QuestionOutcome, QuestionRepository, QuestionScope } from "./questions.repository.js";
import { proposalKindSchema, type AskQuestion, type Proposal, type QuestionDto, type Research } from "./questions.schema.js";
import type { Question } from "./questions.table.js";
import { QuotaNearError, type UsageService } from "../usage/usage.service.js";

// `question` BR-04: unanswered this long into its turn, a question fails and its session is stopped.
export const TURN_TIMEOUT_MS = 15 * 60_000;
// `ticket` BR-12: how long past its turn's timeout a bug research keeps retrying a ticket the tickets file refuses.
export const TICKET_RETRY_MS = 60 * 60_000;

// `researcher` BR-03: its reply's fixed shape; a « Bug » outside Selo Ops reads as the « Développement » it is there.
const answerSchema = z.object({
  questionId: z.string(),
  answer: z.string(),
  proposals: z.array(z.object({ kind: proposalKindSchema, title: z.string().trim().min(1), text: z.string().trim().min(1) })),
});

// `researcher` BR-08: a bug research's reply, the fiche its ticket is made of (`ticket` BR-12).
const bugReplySchema = z.object({
  reportId: z.string(),
  title: z.string(),
  steps: z.string(),
  expected: z.string(),
  observed: z.string(),
  where: z.string(),
  evidence: z.string(),
});

// `researcher` BR-09: a ticket update, its title and fiche texts only (`ticket` BR-16): a status or a type is refused.
const ticketUpdateSchema = ticketPatchSchema
  .pick({ title: true, fields: true })
  .extend({ ticket: z.number().int().positive() })
  // Something to change, and never a text emptied.
  .refine((u) => (u.title !== undefined || Object.keys(u.fields ?? {}).length > 0) && Object.values(u.fields ?? {}).every((v) => v !== ""));

// `researcher` BR-11: the follow-ups a whole research carries, bounded so that its work keeps under the events' cut.
const FOLLOW_UPS_KEPT = 5;
const FOLLOW_UP_MAX = 600;
const LATEST_ANSWER_MAX = 3_000;
const FOLLOWED_ANSWER_MAX = 3_000;
const textOf = (message: ConversationMessage) =>
  message.parts
    .flatMap((p) => (p.kind === "text" || p.kind === "pasted" ? [p.text] : []))
    .join("\n\n")
    .trim();

// `researcher` BR-11: what the person typed in the research after its answer (its `research-answer` block), newest kept,
// and Claude's last reply after the last of them; none when the person wrote nothing since.
export function followUpsOf(messages: ConversationMessage[]): string | null {
  const answeredAt = messages.map((m) => m.role === "claude" && textOf(m).includes(`\`\`\`${RESEARCH_ANSWER_FENCE}`)).lastIndexOf(true);
  const later = messages.slice(answeredAt + 1);
  const asked = later.flatMap((m, i) => (m.role === "person" && m.received === null && textOf(m) !== "" ? [i] : []));
  const last = asked.at(-1);
  if (last === undefined) return null;
  const reply = later.slice(last + 1).filter((m) => m.role === "claude" && textOf(m) !== "").at(-1);
  return [
    `Follow-ups the person wrote in the research after its answer, oldest first${asked.length > FOLLOW_UPS_KEPT ? " (the newest ones)" : ""}:`,
    ...asked.slice(-FOLLOW_UPS_KEPT).map((i) => `- ${cut(textOf(later[i] as ConversationMessage), FOLLOW_UP_MAX)}`),
    ...(reply === undefined ? [] : [`\nThe research's latest answer, which revises the first one where they differ:\n${cut(textOf(reply), LATEST_ANSWER_MAX)}`]),
  ].join("\n");
}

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
  developedAt: q.developedAt?.toISOString() ?? null,
  agentSessionId: q.agentSessionId,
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
  launches,
  sessions,
  appSettings,
  devAgents,
  ideas,
  bugs,
  seloOps,
  tickets,
  apiUrl,
  usage,
  clock,
}: {
  questions: QuestionRepository;
  projects: { questionTarget(id: string, path: string | null, isSpecs: boolean): QuestionTarget } & Pick<ProjectService, "projectIdsHolding" | "rootOf" | "launchTarget">;
  launches: Pick<LaunchService, "launch">;
  sessions: Pick<SessionService, "lastExchange" | "stop" | "list" | "reply" | "unarchive" | "archive">;
  appSettings: { isCliLaunch(): Promise<boolean> };
  devAgents: { handOff(projectId: string, input: { title: string; request: string; launch?: DevLaunch }): Promise<unknown> };
  ideas: { appendIdea(projectId: string, input: { text: string }): unknown };
  bugs: { add(input: { sessionId: string; project: { name: string; folder: string } | null; title: string; text: string }): { id: string } };
  // Selo Ops' own project, the only one whose « Bug » goes to the bug list (`bug-monitor` BR-06).
  seloOps: () => { id: string; name: string; folder: string } | null;
  // `ticket` BR-12: a bug research's ticket, reached at call time (the tickets are built after the questions).
  // `ticket` BR-16: `revised`, a later fiche of a bug research written to the ticket it made.
  tickets: {
    reported(projectId: string, bug: ReportedBug): void;
    update(projectId: string, id: number, patch: TicketPatch, researchSessionId: string): unknown;
    revised(projectId: string, researchId: string, fiche: NonNullable<ReportedBug["fiche"]>, researchSessionId: string): unknown;
  };
  // `researcher` BR-08: the API a bug research reads the session through.
  apiUrl: string;
  // `session` BR-68: a research asked while the quota holds starts are refused before it is written.
  usage: Pick<UsageService, "assertBelow">;
  clock: Clock;
}) {
  // One settling at a time per question: its proposals are written back whole, and a double « Oui » hands its work once.
  const settlings = new Map<string, Promise<unknown>>();
  const oneAtATime = async <T>(id: string, action: () => Promise<T>): Promise<T> => {
    const run = (settlings.get(id) ?? Promise.resolve()).catch(() => undefined).then(action);
    settlings.set(id, run);
    try {
      return await run;
    } finally {
      if (settlings.get(id) === run) settlings.delete(id);
    }
  };

  // `researcher` BR-06: a question started as its own research session, in the project's checkout, read-only, on « Modèle
  // du researcher »; one that cannot start fails.
  // A question being started: the watch's tick never starts one an ask is starting.
  const starting = new Set<string>();
  // `researcher` BR-10: `subject`, what the research's name says it is about; the question's text or path by default.
  const start = async (q: Question, subject = q.text ?? q.path ?? "Question"): Promise<void> => {
    if (starting.has(q.id)) return;
    starting.add(q.id);
    try {
      const target = projects.questionTarget(q.projectId, q.path, q.targetKind === "specs");
      const prompt = promptOf({ id: q.id, kind: q.targetKind as TargetKind, folder: target.root, path: q.path, preset: q.preset as "explain" | null, text: q.text });
      const name = cutTitle(`Recherche · ${subject}`);
      const launched = await launches.launch(
        q.projectId,
        { folder: target.root, command: `${researcherInstructionsOf({ isSeloOps: seloOps()?.id === q.projectId })}\n\n${prompt}`, title: name, name, isAutoMode: true },
        { agent: "researcher", disallowedTools: READ_ONLY },
      );
      if (launched.sessionId === null) throw new AppError(502, "agent_unnamed", "Claude Code started the research without naming its session");
      await questions.start(q.id, { agentSessionId: launched.sessionId, sentFromRunId: null, startedAt: clock.now() });
    } catch (error) {
      // `session` BR-68: a held start leaves the question « En file », started by a later tick.
      if (error instanceof QuotaNearError) return;
      // `project` BR-65: the page says it in French, the folder as the detail.
      const [code, detail] = error instanceof FolderNotTrustedError ? ["folder-not-trusted", error.untrusted.root] : ["agent-failed", messageOf(error)];
      await questions.finish(q.id, failure(code, detail, clock.now()));
    } finally {
      starting.delete(q.id);
    }
  };

  const newQuestion = (id: string, projectId: string, fields: Pick<Question, "targetKind" | "path" | "preset" | "text" | "isResearch"> & Partial<Pick<Question, "followsSessionId">>): Question => ({
    id,
    projectId,
    followsSessionId: null,
    ...fields,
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
    agentSessionId: null,
    sentFromRunId: null,
    startedAt: null,
    proposals: [],
    askedAt: clock.now(),
    answeredAt: null,
    developedAt: null,
  });

  const insertAndStart = async (projectId: string, fields: Pick<Question, "targetKind" | "path" | "preset" | "text" | "isResearch"> & Partial<Pick<Question, "followsSessionId">>, subject?: string): Promise<QuestionDto> => {
    if (!(await appSettings.isCliLaunch())) throw new ConflictError("cli_launch_off", "« Lancer les sessions en CLI » is off");
    await usage.assertBelow();
    const question = newQuestion(randomUUID(), projectId, fields);
    await questions.insert(question);
    await start(question, subject);
    return toDto((await questions.find(question.id)) ?? question);
  };

  // The project holding a folder, by its name and base checkout; null when none holds it.
  const projectOf = (folder: string): { name: string; root: string } | null => {
    const [projectId] = projects.projectIdsHolding([folder]);
    if (projectId == null) return null;
    const root = projects.rootOf(projectId);
    return { name: projects.launchTarget(projectId, root).name, root };
  };

  // `ticket` BR-12: a bug research's ticket, made before the research is settled; a tickets file that cannot be written
  // leaves the research running, tried again on the next tick (the ticket is created once however often it is tried),
  // until its project is gone or an hour past its turn's timeout: then it is settled without a ticket.
  const reportTicket = (q: Question, fiche: ReportedBug["fiche"], failed: string | null, now: Date, list: SessionsResponse): boolean => {
    // shortcut: the reported session's project read from the list at settle time, null once the session left the export; keep it on the question if that matters.
    const reported = list.sessions.find((s) => s.id === q.path);
    let reportedProject: string | null = null;
    try {
      reportedProject = reported === undefined ? null : (projectOf(reported.folder)?.name ?? null);
    } catch {
      // The export changed under the lookup: a name to show is no reason to lose the ticket.
    }
    try {
      tickets.reported(q.projectId, { researchId: q.id, text: q.text ?? "", reportedSessionId: q.path ?? "", reportedProject, researchSessionId: q.agentSessionId ?? "", fiche, failure: failed });
      return true;
    } catch (error) {
      const isFinal = error instanceof NotFoundError || now.getTime() - (q.startedAt ?? q.askedAt).getTime() >= TURN_TIMEOUT_MS + TICKET_RETRY_MS;
      console.error(`bug ticket of ${q.id} not created${isFinal ? ", given up" : ""}:`, messageOf(error));
      return isFinal;
    }
  };

  // `question` BR-04, `researcher` BR-03, BR-07: the research's reply read once its turn ended, else a failure 15 minutes
  // in; a bug research's ticket created whatever its outcome.
  const settle = async (q: Question, session: Session | undefined, list: SessionsResponse): Promise<boolean> => {
    const now = clock.now();
    const startedAt = q.startedAt ?? q.askedAt;
    const isBug = q.targetKind === "session";
    // A session outside selo is its process before the export holds its first run: idle there is not a reply.
    const hasReplied = session !== undefined && !session.isOutsideSelo && session.runId !== q.sentFromRunId && ENDED.has(session.state);
    if (!hasReplied) {
      if (now.getTime() - startedAt.getTime() < TURN_TIMEOUT_MS) return false;
      if (q.agentSessionId !== null) await quietly(sessions.stop(q.agentSessionId)).catch((error: unknown) => console.error("research not stopped:", messageOf(error)));
      if (isBug && !reportTicket(q, null, "timeout", now, list)) return false;
      await questions.finish(q.id, failure("timeout", null, now));
      return true;
    }
    let body: string | undefined;
    try {
      const { page } = await sessions.lastExchange(session.id);
      body = page === null ? undefined : lastFencedBlockOf(page.messages, isBug ? BUG_REPORT_FENCE : RESEARCH_ANSWER_FENCE);
    } catch (error) {
      if (!(error instanceof NotFoundError)) throw error;
    }
    let json: unknown;
    try {
      json = body === undefined ? null : JSON.parse(body);
    } catch {
      json = null;
    }
    const failed = session.state === "stopped" ? "agent-stopped" : "malformed";
    const tokens = session.runUsage?.tokens ?? null;
    const answered = (answer: string, proposals: Proposal[]): QuestionOutcome => ({
      state: "answered",
      answer,
      error: null,
      errorDetail: null,
      model: session.model,
      durationMs: now.getTime() - startedAt.getTime(),
      inputTokens: tokens?.input ?? null,
      cacheReadTokens: tokens?.cacheRead ?? null,
      cacheWriteTokens: tokens?.cacheWrite ?? null,
      outputTokens: tokens?.output ?? null,
      proposals,
      answeredAt: now,
    });
    if (isBug) {
      const bug = bugReplySchema.safeParse(json);
      const fiche = bug.success && bug.data.reportId === q.id ? bug.data : null;
      if (!reportTicket(q, fiche, fiche === null ? failed : null, now, list)) return false;
      await questions.finish(q.id, fiche === null ? failure(failed, session.error, now) : answered(fiche.title, []));
      // `ticket` BR-16: the turn that made the ticket is read; its later turns may update it.
      await questions.followed(q.id, { sentFromRunId: session.runId });
      return true;
    }
    const parsed = answerSchema.safeParse(json);
    if (!parsed.success || parsed.data.questionId !== q.id) {
      await questions.finish(q.id, failure(failed, session.error, now));
      return true;
    }
    const isSeloOps = seloOps()?.id === q.projectId;
    await questions.finish(
      q.id,
      answered(
        parsed.data.answer,
        parsed.data.proposals.map((p) => ({ kind: p.kind === "bug" && !isSeloOps ? "development" : p.kind, title: p.title, text: p.text, status: "waiting", settledAt: null, bugId: null })),
      ),
    );
    return true;
  };

  // `ticket` BR-16: each turn of an answered research, or of a bug research whatever its outcome, read once, its first
  // included, for a ticket update: its `ticket-update` block, else a bug research's `bug-report` block of its own report,
  // which revises the ticket it made; an unknown number or a block it cannot read leaves the tickets untouched and is said
  // after its answer.
  const followTurn = async (q: Question, session: Session): Promise<void> => {
    // A bug research with no turn read yet (settled before its turns were followed, or by its timeout, its stopped turn
    // ending later): that turn is the one that made its ticket, never read as an update.
    if (q.targetKind === "session" && q.sentFromRunId === null) {
      await questions.followed(q.id, { sentFromRunId: session.runId });
      return;
    }
    // A transcript gone holds no update: its turn is read as one without.
    const page = await sessions.lastExchange(session.id).then(
      (exchange) => exchange.page,
      (error: unknown) => {
        if (error instanceof NotFoundError) return null;
        throw error;
      },
    );
    const parsed = (fence: string): unknown => {
      const body = page === null ? undefined : lastFencedBlockOf(page.messages, fence);
      if (body === undefined) return undefined;
      try {
        return JSON.parse(body) as unknown;
      } catch {
        // Read as a block out of shape.
        return null;
      }
    };
    const unreadable = "Mise à jour de ticket illisible : aucun ticket modifié.";
    // The note said after the answer, null when the write went or there was nothing to write.
    const write = (ticket: string, action: () => unknown): string | null => {
      try {
        action();
      } catch (error) {
        // A project gone has no ticket left to update: the turn is read, nothing said.
        if (error instanceof NotFoundError && error.message.startsWith("Ticket ")) return `Ticket ${ticket} introuvable : aucun ticket modifié.`;
        if (error instanceof BusinessRuleError) return unreadable;
        if (!(error instanceof NotFoundError)) throw error;
      }
      return null;
    };
    const updateJson = parsed(TICKET_UPDATE_FENCE);
    const bugJson = updateJson === undefined && q.targetKind === "session" ? parsed(BUG_REPORT_FENCE) : undefined;
    let note: string | null = null;
    if (updateJson !== undefined) {
      const update = ticketUpdateSchema.safeParse(updateJson);
      note = update.success ? write(`#${String(update.data.ticket)}`, () => tickets.update(q.projectId, update.data.ticket, { title: update.data.title, fields: update.data.fields }, session.id)) : unreadable;
    } else if (bugJson !== undefined) {
      const bug = bugReplySchema.safeParse(bugJson);
      note = bug.success && bug.data.reportId === q.id ? write("du bug", () => tickets.revised(q.projectId, q.id, bug.data, session.id)) : unreadable;
    }
    // shortcut: written after the ticket; a failed write here reads the turn again, a second « edited » entry, rare in-process.
    await questions.followed(q.id, { sentFromRunId: session.runId, ...(note === null ? {} : { answer: `${q.answer ?? ""}\n\n${note}`.trim() }) });
  };

  return {
    async list(projectId: string, scope: QuestionScope): Promise<QuestionDto[]> {
      return (await questions.list(projectId, scope)).map(toDto);
    },

    // `question` BR-01, `researcher` BR-06: each question its own research session, started at once; refused while the CLI
    // mode is off.
    async ask(projectId: string, input: AskQuestion): Promise<QuestionDto> {
      const path = input.path ?? null;
      const target = projects.questionTarget(projectId, path, input.kind === "specs");
      return insertAndStart(projectId, { targetKind: target.kind, path, preset: input.preset ?? null, text: input.text ?? null, isResearch: false });
    },

    // `researcher` BR-06: a question on the whole project, from the launcher (`sessions-live` FR-135).
    // `ticket` BR-10: `followsSessionId`, the ticket's earlier research, gone, that this one follows; `subject`: what its name says it is about (`researcher` BR-10), a ticket's number and title for its research.
    async research(projectId: string, input: Research, followsSessionId: string | null = null, subject?: string): Promise<QuestionDto> {
      projects.questionTarget(projectId, null, false);
      return insertAndStart(projectId, { targetKind: "project", path: null, preset: null, text: input.text, isResearch: true, followsSessionId }, subject);
    },

    // `ticket` BR-10: a deepening sent to the ticket's earlier research as a reply (`session` BR-29), a question of its own
    // read from the turn it starts; null when that session is gone (not listed, its folder gone, archived with its
    // transcript unreadable), so that the caller starts its successor. Resumed as a copy, the copy Claude Code started
    // already runs the deepening: it is that successor. Any other refusal is thrown, the session left as it was.
    async deepen(projectId: string, sessionId: string, text: string): Promise<QuestionDto | null> {
      const target = projects.questionTarget(projectId, null, false);
      // Checked before an unarchive, which a refused reply would leave behind.
      if (!(await appSettings.isCliLaunch())) throw new ConflictError("cli_launch_off", "« Lancer les sessions en CLI » is off");
      // `session` BR-68: a research asked while the quota holds starts, as insertAndStart.
      await usage.assertBelow();
      const find = async () => (await sessions.list()).sessions.find((s) => s.id === sessionId && !s.isOutsideSelo);
      let session = await find();
      if (session?.replyBlock === "archived") {
        const isReadable = await sessions.lastExchange(sessionId).then(
          () => true,
          (error: unknown) => {
            if (error instanceof NotFoundError) return false;
            throw error;
          },
        );
        if (!isReadable) return null;
        await sessions.unarchive(sessionId);
        session = await find();
      }
      if (session === undefined || session.replyBlock === "gone") return null;
      const question: Question = {
        ...newQuestion(randomUUID(), projectId, { targetKind: "project", path: null, preset: null, text, isResearch: true }),
        state: "running",
        agentSessionId: sessionId,
        sentFromRunId: session.runId,
        startedAt: clock.now(),
      };
      // `session` BR-29: a reply's prompt holds 2000 characters at most, the question's frame included.
      const prompt = promptOf({ id: question.id, kind: "project", folder: target.root, path: null, preset: null, text: cut(text, 1_800) });
      try {
        await sessions.reply(sessionId, { prompt, runId: session.runId });
      } catch (error) {
        if (!(error instanceof AppError && error.code === "reply_copy")) throw error;
        // The copy's id is the refusal's detail; its first run answers.
        const copy: Question = { ...question, agentSessionId: error.message, sentFromRunId: null, followsSessionId: sessionId };
        await questions.insert(copy);
        return toDto(copy);
      }
      await questions.insert(question);
      return toDto(question);
    },

    // `researcher` BR-07: a bug research on a session of the export but the bug monitor, in Selo Ops' base checkout, where
    // its ticket goes whatever the session's project (`ticket` BR-12), its prompt the session as read now; a launch that
    // fails or names no session keeps nothing, so that the person sends it again.
    async reportBug(sessionId: string, text: string): Promise<QuestionDto> {
      if (!(await appSettings.isCliLaunch())) throw new ConflictError("cli_launch_off", "« Lancer les sessions en CLI » is off");
      const session = (await sessions.list()).sessions.find((s) => s.id === sessionId && !s.isOutsideSelo && s.flow !== "launch");
      if (session === undefined) throw new NotFoundError("Session", sessionId);
      if (session.isBugMonitor) throw new BusinessRuleError("is_bug_monitor", "The bug monitor's sessions are not reported");
      const project = projectOf(session.folder);
      if (project === null) throw new BusinessRuleError("session_outside_project", "No project holds the session's folder");
      const own = seloOps();
      if (own === null) throw new BusinessRuleError("selo_ops_unknown", "The export lists no project for Selo Ops' own checkout");
      const id = randomUUID();
      const command = `${bugResearchInstructionsOf({ apiUrl })}\n\n${bugReportPromptOf({ id, text, session, project })}`;
      const name = cutTitle(`Retour de bug · ${session.title}`);
      const launched = await launches.launch(own.id, { folder: projects.rootOf(own.id), command, title: name, name, isAutoMode: true }, { agent: "researcher", disallowedTools: READ_ONLY });
      if (launched.sessionId === null) throw new AppError(502, "agent_unnamed", "Claude Code started the bug research without naming its session");
      const question: Question = {
        ...newQuestion(id, own.id, { targetKind: "session", path: session.id, preset: null, text, isResearch: true }),
        state: "running",
        agentSessionId: launched.sessionId,
        startedAt: clock.now(),
      };
      await questions.insert(question);
      return toDto(question);
    },

    // `question` BR-06: its answer left unread when it is « En cours ».
    async remove(id: string): Promise<void> {
      if ((await questions.find(id)) === undefined) throw new NotFoundError("Question", id);
      await questions.remove(id);
    },

    // `researcher` BR-04: « Oui » hands a « Développement » to the dev agent, notes an « Idée » or a « Bug »; « Non » refuses
    // it; a refused « Oui » keeps it waiting.
    async settleProposal(id: string, index: number, isAccepted: boolean, launch?: DevLaunch): Promise<QuestionDto> {
      const settleNow = async (): Promise<QuestionDto> => {
        const q = await questions.find(id);
        if (q === undefined) throw new NotFoundError("Question", id);
        const proposal = q.proposals[index];
        if (proposal === undefined) throw new NotFoundError("Proposal", index);
        if (proposal.status !== "waiting") throw new ConflictError("proposal_settled", "The proposal is settled already");
        let bugId: string | null = null;
        if (isAccepted && proposal.kind === "development") await devAgents.handOff(q.projectId, { title: proposal.title, request: proposal.text, ...(launch === undefined ? {} : { launch }) });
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
      return oneAtATime(id, settleNow);
    },

    // `researcher` BR-11: « Lancer un dev » hands the whole answered research to the dev agent, its « Développement »
    // proposals waiting folded into the work, then archives its session; once per research.
    async develop(id: string, launch?: DevLaunch): Promise<QuestionDto> {
      return oneAtATime(id, async () => {
        const q = await questions.find(id);
        if (q === undefined) throw new NotFoundError("Question", id);
        if (q.state !== "answered") throw new ConflictError("question_not_answered", "The question is not answered");
        if (q.developedAt !== null) throw new ConflictError("research_developed", "The research was sent to the dev agent already");
        // The question's title as the page shows it: a quick question's label, else its text, then its file.
        const preset = q.preset as Preset | null;
        const title = [preset === null ? q.text : PRESET_TITLES[preset], q.path].filter((part) => part !== null && part !== "").join(" · ") || "Recherche";
        const waiting = q.proposals.filter((p) => p.status === "waiting" && p.kind === "development");
        // The person's later messages and the research's latest answer, read only for its session's newest question: an
        // older one's turns are a later question's; a transcript that cannot be read adds none.
        const followUps =
          q.agentSessionId === null || (await questions.newestIn(q.agentSessionId)) !== q.id
            ? null
            : await sessions.lastExchange(q.agentSessionId).then(
                ({ page }) => (page === null ? null : followUpsOf(page.messages)),
                (error: unknown) => {
                  if (!(error instanceof NotFoundError)) console.error(`follow-ups of research ${q.agentSessionId ?? ""} not read:`, messageOf(error));
                  return null;
                },
              );
        const request = [
          q.agentSessionId === null ? "Develop what this research found." : `Develop what research ${q.agentSessionId} found; read its conversation through Selo Ops when this context is not enough.`,
          `Question: ${preset === null ? (q.text ?? "") : PRESET_INSTRUCTIONS[preset]}`,
          ...(q.path === null ? [] : [`About: ${q.path}`]),
          `Answer:\n${followUps === null ? (q.answer ?? "") : cut(q.answer ?? "", FOLLOWED_ANSWER_MAX)}`,
          ...(followUps === null ? [] : [followUps]),
          ...(waiting.length === 0 ? [] : [`Developments it proposes:\n${waiting.map((p) => `- ${p.title}: ${p.text}`).join("\n")}`]),
        ].join("\n\n");
        const now = clock.now();
        const proposals = q.proposals.map((p): Proposal => (waiting.includes(p) ? { ...p, status: "accepted", settledAt: now.toISOString() } : p));
        // Written before the hand-off, put back when it is refused: a write failing after it would hand the work twice.
        await questions.developed(id, { proposals, developedAt: now });
        try {
          await devAgents.handOff(q.projectId, { title: cutTitle(title), request, ...(launch === undefined ? {} : { launch }) });
        } catch (error) {
          await questions.developed(id, { proposals: q.proposals, developedAt: null });
          throw error;
        }
        // The work is handed: a session that cannot be archived is left as it is.
        if (q.agentSessionId !== null) await sessions.archive(q.agentSessionId).catch((error: unknown) => console.error(`research ${q.agentSessionId ?? ""} not archived:`, messageOf(error)));
        return toDto({ ...q, proposals, developedAt: now });
      });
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

    // `researcher` BR-05: the research sessions whose proposals wait, each proposal keyed `{question id}:{index}`
    // (`session` BR-61's read mark).
    async pendingBySession(): Promise<Map<string, string[]>> {
      const keys = new Map<string, string[]>();
      for (const q of await questions.listWithProposals()) {
        const waiting = q.proposals.flatMap((p, i) => (p.status === "waiting" ? [`${q.id}:${String(i)}`] : []));
        if (waiting.length > 0 && q.agentSessionId !== null) keys.set(q.agentSessionId, [...(keys.get(q.agentSessionId) ?? []), ...waiting]);
      }
      return keys;
    },

    // On the watch's tick: each question « En cours » settled when its reply is there; a question still « En file » (asked
    // before each one got its own session) started.
    watch() {
      return {
        async tick(list: SessionsResponse): Promise<void> {
          try {
            for (const q of await questions.listRunning()) await settle(q, list.sessions.find((s) => s.id === q.agentSessionId), list);
            for (const q of await questions.listQueued()) await start(q);
            const ended = new Map(list.sessions.filter((s) => !s.isOutsideSelo && ENDED.has(s.state)).map((s) => [s.id, s]));
            // `ticket` BR-10: a research a deepening went on in holds several questions; its newest answered one reads its turns.
            const newest = new Map<string, Question>();
            for (const q of await questions.listAnswered([...ended.keys()])) {
              const known = newest.get(q.agentSessionId ?? "");
              if (known === undefined || q.askedAt.getTime() > known.askedAt.getTime()) newest.set(q.agentSessionId ?? "", q);
            }
            for (const q of newest.values()) {
              const session = ended.get(q.agentSessionId ?? "");
              if (session === undefined || session.runId === q.sentFromRunId) continue;
              // A tickets file that cannot be written leaves the turn unread, tried again on the next tick.
              await followTurn(q, session).catch((error: unknown) => console.error(`ticket update of ${q.id} not read:`, messageOf(error)));
            }
          } catch (error) {
            console.error("questions failed:", messageOf(error));
          }
        },
      };
    },
  };
}

export type QuestionService = ReturnType<typeof createQuestionService>;
