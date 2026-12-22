import { randomUUID } from "node:crypto";
import type { Clock } from "../../shared/clock.js";
import { BusinessRuleError, ConflictError, NotFoundError, ValidationError } from "../../shared/errors.js";
import { lastFencedBlockOf } from "../qa/qa.service.js";
import type { ExportRun, OpsExportReader } from "../sessions/sessions.export.js";
import type { LaunchService } from "../launches/launches.service.js";
import type { ProjectService } from "../projects/projects.service.js";
import { messageOf } from "../sessions/sessions.orchestrators.js";
import type { ReplyQueue } from "../sessions/sessions.queue.js";
import type { ConversationMessage, Session, SessionsResponse } from "../sessions/sessions.schema.js";
import type { SessionService } from "../sessions/sessions.service.js";
import { answersMessageOf, isDecision, isTreated, mergeUpdate, openNumbersOf, sendStateOf, statusOf, toSend, type PointInput } from "./question-sheets.points.js";
import { parseSheet, SHEET_FENCE, SHEET_PROMPT_MAX, sheetRequestOf, sourcePointOf } from "./question-sheets.prompt.js";
import { createSheetDiscussions, discussedOf, discussionStateOf, toDiscussionDto } from "./question-sheets.discussions.js";
import type { SheetDiscussion } from "./question-sheets.discussions.table.js";
import type { QuestionSheetRepository } from "./question-sheets.repository.js";
import type { AnswerPoint, DiscussionMessage, QuestionSheetDto, SettleConclusion, SheetPreview, SheetSource, SheetSummary } from "./question-sheets.schema.js";
import type { QuestionSheet, SheetPoint } from "./question-sheets.table.js";

// A request whose prompt never shows in the session's conversation is given up after this, as a reply's hold (`session` BR-28).
const REQUEST_LANDING_MS = 2 * 60_000;
// An unreadable reply's raw text kept, at most.
const RAW_MAX = 100_000;

const textOf = (messages: ConversationMessage[]) =>
  messages.flatMap((m) => (m.role === "claude" ? m.parts.flatMap((p) => (p.kind === "text" ? [p.text] : [])) : [])).join("\n\n");
// Anywhere in the reply, the last one counting.
const blockOf = (messages: ConversationMessage[]) => messages.map((m) => lastFencedBlockOf([m], SHEET_FENCE)).filter((b) => b !== undefined).at(-1);

const ENDED_PHASES: ReadonlySet<ExportRun["phase"]> = new Set(["turn-ended", "job-done", "awaiting-commit", "stopped"]);
const ENDED_STATES: ReadonlySet<Session["state"]> = new Set(["turn-ended", "job-done", "stopped"]);

// `question-sheet` BR-03: the run's own phase, whatever its children or subagents give the session's state.
// `promptAt`: its last prompt, which the export may not know yet.
function hasTurnEnded(session: Session, run: ExportRun, promptAt: string | null, now: number): boolean {
  const isOver = ENDED_PHASES.has(run.phase) || (run.phase === "awaiting-answer" && (session.canReply || (session.replyBlock !== "waiting" && session.replyBlock !== "cli_off")));
  // A prompt the export never took up, its process gone, is over too.
  if (isOver) return promptAt === null || Date.parse(run.updatedAt) >= Date.parse(promptAt) || (session.replyBlock !== "working" && now - Date.parse(promptAt) >= REQUEST_LANDING_MS);
  // `session` BR-23, BR-26: an end the export missed, or Selo Ops' own stop.
  return run.phase === "working" && ENDED_STATES.has(session.state);
}

const stateOf = (sheet: QuestionSheet): SheetSummary["state"] =>
  sheet.preparedAt === null ? (sheet.request === null && sheet.unreadable !== null ? "unreadable" : "requested") : sheet.closedAt === null ? "open" : "closed";

const toDto = (sheet: QuestionSheet, points: SheetPoint[], discussions: SheetDiscussion[], list: Session[]): QuestionSheetDto => {
  const active = points.filter((p) => p.presence === "active");
  const decisions = active.filter(isDecision);
  return {
    sessionId: sheet.sessionId,
    id: sheet.id,
    state: stateOf(sheet),
    preparedAt: sheet.preparedAt?.toISOString() ?? null,
    closedAt: sheet.closedAt?.toISOString() ?? null,
    isWithSubSessions: sheet.isWithSubSessions,
    request: sheet.request === null ? null : { askedAt: sheet.request.askedAt, queueItemId: sheet.request.queueItemId },
    unreadable: sheet.unreadable,
    pointCount: active.length,
    treatedCount: active.filter(isTreated).length,
    decisionCount: decisions.length,
    validatedDecisionCount: decisions.filter((p) => statusOf(p) === "validated").length,
    lastSend: sheet.lastSend,
    discussions: discussions.map((d) => toDiscussionDto(d, list.find((s) => s.id === d.sessionId))),
    points: points
      .filter((p) => p.presence !== "removed")
      .map((p) => {
        const state = sendStateOf(p);
        return {
          number: p.number,
          kind: isDecision(p) ? "decision" : "question",
          title: p.title,
          context: p.context,
          proposal: p.proposal,
          // `session` BR-75: the source's title read now; the text stored with the point only once its session is gone.
          source: p.sourceSessionId === null ? null : { sessionId: p.sourceSessionId, name: list.find((s) => s.id === p.sourceSessionId)?.title ?? p.sourceSessionName ?? p.sourceSessionId },
          status: statusOf(p),
          discussionId: p.discussionId,
          text: p.text,
          isAgreed: p.isAgreed,
          isNew: p.isNew,
          isWithdrawn: p.presence === "withdrawn",
          previous: p.previous,
          send: state === null ? null : { state, at: p.sent?.at ?? null },
        };
      }),
  };
};

export function createQuestionSheetService({
  sheets,
  sessions,
  opsExport,
  replyQueue,
  launches,
  projects,
  apiUrl,
  clock,
}: {
  sheets: QuestionSheetRepository;
  sessions: Pick<SessionService, "both" | "reply" | "conversation" | "lastExchange" | "stop">;
  opsExport: Pick<OpsExportReader, "read">;
  replyQueue: Pick<ReplyQueue, "queue" | "cancel" | "list">;
  launches: Pick<LaunchService, "launch">;
  projects: Pick<ProjectService, "projectIdsHolding">;
  apiUrl: string;
  clock: Clock;
}) {
  const now = () => clock.now().toISOString();

  // One ask, send, close or reopen at a time per sheet, the watch's tick aside meanwhile: a double click never sends twice.
  const busy = new Set<string>();
  const alone = async <T>(id: string, act: () => Promise<T>): Promise<T> => {
    if (busy.has(id)) throw new ConflictError("sheet_busy", "An action on the sheet is under way");
    busy.add(id);
    try {
      return await act();
    } finally {
      busy.delete(id);
    }
  };

  const found = async (id: string): Promise<QuestionSheet> => {
    const sheet = await sheets.find(id);
    if (sheet === undefined) throw new NotFoundError("Question sheet of session", id);
    return sheet;
  };
  const openSheet = async (id: string): Promise<QuestionSheet> => {
    const sheet = await found(id);
    if (sheet.closedAt !== null) throw new ConflictError("sheet_closed", "The question sheet is closed");
    return sheet;
  };
  const read = async (id: string) => {
    const sheet = await found(id);
    const discussions = await sheets.discussions(id);
    const points = await sheets.points(id);
    // The sessions are read only for a discussion's state or a point's source.
    const isListNeeded = discussions.some((d) => d.endedAt === null) || points.some((p) => p.sourceSessionId !== null && p.presence !== "removed");
    const all = isListNeeded ? (await sessions.both()).all.sessions : [];
    return toDto(sheet, points, discussions, all);
  };

  const runOf = (id: string): ExportRun | null => {
    const file = opsExport.read().sessions.find((s) => s.sessionId === id);
    return file === undefined ? null : (file.current ?? file.runs.find((r) => !r.agentId) ?? null);
  };

  // `question-sheet` BR-15: the session a message goes to, never an archived one.
  const recipient = async (id: string): Promise<{ session: Session; list: SessionsResponse; all: SessionsResponse }> => {
    const { list, all } = await sessions.both();
    const session = list.sessions.find((s) => s.id === id);
    if (session === undefined) throw new NotFoundError("Session", id);
    if (session.isArchived) throw new ConflictError("session_archived", "The session is archived");
    return { session, list, all };
  };
  const isQueueing = (session: Session) => session.replyBlock === "working" && session.isInBackground;
  // `session` BR-28, BR-59: refused as any reply is.
  const deliver = async (session: Session, prompt: string, queueItem: { id: string; sheet: "request" | "answers" } | null): Promise<void> => {
    if (queueItem === null) await sessions.reply(session.id, { prompt, runId: session.runId });
    else await replyQueue.queue(session.id, { prompt }, queueItem);
  };

  // `session` BR-75: a point's source named by its session's title.
  const namesOf = (list: SessionsResponse, id: string, isWanted: (s: Session) => boolean) =>
    new Map(list.sessions.filter((s) => s.parentId === id && isWanted(s)).map((s) => [s.id, s.title]));

  // What was read of the transcript so far: only what comes after it counts.
  const endOffsetOf = async (id: string) => (await sessions.lastExchange(id)).page?.messages.at(-1)?.offset ?? 0;

  // A request that gave nothing (cancelled, refused) leaves what was there before it.
  const forgetRequest = async (sheet: Pick<QuestionSheet, "sessionId" | "preparedAt" | "unreadable">) => {
    if (sheet.preparedAt === null && sheet.unreadable === null) await sheets.remove(sheet.sessionId);
    else await sheets.patch(sheet.sessionId, { request: null });
  };

  const pick = (points: SheetPoint[], numbers: string[] | undefined): SheetPoint[] => {
    if (numbers === undefined) return toSend(points);
    const wanted = new Set(numbers);
    const picked = points.filter((p) => wanted.has(p.number) && p.presence !== "removed" && isTreated(p));
    if (picked.length < wanted.size) throw new BusinessRuleError("sheet_point_not_treated", "A point picked is not treated");
    return picked;
  };
  const messageFor = (points: SheetPoint[], picked: SheetPoint[], isClosing: boolean): SheetPreview => {
    const numbers = picked.map((p) => p.number);
    const openNumbers = openNumbersOf(points, new Set(numbers));
    const message = answersMessageOf(picked, openNumbers, isClosing);
    if (message.length > SHEET_PROMPT_MAX) throw new BusinessRuleError("sheet_message_too_long", "The message is over 20 000 characters");
    return { message, numbers, openNumbers };
  };
  const preview = async (id: string, numbers: string[] | undefined): Promise<SheetPreview & { points: SheetPoint[] }> => {
    await openSheet(id);
    const points = await sheets.points(id);
    const picked = pick(points, numbers);
    if (picked.length === 0) throw new BusinessRuleError("sheet_nothing_to_send", "No treated point to send");
    return { ...messageFor(points, picked, false), points: picked };
  };

  // `question-sheet` BR-09: « envoyé » for the answers as they went, whatever the person typed since.
  const markSent = (id: string, answers: ReadonlyMap<string, { isAgreed: boolean; text: string }>, itemId: string | null, openCount?: number) => {
    const at = now();
    return sheets.change(
      id,
      (points) =>
        points.map((p) => {
          const answer = answers.get(p.number);
          return answer === undefined ? p : { ...p, sent: { isAgreed: answer.isAgreed, text: answer.text, at }, pending: p.pending.filter((x) => x.itemId !== itemId) };
        }),
      (points) => (answers.size === 0 ? {} : { lastSend: { count: answers.size, openCount: openCount ?? openNumbersOf(points).length, at } }),
    );
  };
  const dropPending = (id: string, isDropped: (itemId: string) => boolean) => sheets.change(id, (points) => points.map((p) => ({ ...p, pending: p.pending.filter((x) => !isDropped(x.itemId)) })));

  const sendAnswers = async (session: Session, message: string, picked: SheetPoint[], openCount: number): Promise<void> => {
    const answers = new Map(picked.map((p) => [p.number, { isAgreed: p.isAgreed, text: p.text }]));
    if (!isQueueing(session)) {
      await deliver(session, message, null);
      // The message went whatever the record does.
      await markSent(session.id, answers, null, openCount).catch((error: unknown) => console.error(`sheet ${session.id}'s answers sent, not marked:`, messageOf(error)));
      return;
    }
    // Marked first: the queue may send it before this returns.
    const itemId = randomUUID();
    await sheets.change(session.id, (points) =>
      points.map((p) => {
        const answer = answers.get(p.number);
        return answer === undefined ? p : { ...p, pending: [...p.pending, { ...answer, itemId }] };
      }),
    );
    try {
      await deliver(session, message, { id: itemId, sheet: "answers" });
    } catch (error) {
      await dropPending(session.id, (x) => x === itemId);
      throw error;
    }
  };

  const saveShape = async (sheet: QuestionSheet, points: PointInput[], fields: Partial<QuestionSheet>) => {
    const at = clock.now();
    const discussed = discussedOf(await sheets.discussions(sheet.sessionId));
    await sheets.change(
      sheet.sessionId,
      (existing) => mergeUpdate(sheet.sessionId, existing, points, at.toISOString(), discussed),
      () => ({ ...fields, preparedAt: at, unreadable: null }),
    );
  };

  const messagesSince = async (sheet: Pick<QuestionSheet, "sessionId" | "readOffset">): Promise<ConversationMessage[]> => {
    try {
      return (await sessions.conversation(sheet.sessionId, { from: sheet.readOffset })).messages;
    } catch (error) {
      // A transcript rewritten since: its newest page.
      if (!(error instanceof ValidationError)) throw error;
      return (await sessions.lastExchange(sheet.sessionId)).page?.messages ?? [];
    }
  };

  // The messages from the last one read, once the turn ended, whatever its children do.
  const readTurn = async (from: Pick<QuestionSheet, "sessionId" | "readOffset">, session: Session): Promise<ConversationMessage[] | null> => {
    const run = runOf(session.id);
    if (run === null) return null;
    const messages = await messagesSince(from);
    return hasTurnEnded(session, run, messages.filter((m) => m.role === "person").at(-1)?.at ?? null, clock.now().getTime()) ? messages : null;
  };

  const discussions = createSheetDiscussions({ sheets, sessions, replyQueue, launches, projects, readTurn, apiUrl, clock });

  // `question-sheet` BR-03: the session's turn read once it ended, for the shape.
  const follow = async (sheet: QuestionSheet, session: Session, list: SessionsResponse): Promise<void> => {
    const { request } = sheet;
    const isSent = request !== null && request.queueItemId === null;
    if (!isSent && (sheet.closedAt !== null || session.isArchived)) return;
    const messages = await readTurn(sheet, session);
    if (messages === null) return;
    const run = runOf(session.id);
    const lastPrompt = messages.map((m) => m.role).lastIndexOf("person");
    // The request's own prompt, joined to the person's queued messages or not.
    const asked = isSent ? messages.map((m) => m.role === "person" && m.parts.some((p) => p.kind === "text" && p.text.includes(request.id))).lastIndexOf(true) : -1;
    const reply = messages.slice((asked < 0 ? lastPrompt : asked) + 1).filter((m) => m.offset > sheet.readOffset);
    const readOffset = Math.max(sheet.readOffset, messages.at(-1)?.offset ?? 0);
    const removed = new Set((await sheets.points(session.id)).filter((p) => p.presence === "removed").map((p) => p.number));
    const body = blockOf(reply);
    const parsed = parseSheet(body, { sheetId: sheet.id, subSessions: namesOf(list, session.id, () => true), removed });
    const isLost = isSent && session.replyBlock !== "working" && clock.now().getTime() - Date.parse(request.sentAt ?? request.askedAt) >= REQUEST_LANDING_MS;
    const settleTurn = async (): Promise<void> => {
      if (asked >= 0) {
        const reason = run?.phase === "stopped" && run.error ? `Le tour s’est terminé en erreur : ${run.error}` : "reason" in parsed ? parsed.reason : null;
        if (reason !== null) await sheets.patch(session.id, { request: null, readOffset, unreadable: { reason, raw: (body ?? textOf(reply)).slice(0, RAW_MAX), at: now() } });
        // Asked again, a closed sheet opens with its update (BR-14).
        else if ("points" in parsed) await saveShape(sheet, parsed.points, { request: null, readOffset, closedAt: null });
        return;
      }
      if ("points" in parsed && sheet.closedAt === null) {
        await saveShape(sheet, parsed.points, { readOffset });
        return;
      }
      if (isLost) await sheets.patch(session.id, { request: null, readOffset, unreadable: { reason: "La demande n’est pas arrivée à la session.", raw: "", at: now() } });
      else if (readOffset !== sheet.readOffset) await sheets.patch(session.id, { readOffset });
    };
    // Read without the lock, written with it: an action that changed the sheet meanwhile (a close, a new request) wins, the next tick reads again.
    // Nothing to write takes no lock, so that a click never meets `sheet_busy` for a mere read.
    const hasWrite = asked >= 0 || ("points" in parsed && sheet.closedAt === null) || isLost || readOffset !== sheet.readOffset;
    if (!hasWrite || busy.has(session.id)) return;
    await alone(session.id, async () => {
      const current = await sheets.find(session.id);
      const isSame = current !== undefined && current.readOffset === sheet.readOffset && current.closedAt?.getTime() === sheet.closedAt?.getTime() && current.request?.id === request?.id && current.request?.queueItemId === request?.queueItemId;
      if (isSame) await settleTurn();
    });
  };

  return {
    read,

    // `question-sheet` BR-13: which sessions are a discussion's, left out where the list is built.
    discussionFilter: () => discussions.filter(),

    async summaries(all: Session[]): Promise<SheetSummary[]> {
      const counts = new Map<string, { pointCount: number; treatedCount: number }>();
      for (const p of await sheets.pointStates()) {
        const c = counts.get(p.sessionId) ?? { pointCount: 0, treatedCount: 0 };
        counts.set(p.sessionId, { pointCount: c.pointCount + 1, treatedCount: c.treatedCount + (isTreated(p) ? 1 : 0) });
      }
      const open = (await sheets.discussions()).filter((d) => d.endedAt === null);
      const byId = new Map(all.map((s) => [s.id, s]));
      return (await sheets.list()).map((sheet) => {
        const own = open.filter((d) => d.sheetSessionId === sheet.sessionId);
        return {
          sessionId: sheet.sessionId,
          state: stateOf(sheet),
          ...(counts.get(sheet.sessionId) ?? { pointCount: 0, treatedCount: 0 }),
          discussionCount: own.length,
          isDiscussionWorking: own.some((d) => discussionStateOf(d, byId.get(d.sessionId)) === "answering"),
        };
      });
    },

    async source(id: string): Promise<SheetSource> {
      const sheet = await found(id);
      return { sheetId: sheet.id, points: (await sheets.points(id)).filter((p) => p.presence === "active").map(sourcePointOf) };
    },

    // `question-sheet` BR-02.
    ask: (id: string, isWithSubSessions: boolean): Promise<QuestionSheetDto> =>
      alone(id, async () => {
        const { session, list } = await recipient(id);
        if (session.isOutsideSelo || runOf(id) === null) throw new ConflictError("sheet_unavailable", "Only a session of the export has a question sheet");
        if (isWithSubSessions && !session.isOrchestrator && !session.isDevAgent) throw new ConflictError("sheet_no_sub_sessions", "Only an orchestrator or a dev agent gathers its sub-sessions");
        const before = await sheets.find(id);
        if (before !== undefined && before.request !== null) throw new ConflictError("sheet_request_pending", "The session is already asked for its sheet");
        const isQueued = isQueueing(session);
        const requestId = randomUUID();
        const at = now();
        const request = { id: requestId, askedAt: at, queueItemId: isQueued ? requestId : null, sentAt: isQueued ? null : at };
        const fields = { request, isWithSubSessions, readOffset: await endOffsetOf(id) };
        const sheet: QuestionSheet = before === undefined ? { sessionId: id, id: randomUUID(), createdAt: clock.now(), preparedAt: null, closedAt: null, unreadable: null, lastSend: null, ...fields } : { ...before, ...fields };
        const prompt = sheetRequestOf({
          sheetId: sheet.id,
          requestId,
          sessionId: id,
          apiUrl,
          points: await sheets.points(id),
          subSessions: isWithSubSessions ? namesOf(list, id, (s) => !s.isArchived) : new Map(),
        });
        // Written first, so that the queue's send finds it.
        if (before === undefined) await sheets.insert(sheet);
        else await sheets.patch(id, fields);
        try {
          await deliver(session, prompt, isQueued ? { id: requestId, sheet: "request" } : null);
        } catch (error) {
          await forgetRequest(sheet);
          throw error;
        }
        return read(id);
      }),

    // `question-sheet` BR-05, BR-06: what the person gives now is their answer again, even on a point the session changed.
    async answer(id: string, number: string, { text, isAgreed }: AnswerPoint): Promise<QuestionSheetDto> {
      await openSheet(id);
      const point = (await sheets.points(id)).find((p) => p.number === number && p.presence !== "removed");
      if (point === undefined) throw new NotFoundError("Sheet point", number);
      if (isAgreed === true && point.proposal === null) throw new ConflictError("sheet_no_proposal", "The point has no decision nor recommendation to agree with");
      const isAnswer = text !== undefined || isAgreed === true;
      await sheets.savePoint(id, number, { ...(text === undefined ? {} : { text }), ...(isAgreed === undefined ? {} : { isAgreed }), ...(isAnswer ? { isReopened: false } : {}), ...(isAgreed === true ? { discussionId: null } : {}) });
      if (isAgreed === true) await discussions.dropConclusions(id, [number]);
      return read(id);
    },

    async preview(id: string, numbers: string[] | undefined): Promise<SheetPreview> {
      const { message, numbers: picked, openNumbers } = await preview(id, numbers);
      return { message, numbers: picked, openNumbers };
    },

    // `question-sheet` BR-08.
    send: (id: string, numbers: string[] | undefined): Promise<QuestionSheetDto> =>
      alone(id, async () => {
        const { message, points, openNumbers } = await preview(id, numbers);
        const { session } = await recipient(id);
        await sendAnswers(session, message, points, openNumbers.length);
        return read(id);
      }),

    // `question-sheet` BR-14: a request under way is given up, so that its update never opens the sheet just closed.
    close: (id: string, isSending: boolean): Promise<QuestionSheetDto> =>
      alone(id, async () => {
        const sheet = await openSheet(id);
        if (sheet.preparedAt === null) throw new ConflictError("sheet_not_ready", "The session has not prepared its sheet yet");
        if (isSending) {
          const { session } = await recipient(id);
          // Its discussions end with it: a point in one goes with what its validation or its text gives.
          const points = (await sheets.points(id)).map((p) => ({ ...p, discussionId: null }));
          const picked = toSend(points);
          const { message, openNumbers } = messageFor(points, picked, true);
          if (picked.length > 0 || openNumbers.length > 0) await sendAnswers(session, message, picked, openNumbers.length);
        }
        const itemId = sheet.request?.queueItemId ?? null;
        // Already on its way or gone: its turn then counts as one not asked for.
        if (itemId !== null) await replyQueue.cancel(id, itemId).catch(() => undefined);
        await sheets.patch(id, { closedAt: clock.now(), request: null });
        const running = (await sheets.discussions(id)).filter((d) => d.endedAt === null);
        if (running.length > 0) {
          const { all } = await sessions.both();
          for (const d of running) await discussions.end(d, all);
        }
        return read(id);
      }),

    // `question-sheet` BR-10.
    message: (id: string, body: DiscussionMessage): Promise<QuestionSheetDto> =>
      alone(id, async () => {
        const sheet = await openSheet(id);
        if (sheet.preparedAt === null) throw new ConflictError("sheet_not_ready", "The session has not prepared its sheet yet");
        const { session, all } = await recipient(id);
        await discussions.message(sheet, session, all, body);
        return read(id);
      }),

    closeDiscussion: (id: string, discussionId: string): Promise<QuestionSheetDto> =>
      alone(id, async () => {
        await openSheet(id);
        await discussions.close(id, discussionId, (await sessions.both()).all);
        return read(id);
      }),

    settleConclusion: (id: string, discussionId: string, conclusionId: string, body: SettleConclusion): Promise<QuestionSheetDto> =>
      alone(id, async () => {
        await openSheet(id);
        await discussions.settleConclusion(id, discussionId, conclusionId, body);
        return read(id);
      }),

    conversation: discussions.conversation,

    // What the session said meanwhile never updates the sheet.
    reopen: (id: string): Promise<QuestionSheetDto> =>
      alone(id, async () => {
        const sheet = await found(id);
        if (sheet.closedAt === null) throw new ConflictError("sheet_not_closed", "The question sheet is not closed");
        const readOffset = await endOffsetOf(id).catch((error: unknown) => {
          // A session gone from the export has nothing left to say.
          if (error instanceof NotFoundError) return sheet.readOffset;
          throw error;
        });
        await sheets.patch(id, { closedAt: null, readOffset });
        return read(id);
      }),

    // `session` BR-59: the queue's word on its items, sent or cancelled.
    async queueSettled(id: string, itemIds: ReadonlySet<string>, isSent: boolean): Promise<void> {
      const sheet = await sheets.find(id);
      if (sheet === undefined) {
        const discussion = (await sheets.discussions()).find((d) => d.sessionId === id);
        if (discussion !== undefined) await discussions.messagesSettled(discussion, itemIds, isSent);
        return;
      }
      const { request } = sheet;
      if (request !== null && request.queueItemId !== null && itemIds.has(request.queueItemId)) {
        if (isSent) await sheets.patch(id, { request: { ...request, queueItemId: null, sentAt: now() } });
        else await forgetRequest(sheet);
      }
      const points = await sheets.points(id);
      if (!isSent) {
        if (points.some((p) => p.pending.some((x) => itemIds.has(x.itemId)))) await dropPending(id, (x) => itemIds.has(x));
        return;
      }
      for (const itemId of itemIds) {
        const answers = new Map(points.flatMap((p) => p.pending.filter((x) => x.itemId === itemId).map((x) => [p.number, x] as const)));
        if (answers.size > 0) await markSent(id, answers, itemId);
      }
    },

    // On the watch's tick: the items the queue dropped, then each session's turn, then its discussions'.
    async tick({ list, all: everySession }: { list: SessionsResponse; all: SessionsResponse }): Promise<void> {
      try {
        const all = await sheets.list();
        const pendingOf = new Map<string, Set<string>>();
        const waits = (id: string, itemId: string) => pendingOf.set(id, (pendingOf.get(id) ?? new Set()).add(itemId));
        for (const s of all) if (s.request !== null && s.request.queueItemId !== null) waits(s.sessionId, s.request.queueItemId);
        for (const p of await sheets.pendingPoints()) for (const x of p.pending) waits(p.sessionId, x.itemId);
        const byId = new Map(list.sessions.map((s) => [s.id, s]));
        const stoppable = new Set(everySession.sessions.filter((s) => s.canStop).map((s) => s.id));
        const withDiscussions = new Set((await sheets.discussions()).filter((d) => d.endedAt === null || stoppable.has(d.sessionId)).map((d) => d.sheetSessionId));
        for (const sheet of all) {
          const id = sheet.sessionId;
          if (busy.has(id)) continue;
          try {
            const pending = pendingOf.get(id);
            if (pending !== undefined) {
              const queued = new Set((await replyQueue.list(id)).map((i) => i.id));
              const gone = new Set([...pending].filter((itemId) => !queued.has(itemId)));
              // An action started since the sheet was read may be queueing one of them.
              if (gone.size > 0 && !busy.has(id)) await this.queueSettled(id, gone, false);
            }
            const session = byId.get(id);
            const fresh = session === undefined ? undefined : await sheets.find(id);
            if (session !== undefined && fresh !== undefined && !busy.has(id)) await follow(fresh, session, list);
          } catch (error) {
            console.error(`question sheet of ${id} not followed:`, messageOf(error));
          }
          if (!withDiscussions.has(id)) continue;
          try {
            // Read afresh, once per sheet: the sheet's own turn, or an action, came since. An ended one only while its session can be stopped.
            const current = await found(id);
            for (const discussion of (await sheets.discussions(id)).filter((d) => d.endedAt === null || stoppable.has(d.sessionId))) {
              try {
                await discussions.follow(discussion, current, everySession, { isBusy: () => busy.has(id), alone: (act) => alone(id, act) });
              } catch (error) {
                console.error(`discussion ${discussion.id} not followed:`, messageOf(error));
              }
            }
          } catch (error) {
            console.error(`discussions of ${id} not followed:`, messageOf(error));
          }
        }
      } catch (error) {
        console.error("question sheets failed:", messageOf(error));
      }
    },
  };
}

export type QuestionSheetService = ReturnType<typeof createQuestionSheetService>;
