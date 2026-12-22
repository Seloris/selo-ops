import { randomUUID } from "node:crypto";
import type { Clock } from "../../shared/clock.js";
import { AppError, BusinessRuleError, ConflictError, NotFoundError } from "../../shared/errors.js";
import type { LaunchService } from "../launches/launches.service.js";
import type { ProjectService } from "../projects/projects.service.js";
import { READ_ONLY } from "../sessions/sessions.agents.js";
import { messageOf } from "../sessions/sessions.orchestrators.js";
import type { ReplyQueue } from "../sessions/sessions.queue.js";
import type { Conversation, ConversationMessage, ConversationQuery, Session, SessionsResponse } from "../sessions/sessions.schema.js";
import type { SessionService } from "../sessions/sessions.service.js";
import { conclusionBlocksOf, discussionIdOf, discussionPromptOf, discussionTitleOf, holdsMessage, parseConclusions, signatureOf, threadMessageOf, type ThreadMessage } from "./question-sheets.discussions.prompt.js";
import type { SheetConclusion, SheetDiscussion, SheetMessage } from "./question-sheets.discussions.table.js";
import type { QuestionSheetRepository } from "./question-sheets.repository.js";
import type { DiscussionMessage, SettleConclusion, SheetDiscussionDto } from "./question-sheets.schema.js";
import type { QuestionSheet, SheetPoint } from "./question-sheets.table.js";

// `question-sheet` BR-10 to BR-13: the sheet's discussions, each a read-only session Selo Ops launches and never lists.

// A failed stop of an ended discussion's session is tried again a minute later, never on every tick.
const STOP_RETRY_MS = 60_000;
const AT_WORK: ReadonlySet<Session["state"]> = new Set(["working", "starting"]);
// Whatever waits behind, the person is asked first.
const ASKS_PERSON: ReadonlySet<Session["state"]> = new Set(["awaiting-answer", "awaiting-permission", "start-blocked"]);

// The points it was opened for, and those added since.
const numbersOf = (d: SheetDiscussion) => [...new Set(d.messages.flatMap((m) => m.numbers))];
const isWaiting = (c: SheetConclusion) => c.state === "waiting";
// The numbers a discussion carried or concluded on (`question-sheet` BR-07).
export const discussedOf = (discussions: SheetDiscussion[]) => new Set(discussions.flatMap((d) => [...numbersOf(d), ...d.conclusions.map((c) => c.number)]));

// `question-sheet` BR-12.
export function discussionStateOf(d: SheetDiscussion, session: Session | undefined): SheetDiscussionDto["state"] {
  if (d.endedAt !== null) return "ended";
  const isAsking = session !== undefined && ASKS_PERSON.has(session.state);
  if (!isAsking && (d.messages.some((m) => m.isQueued) || (session !== undefined && AT_WORK.has(session.state)))) return "answering";
  return d.conclusions.some(isWaiting) ? "to-validate" : "your-turn";
}

export const toDiscussionDto = (d: SheetDiscussion, session: Session | undefined): SheetDiscussionDto => ({
  id: d.id,
  isMain: d.isMain,
  sessionId: d.sessionId,
  state: discussionStateOf(d, session),
  numbers: numbersOf(d),
  startedAt: d.startedAt.toISOString(),
  endedAt: d.endedAt?.toISOString() ?? null,
  conclusions: d.conclusions,
  pendingMessages: d.messages.filter((m) => !m.isSeen).map(({ id, text, numbers, at, isQueued }) => ({ id, text, numbers, at, isQueued })),
});

export function createSheetDiscussions({
  sheets,
  sessions,
  replyQueue,
  launches,
  projects,
  readTurn,
  apiUrl,
  clock,
}: {
  sheets: QuestionSheetRepository;
  sessions: Pick<SessionService, "reply" | "conversation" | "stop">;
  replyQueue: Pick<ReplyQueue, "queue" | "cancel" | "list">;
  launches: Pick<LaunchService, "launch">;
  projects: Pick<ProjectService, "projectIdsHolding">;
  // The messages from the last one read, null while the turn goes on.
  readTurn: (from: { sessionId: string; readOffset: number }, session: Session) => Promise<ConversationMessage[] | null>;
  apiUrl: string;
  clock: Clock;
}) {
  const now = () => clock.now().toISOString();
  // `question-sheet` BR-13: the discussions whose session is starting, not recorded yet.
  const starting = new Set<string>();
  const stopRetryAt = new Map<string, number>();

  const find = async (sheetSessionId: string, id: string): Promise<SheetDiscussion> => {
    const d = (await sheets.discussions(sheetSessionId)).find((x) => x.id === id);
    if (d === undefined) throw new NotFoundError("Sheet discussion", id);
    return d;
  };

  const settle = (conclusions: SheetConclusion[], isSettled: (c: SheetConclusion) => boolean, state: SheetConclusion["state"]) =>
    conclusions.map((c) => (isWaiting(c) && isSettled(c) ? { ...c, state, settledAt: now() } : c));
  // The conclusions waiting on these points elsewhere than in `except`: « D'accord », or a point opened apart.
  const dropConclusions = async (sheetSessionId: string, numbers: readonly string[], except?: string) => {
    for (const d of await sheets.discussions(sheetSessionId)) {
      if (d.id !== except && d.conclusions.some((c) => isWaiting(c) && numbers.includes(c.number))) {
        await sheets.changeDiscussion(d.id, (x) => ({ conclusions: settle(x.conclusions, (c) => numbers.includes(c.number), "dropped") }));
      }
    }
  };

  // Sent, cancelled, dropped or refused: a message that never went gives its points back, and what it told is told again.
  const messagesSettled = async (d: SheetDiscussion, ids: ReadonlySet<string>, isSent: boolean): Promise<void> => {
    if (isSent) return sheets.changeDiscussion(d.id, (x) => ({ messages: x.messages.map((m) => (ids.has(m.id) ? { ...m, isQueued: false } : m)) }));
    const gone = d.messages.filter((m) => ids.has(m.id) && m.isQueued);
    if (gone.length === 0) return;
    const left = d.messages.filter((m) => !gone.includes(m));
    await sheets.changeDiscussion(d.id, (x) => ({ messages: x.messages.filter((m) => !gone.some((g) => g.id === m.id)), told: {} }));
    const open = new Set((await sheets.discussions(d.sheetSessionId)).filter((x) => x.endedAt === null).map((x) => x.id));
    const from = new Map(gone.flatMap((m) => m.moved).map((m) => [m.number, m.from]));
    await sheets.change(d.sheetSessionId, (points) =>
      points.map((p) => {
        if (p.discussionId !== d.id || !from.has(p.number) || left.some((m) => m.numbers.includes(p.number))) return p;
        const before = from.get(p.number) ?? null;
        return { ...p, discussionId: before !== null && open.has(before) ? before : null };
      }),
    );
  };

  const stop = async (d: SheetDiscussion, session: Session | undefined): Promise<void> => {
    if (session?.canStop !== true || clock.now().getTime() < (stopRetryAt.get(d.id) ?? 0)) return;
    try {
      await sessions.stop(d.sessionId);
      stopRetryAt.delete(d.id);
    } catch (error) {
      stopRetryAt.set(d.id, clock.now().getTime() + STOP_RETRY_MS);
      console.error(`discussion ${d.id}'s session not stopped:`, messageOf(error));
    }
  };

  // `question-sheet` BR-12: its points first, so that each takes the status its validation or its text gives.
  const end = async (d: SheetDiscussion, all: SessionsResponse): Promise<void> => {
    await sheets.changeDiscussion(d.id, (x) => ({ endedAt: clock.now(), conclusions: settle(x.conclusions, () => true, "dropped") }));
    await sheets.change(d.sheetSessionId, (points) => points.map((p) => (p.discussionId === d.id ? { ...p, discussionId: null } : p)));
    for (const m of d.messages) if (m.isQueued) await replyQueue.cancel(d.sessionId, m.id).catch(() => undefined);
    await stop(d, all.sessions.find((s) => s.id === d.sessionId));
  };

  // `question-sheet` BR-10: in the checkout or worktree of the sheet's session, held as a research is (`researcher` BR-03).
  const start = async (id: string, sheetSession: Session, command: string, isQuotaOverride: boolean): Promise<string> => {
    const [projectId] = projects.projectIdsHolding([sheetSession.folder]);
    if (projectId == null) throw new BusinessRuleError("session_outside_project", "No project holds the session's folder");
    const { sessionId } = await launches.launch(projectId, { folder: sheetSession.folder, command, title: discussionTitleOf(id), isAutoMode: true, isQuotaOverride }, { disallowedTools: READ_ONLY });
    if (sessionId === null) throw new AppError(502, "agent_unnamed", "Claude Code started the discussion without naming its session");
    return sessionId;
  };

  // On a discussion already there: queued while it works, else a reply, its session resumed; a copy Claude Code started
  // already runs the message, the discussion goes on in it.
  const deliver = async (d: SheetDiscussion, session: Session, message: SheetMessage, prompt: string, told: Record<string, string>): Promise<void> => {
    // Recorded first: the queue may send it before this returns.
    const before = { endedAt: d.endedAt, told: d.told };
    await sheets.changeDiscussion(d.id, (x) => ({ messages: [...x.messages, message], told, endedAt: null }));
    try {
      if (message.isQueued) await replyQueue.queue(d.sessionId, { prompt }, { id: message.id, sheet: "discussion" });
      else await sessions.reply(d.sessionId, { prompt, runId: session.runId });
    } catch (error) {
      if (error instanceof AppError && error.code === "reply_copy") {
        const sessionId = error.message;
        await sheets.changeDiscussion(d.id, () => ({ sessionId }));
        return;
      }
      await sheets.changeDiscussion(d.id, (x) => ({ ...before, messages: x.messages.filter((m) => m.id !== message.id) }));
      throw error;
    }
  };

  return {
    end,
    messagesSettled,
    dropConclusions,

    // `question-sheet` BR-13: told by its record, or by its first words while it is not recorded.
    async filter(): Promise<(session: Pick<Session, "id" | "request">) => boolean> {
      const all = await sheets.discussions();
      const sessionIds = new Set(all.map((d) => d.sessionId));
      const ids = new Set([...all.map((d) => d.id), ...starting]);
      return (s) => sessionIds.has(s.id) || ids.has(discussionIdOf(s.request) ?? "");
    },

    // `question-sheet` BR-10: the person's message, to « Fiche », to a discussion opened apart or opening one.
    async message(sheet: QuestionSheet, sheetSession: Session, all: SessionsResponse, body: DiscussionMessage): Promise<void> {
      const id = sheet.sessionId;
      const discussions = await sheets.discussions(id);
      const target = body.discussion === "new" ? undefined : body.discussion === "main" ? discussions.find((d) => d.isMain) : await find(id, body.discussion);
      const isMain = body.discussion === "main" || target?.isMain === true;
      if (target !== undefined && target.endedAt !== null && !isMain) throw new ConflictError("discussion_ended", "The discussion is closed");
      const points = (await sheets.points(id)).filter((p) => p.presence !== "removed");
      const numbers = [...new Set(body.numbers)];
      const unknown = numbers.find((n) => !points.some((p) => p.number === n));
      if (unknown !== undefined) throw new NotFoundError("Sheet point", unknown);
      const apart = new Set(discussions.filter((d) => !d.isMain && d.endedAt === null && d.id !== target?.id).flatMap(numbersOf));
      const taken = numbers.find((n) => apart.has(n));
      if (taken !== undefined) throw new ConflictError("sheet_point_elsewhere", `${taken} is in another discussion`);

      // A session Claude Code lost (a start that never showed) is replaced by a new one, told everything again.
      const session = target === undefined ? undefined : all.sessions.find((s) => s.id === target.sessionId);
      const isFirst = target === undefined || session === undefined;
      const discussionId = target?.id ?? randomUUID();
      const moved = points.filter((p) => numbers.includes(p.number) && p.discussionId !== discussionId).map((p) => ({ number: p.number, from: p.discussionId }));
      const message: SheetMessage = { id: randomUUID(), text: body.text, numbers, at: now(), isQueued: session?.replyBlock === "working" && session.isInBackground, isSeen: false, moved };

      const carried = new Set([...numbers, ...(target === undefined ? [] : numbersOf(target))]);
      const told = isFirst ? {} : target.told;
      const scope = points.filter((p) => isMain || carried.has(p.number));
      const news = scope.filter((p) => told[p.number] !== signatureOf(p));
      const prompt = discussionPromptOf({
        discussionId,
        sessionId: id,
        apiUrl,
        isMain,
        message,
        points: [...news.filter((p) => numbers.includes(p.number)), ...news.filter((p) => !numbers.includes(p.number))],
        removed: Object.keys(told).filter((n) => !points.some((p) => p.number === n)),
        isFirst,
      });
      const toldNow = Object.fromEntries(scope.map((p) => [p.number, signatureOf(p)]));

      if (isFirst) {
        starting.add(discussionId);
        try {
          const sessionId = await start(discussionId, sheetSession, prompt, body.isQuotaOverride);
          if (target === undefined) {
            await sheets.insertDiscussion({ id: discussionId, sheetSessionId: id, isMain, sessionId, startedAt: clock.now(), endedAt: null, readOffset: 0, messages: [message], conclusions: [], unreadable: [], told: toldNow });
          } else {
            await sheets.changeDiscussion(discussionId, (x) => ({ sessionId, endedAt: null, readOffset: 0, unreadable: [], messages: [...x.messages, message], told: toldNow }));
          }
        } finally {
          starting.delete(discussionId);
        }
      } else {
        await deliver(target, session, message, prompt, toldNow);
      }
      // `question-sheet` BR-05: it moves once the message went.
      await sheets.change(id, (before) => before.map((p) => (numbers.includes(p.number) ? { ...p, discussionId } : p)));
      await dropConclusions(id, numbers, discussionId);
    },

    // `question-sheet` BR-12: one opened apart; « Fiche » ends with the sheet alone.
    async close(sheetSessionId: string, id: string, all: SessionsResponse): Promise<void> {
      const d = await find(sheetSessionId, id);
      if (d.isMain) throw new ConflictError("discussion_is_main", "« Fiche » closes with the sheet");
      if (d.endedAt !== null) throw new ConflictError("discussion_ended", "The discussion is closed");
      await end(d, all);
    },

    // `question-sheet` BR-11.
    async settleConclusion(sheetSessionId: string, id: string, conclusionId: string, { action }: SettleConclusion): Promise<void> {
      const d = await find(sheetSessionId, id);
      const conclusion = d.conclusions.find((c) => c.id === conclusionId);
      if (conclusion === undefined) throw new NotFoundError("Conclusion", conclusionId);
      if (d.endedAt !== null) throw new ConflictError("discussion_ended", "The discussion is closed");
      if (!isWaiting(conclusion)) throw new ConflictError("conclusion_settled", "The conclusion no longer waits");
      await sheets.change(sheetSessionId, (points) =>
        points.map((p): SheetPoint => {
          if (p.number !== conclusion.number) return p;
          const isWritten = p.text.trim() !== "";
          // The person's own text or validation stands; with neither, the point stays in discussion.
          if (action === "refuse") return isWritten || p.isAgreed ? { ...p, isReopened: false, discussionId: null } : p;
          // `question-sheet` BR-06: a text typed meanwhile, on another device too, goes only on « Remplacer ma réponse ».
          if (action === "accept" && isWritten) throw new ConflictError("sheet_text_present", "The point has a text of the person's");
          return { ...p, text: conclusion.text, isAgreed: false, isReopened: false, discussionId: null };
        }),
      );
      await sheets.changeDiscussion(id, (x) => ({ conclusions: settle(x.conclusions, (c) => c.id === conclusionId, action === "refuse" ? "refused" : "accepted") }));
    },

    // sessions-live FR-171: its session's conversation as the person reads it.
    async conversation(sheetSessionId: string, id: string, query: ConversationQuery): Promise<Omit<Conversation, "messages"> & { messages: ThreadMessage[] }> {
      const d = await find(sheetSessionId, id);
      try {
        const page = await sessions.conversation(d.sessionId, query);
        return { ...page, messages: page.messages.map((m) => threadMessageOf(m, d)) };
      } catch (error) {
        // Its session not seen by the export yet.
        if (error instanceof NotFoundError) return { isAvailable: false, messages: [], before: null };
        throw error;
      }
    },

    // On the watch's tick, `d` just read: what the queue dropped, what must end, then its turn's conclusions.
    // Only an end or a stop holds the sheet: a click never meets a mere read.
    async follow(d: SheetDiscussion, sheet: QuestionSheet, all: SessionsResponse, { isBusy, alone }: { isBusy: () => boolean; alone: (act: () => Promise<void>) => Promise<void> }): Promise<void> {
      const session = all.sessions.find((s) => s.id === d.sessionId);
      if (d.endedAt !== null) {
        if (session?.canStop === true && !isBusy()) await alone(() => stop(d, session));
        return;
      }
      if (sheet.closedAt !== null || all.sessions.some((s) => s.id === d.sheetSessionId && s.isArchived)) return isBusy() ? undefined : alone(() => end(d, all));
      if (d.messages.some((m) => m.isQueued)) {
        const queued = new Set((await replyQueue.list(d.sessionId)).map((i) => i.id));
        const gone = new Set(d.messages.filter((m) => m.isQueued && !queued.has(m.id)).map((m) => m.id));
        // One sent since `d` was read is no longer queued in its record.
        const fresh = gone.size === 0 ? d : await find(d.sheetSessionId, d.id);
        // An action started since `d` was read may be queueing one of them.
        if (gone.size > 0 && !isBusy()) await messagesSettled(fresh, gone, false);
      }
      const messages = session === undefined ? null : await readTurn(d, session);
      if (messages === null) return;
      const readOffset = Math.max(d.readOffset, messages.at(-1)?.offset ?? 0);
      if (readOffset === d.readOffset) return;
      const points = new Set((await sheets.points(d.sheetSessionId)).filter((p) => p.presence !== "removed").map((p) => p.number));
      const apart = new Set((await sheets.discussions(d.sheetSessionId)).filter((x) => !x.isMain && x.endedAt === null && x.id !== d.id).flatMap(numbersOf));
      const isAllowed = (n: string) => points.has(n) && !apart.has(n) && (d.isMain || numbersOf(d).includes(n));
      const at = now();
      await sheets.changeDiscussion(d.id, (x) => {
        // Ended since `d` was read: nothing of its last turn is proposed any more.
        if (x.endedAt !== null) return {};
        let conclusions = x.conclusions;
        const unreadable = [...x.unreadable];
        for (const m of messages) {
          if (m.offset <= d.readOffset) continue;
          for (const body of conclusionBlocksOf(m)) {
            const parsed = parseConclusions(body, d.id, isAllowed);
            if ("reason" in parsed) {
              unreadable.push({ offset: m.offset, reason: parsed.reason });
              continue;
            }
            const numbers = parsed.conclusions.map((c) => c.number);
            conclusions = [
              ...settle(conclusions, (c) => numbers.includes(c.number), "replaced"),
              ...parsed.conclusions.map((c): SheetConclusion => ({ ...c, id: randomUUID(), at, offset: m.offset, state: "waiting", settledAt: null })),
            ];
          }
        }
        return { readOffset, conclusions, unreadable, messages: x.messages.map((m) => (m.isSeen || !messages.some((t) => holdsMessage(t, m.id)) ? m : { ...m, isSeen: true })) };
      });
    },
  };
}
