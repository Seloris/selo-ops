import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Clock } from "../../shared/clock.js";
import { ConflictError, NotFoundError } from "../../shared/errors.js";
import type { AttachmentService } from "../attachments/attachments.service.js";
import { MAX_ATTACHMENTS } from "../attachments/attachments.schema.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import { messageOf, storeOf } from "./sessions.orchestrators.js";
import type { SessionStopRepository } from "./sessions.repository.js";
import { waitsForReset } from "./sessions.attention.js";
import { QUOTA_RESUME_PROMPT, type QuotaWaits } from "./sessions.quotawait.js";
import { QUEUED_MAX, queuedReplySchema, type QueuedReply, type QueuedReplyBody, type ReplyBody, type Session, type SessionsResponse } from "./sessions.schema.js";
import type { SessionService } from "./sessions.service.js";

// `session` BR-59: the messages the person typed while a session works, kept across restarts, sent together as its
// reply on the watch's tick once its turn ends; and BR-116's one message to a session the usage limit stopped, after its
// reset, the messages typed before it with it.

const KEY = "queuedReplies";
const storeSchema = z.record(z.string(), z.array(queuedReplySchema));
// A failed send is tried again a minute later, never on every tick.
const RETRY_MS = 60_000;
// `session` BR-29: one reply's bound.
const JOINED_MAX = 20_000;

const moveItems = (queue: Record<string, QueuedReply[]>, from: string, to: string) => {
  const { [from]: moved = [], ...rest } = queue;
  return { ...rest, [to]: [...(rest[to] ?? []), ...moved] };
};

// The oldest messages that fit one reply, joined; the others wait for the next turn's end.
function batchOf(items: QueuedReply[], taken = 0): QueuedReply[] {
  let length = taken;
  const end = items.findIndex((i, index) => {
    length += i.prompt.length + (index === 0 ? 0 : 2);
    return index > 0 && length > JOINED_MAX;
  });
  return end < 0 ? items : items.slice(0, end);
}

export function createReplyQueue({
  appSettings,
  sessions,
  stops,
  attachments,
  quotaWaits,
  clock,
  isHeld = () => Promise.resolve(false),
  onSettled = () => Promise.resolve(),
  isRotating = () => false,
}: {
  appSettings: Pick<AppSettingsRepository, "read" | "write" | "isCliLaunch">;
  sessions: Pick<SessionService, "list" | "reply">;
  stops: Pick<SessionStopRepository, "list">;
  attachments: Pick<AttachmentService, "referencesOf">;
  quotaWaits: Pick<QuotaWaits, "settle" | "sent" | "cancel">;
  clock: Clock;
  // `session` BR-68: while the quota holds Selo Ops' own starts, the tick sends nothing; the messages stay queued.
  isHeld?: () => Promise<boolean>;
  // `question-sheet` BR-09: told of the messages sent, before they leave the store, or cancelled.
  onSettled?: (id: string, itemIds: ReadonlySet<string>, isSent: boolean) => Promise<void>;
  // `dev-agent` BR-15: a dev agent handing over to its successor holds the person's replies, moved to the successor.
  isRotating?: (id: string) => boolean;
}) {
  const store = storeOf(appSettings, KEY, storeSchema, {});
  // A session with no message left leaves the store.
  const update = (change: (queue: Record<string, QueuedReply[]>) => Record<string, QueuedReply[]>) =>
    store((queue) => Object.fromEntries(Object.entries(change(queue)).filter(([, items]) => items.length > 0)));
  const inFlight = new Set<string>();
  // `dev-agent` BR-15: the replies on their way that no queue holds, one entry each.
  const replying: string[] = [];
  const retryAt = new Map<string, number>();
  // `dev-agent` BR-15: each dev agent that handed over, and its successor.
  const movedTo = new Map<string, string>();
  // The last of them, itself replaced since or not.
  const lastAfter = (id: string): string => {
    const next = movedTo.get(id);
    return next === undefined ? id : lastAfter(next);
  };
  const itemOf = ({ prompt, attachments: attached = [] }: Pick<ReplyBody, "prompt" | "attachments">): QueuedReply => ({ id: randomUUID(), prompt, attachments: attached, queuedAt: clock.now().toISOString() });
  // While it hands over, its messages may have moved already: the held one follows them.
  const hold = async (id: string, item: QueuedReply): Promise<QueuedReply> => {
    attachments.referencesOf(item.attachments);
    const to = isRotating(id) ? lastAfter(id) : id;
    await update((queue) => ({ ...queue, [to]: [...(queue[to] ?? []), item] }));
    return item;
  };
  // Null for a session not replaced, or taken out of the archive by the person since: one as any other. Refused when the last
  // successor takes no message any more, which would be dropped unseen.
  const successorOf = async (id: string, refusal: "not_resumable" | "not_queueable"): Promise<string | null> => {
    if (!movedTo.has(id)) return null;
    const { sessions: listed } = await sessions.list();
    if (listed.find((s) => s.id === id)?.isArchived !== true) return null;
    const to = lastAfter(id);
    const successor = listed.find((s) => s.id === to);
    if (successor === undefined || ((successor.isArchived || successor.replyBlock === "gone") && !isRotating(to))) throw new ConflictError(refusal, "The dev agent that replaced this session is archived or gone");
    return to;
  };

  return {
    // `dev-agent` BR-15: the messages typed to a dev agent that hands over go to its successor, after those it holds.
    // Remembered, so that a reply held for `from` after the move follows on the next tick.
    move: (from: string, to: string) => {
      movedTo.set(from, to);
      return update((queue) => moveItems(queue, from, to));
    },

    // `session` BR-28, `dev-agent` BR-15: the person's reply, held for the successor while the dev agent hands over, so that it
    // never resumes the session about to be archived; and once it did, a page still showing the old one (the tick moves it).
    async reply(id: string, body: ReplyBody): Promise<void> {
      const successor = await successorOf(id, "not_resumable");
      // Read last, so that no rotation starts between this and `replying`.
      if (isRotating(id) || successor !== null) {
        await hold(successor ?? id, itemOf(body));
        return;
      }
      replying.push(id);
      try {
        await sessions.reply(id, body);
      } finally {
        replying.splice(replying.indexOf(id), 1);
      }
    },

    // `dev-agent` BR-15: a reply on its way, queued before or not.
    isReplying: (id: string) => inFlight.has(id) || replying.includes(id),

    async list(id: string): Promise<QueuedReply[]> {
      return (await store((queue) => queue))[id] ?? [];
    },

    // Only a CLI session at work in the background: one held by the desktop app or a terminal would
    // never take the reply.
    // `sheetItem`: a question sheet's own message, its id known before it is queued.
    async queue(id: string, { prompt, attachments: attached = [] }: QueuedReplyBody, sheetItem?: { id: string; sheet: "request" | "answers" | "discussion" }): Promise<QueuedReply> {
      const item: QueuedReply = { ...itemOf({ prompt, attachments: attached }), ...sheetItem };
      // `dev-agent` BR-15: as a reply.
      const successor = await successorOf(id, "not_queueable");
      if (isRotating(id) || successor !== null) return hold(successor ?? id, item);
      const session = (await sessions.list()).sessions.find((s) => s.id === id);
      if (session === undefined) throw new NotFoundError("Session", id);
      if (session.replyBlock !== "working" || !session.isInBackground) throw new ConflictError("not_queueable", "The session is not at work in the background");
      attachments.referencesOf(attached);
      await update((queue) => {
        const items = queue[id] ?? [];
        // The reply sent takes 5 files at most (`session` BR-55), and 20 000 characters at most (BR-29), cut at the send.
        if (items.length >= QUEUED_MAX || items.flatMap((i) => i.attachments).length + attached.length > MAX_ATTACHMENTS)
          throw new ConflictError("queue_full", "The session already holds 5 queued messages or 5 queued files");
        return { ...queue, [id]: [...items, item] };
      });
      return item;
    },

    // The messages on their way go whatever happens now: cancelling one would say what is not.
    async cancel(id: string, itemId: string): Promise<void> {
      if (inFlight.has(id)) throw new ConflictError("queue_sending", "The queued messages are being sent");
      await update((queue) => {
        const items = queue[id] ?? [];
        if (!items.some((i) => i.id === itemId)) throw new NotFoundError("Queued message", itemId);
        return { ...queue, [id]: items.filter((i) => i.id !== itemId) };
      });
      // Cancelled whatever the sheet records: its own tick gives the mark back.
      await onSettled(id, new Set([itemId]), false).catch((error: unknown) => console.error(`session ${id}'s queued message cancelled, its sheet not told:`, messageOf(error)));
    },

    // `session` BR-118: Selo Ops' own message giving a session its turn, the messages queued after it.
    async resume(session: Pick<Session, "id" | "runId">, opening: string): Promise<void> {
      const { id, runId } = session;
      const items = (await store((queue) => queue))[id] ?? [];
      if (isRotating(id) || inFlight.has(id)) throw new ConflictError("queue_sending", "The session is being sent a message");
      await send(id, runId, items, false, [], opening);
    },

    // sessions-live FR-254: « Ne pas reprendre ».
    cancelQuotaResume: async (id: string): Promise<void> => quotaWaits.cancel((await sessions.list()).sessions.find((s) => s.id === id), id, inFlight.has(id)),

    // sessions-live FR-151: « Envoyer maintenant » sends them all at once, a turn in progress interrupted (the reply stops
    // its background job first). Never twice: messages on their way, by the tick or a first click, refuse it.
    // `typed`: the message being typed, sent after them, in no queue unless the one reply cannot hold it.
    async sendNow(id: string, typed?: QueuedReplyBody): Promise<void> {
      attachments.referencesOf(typed?.attachments ?? []);
      // `dev-agent` BR-15: they go to the successor, the turn left to its end.
      const toSuccessor = async (to: string) => {
        if (typed !== undefined) await hold(to, itemOf(typed));
      };
      const successor = await successorOf(id, "not_queueable");
      if (isRotating(id) || successor !== null) return toSuccessor(successor ?? id);
      // First, so that a click after the tick's send started says so, whatever the session reads now.
      if (inFlight.has(id)) throw new ConflictError("queue_sending", "The queued messages are being sent");
      const session = (await sessions.list()).sessions.find((s) => s.id === id);
      if (session === undefined) throw new NotFoundError("Session", id);
      // Read again after the list, so that no replacement starts between this and `inFlight`.
      if (isRotating(id)) return toSuccessor(id);
      const isInterrupt = session.replyBlock === "working" && session.isInBackground;
      if (session.replyBlock !== null && !isInterrupt) throw new ConflictError("not_queueable", "The session takes no reply and is not at work in the background");
      if (inFlight.has(id)) throw new ConflictError("queue_sending", "The queued messages are being sent");
      // Claimed before the store is read, so that a tick meanwhile leaves them to this send.
      inFlight.add(id);
      let items: QueuedReply[];
      const extra: QueuedReply[] = typed === undefined ? [] : [itemOf(typed)];
      try {
        items = [...((await store((queue) => queue))[id] ?? []), ...extra];
        if (items.length === 0) throw new NotFoundError("Queued messages of session", id);
        if (items.flatMap((i) => i.attachments).length > MAX_ATTACHMENTS) throw new ConflictError("queue_full", "One reply takes 5 files at most, the queued ones included");
      } catch (error) {
        inFlight.delete(id);
        throw error;
      }
      await send(id, session.runId, items, isInterrupt, extra);
    },

    // On the watch's tick: a session archived, or that no reply will ever take (its folder gone), loses its messages; one
    // that takes a reply, its run not stopped by the person, is sent them all, joined in order, on its current run. Not
    // awaited, so that no tick waits on a stop.
    async tick(list: SessionsResponse): Promise<void> {
      try {
        const byId = new Map(list.sessions.map((s) => [s.id, s]));
        const isLost = (id: string) => byId.get(id)?.isArchived === true || byId.get(id)?.replyBlock === "gone";
        const queue = await update((before) => {
          // One taken out of the archive keeps its own.
          const moved = [...movedTo.keys()].reduce((q, from) => (q[from] === undefined || byId.get(from)?.isArchived !== true ? q : moveItems(q, from, lastAfter(from))), before);
          return Object.fromEntries(Object.entries(moved).filter(([id]) => inFlight.has(id) || !isLost(id)));
        });
        // Before what holds the sends: a reset is recorded while the quota does.
        const due = await quotaWaits.settle(list.sessions);
        if ((Object.keys(queue).length === 0 && due.size === 0) || !(await appSettings.isCliLaunch()) || (await isHeld())) return;
        const personStops = new Map((await stops.list()).filter((s) => !s.isBeforeReply && s.reason !== "landing").map((s) => [s.sessionId, s.runId]));
        const now = clock.now().getTime();
        for (const id of new Set([...due, ...Object.keys(queue)])) {
          const session = byId.get(id);
          const items = queue[id] ?? [];
          if (session === undefined || isRotating(id) || session.replyBlock !== null || personStops.get(id) === session.runId || inFlight.has(id) || now < (retryAt.get(id) ?? 0)) continue;
          if (waitsForReset(session)) {
            if (due.has(id)) void send(id, session.runId, items, false, [], QUOTA_RESUME_PROMPT).catch((error: unknown) => console.error(`session ${id} not resumed after its quota's reset:`, messageOf(error)));
            continue;
          }
          void send(id, session.runId, items).catch((error: unknown) => console.error(`session ${id} not sent its queued messages:`, messageOf(error)));
        }
      } catch (error) {
        console.error("queued replies failed:", messageOf(error));
      }
    },
  };

  // A failure keeps the messages, tried again by the tick a minute later, and goes to the caller. `opening`: Selo Ops' own
  // message, before them (`session` BR-116, BR-118).
  async function send(id: string, runId: string, queued: QueuedReply[], isInterrupt = false, extra: QueuedReply[] = [], opening?: string): Promise<void> {
    const items = batchOf(queued, opening === undefined ? 0 : opening.length + 2);
    inFlight.add(id);
    try {
      await sessions.reply(id, { prompt: [...(opening === undefined ? [] : [opening]), ...items.map((i) => i.prompt)].join("\n\n"), runId, attachments: items.flatMap((i) => i.attachments) }, { isInterrupt, isResume: opening !== undefined });
    } catch (error) {
      retryAt.set(id, clock.now().getTime() + RETRY_MS);
      inFlight.delete(id);
      throw error;
    }
    if (opening === QUOTA_RESUME_PROMPT) await quotaWaits.sent(id, runId).catch((error: unknown) => console.error(`session ${id} resumed after its quota's reset, not recorded:`, messageOf(error)));
    // Only the messages sent: one queued meanwhile waits for the next turn's end.
    const sent = new Set(items.map((i) => i.id));
    await onSettled(id, sent, true).catch((error: unknown) => console.error(`session ${id}'s queued messages sent, its sheet not told:`, messageOf(error)));
    try {
      await update((queue) => ({ ...queue, [id]: [...(queue[id] ?? []), ...extra].filter((i) => !sent.has(i.id)) }));
    } catch (error) {
      console.error(`session ${id}'s queued messages sent, not removed:`, messageOf(error));
    } finally {
      inFlight.delete(id);
    }
  }
}

export type ReplyQueue = ReturnType<typeof createReplyQueue>;
