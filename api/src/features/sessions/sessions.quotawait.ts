import { z } from "zod";
import type { Clock } from "../../shared/clock.js";
import { ConflictError, NotFoundError } from "../../shared/errors.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import { USAGE_CACHE_MS } from "../usage/usage.service.js";
import type { QuotaHold } from "../usage/usage.schema.js";
import { waitsForReset } from "./sessions.attention.js";
import { QUOTA_RESUME_TITLE, storeOf } from "./sessions.orchestrators.js";
import { isLive, type Session } from "./sessions.schema.js";

// `session` BR-116: the sessions the account's usage limit stopped, each waiting for its reset, then resumed once by the
// reply queue's tick.

const KEY = "quotaResumes";
// What the export gives as the error of a run the limit stopped.
const USAGE_LIMIT = "rate_limit";
// `resetsAt`: the reset it waits for; `isOver`: its resume sent, cancelled or given up, for good on that run.
// shortcut: an entry leaves only once its session moves to another run, one per session at most; prune against the export if
// the list outgrows a tick.
const storeSchema = z.record(z.string(), z.object({ runId: z.string(), resetsAt: z.string(), isOver: z.boolean() }));
type Store = z.infer<typeof storeSchema>;
// How long a stop waits with no window known at its limit: past one read of the quotas made after it, plus a margin, no
// reset is known, so nothing says when to resume; the same for a stop first seen later, Selo Ops not running then.
export const UNDECIDED_MS = USAGE_CACHE_MS + 60_000;
// After the reset, so that a clock slightly ahead of Claude's never spends the one resume on the same limit.
export const RESET_MARGIN_MS = 60_000;

export const QUOTA_RESUME_PROMPT = `${QUOTA_RESUME_TITLE}\n\nLa limite d'utilisation du compte avait arrêté ton travail ; elle est levée. Reprends là où tu t'es arrêté.`;

type Stopped = Pick<Session, "id" | "runId" | "state" | "isStopped" | "isArchived" | "isClosed" | "pendingWork" | "error" | "replyBlock">;

export function createQuotaWaits({
  appSettings,
  hold,
  isReplaced,
  disabledAgentIds,
  clock,
}: {
  appSettings: Pick<AppSettingsRepository, "read" | "write">;
  // `session` BR-68: the window near its limit, as last read; null once both are below « Seuil de quota ».
  hold: () => Promise<QuotaHold | null>;
  // `ticket` BR-06: its ticket was launched again, or given another session.
  isReplaced: (sessionId: string) => boolean;
  // `dev-agent` BR-06, `bug-monitor` BR-12: the agents switched off, sent nothing.
  disabledAgentIds: () => Promise<ReadonlySet<string>>;
  clock: Clock;
}) {
  const store = storeOf<Store>(appSettings, KEY, storeSchema, {});
  let waitingIds: ReadonlySet<string> = new Set();
  const end = (id: string, runId: string) => store((all) => ({ ...all, [id]: { runId, resetsAt: all[id]?.runId === runId ? all[id].resetsAt : clock.now().toISOString(), isOver: true } }));

  return {
    // For one read of the sessions: each one's wait, null for a session that does not wait. `stoppedAt`: its run's last
    // write. A session the person stopped, archived, closed or answered, or that takes no reply, waits for nothing.
    async reader(): Promise<(s: Stopped, stoppedAt: string) => Session["quotaWait"]> {
      const all = await store((kept) => kept);
      const now = clock.now().getTime();
      return (s, stoppedAt) => {
        if (s.state !== "stopped" || s.isStopped || !isLive(s) || s.error !== USAGE_LIMIT || s.replyBlock !== null) return null;
        const known = all[s.id];
        if (known?.runId === s.runId) return known.isOver ? null : { resetsAt: known.resetsAt };
        return now - Date.parse(stoppedAt) < UNDECIDED_MS ? { resetsAt: null } : null;
      };
    },

    // The waiting sessions of the last read, for what reads the export itself (`ticket` BR-15).
    seen: (sessions: Pick<Session, "id" | "quotaWait">[]) => {
      waitingIds = new Set(sessions.filter(waitsForReset).map((s) => s.id));
    },
    isWaiting: (id: string) => waitingIds.has(id),

    // On the watch's tick: each wait's reset recorded, or followed while a window still holds; the ids of those to resume now.
    async settle(sessions: Session[]): Promise<Set<string>> {
      const kept = await store((all) => all);
      const waiting = sessions.filter(waitsForReset);
      if (waiting.length === 0 && Object.keys(kept).length === 0) return new Set();
      const held = waiting.length === 0 ? null : await hold();
      const disabledIds = waiting.length === 0 ? new Set<string>() : await disabledAgentIds();
      const left = new Set(waiting.filter((s) => isReplaced(s.id) || disabledIds.has(s.id)).map((s) => s.id));
      const byId = new Map(sessions.map((s) => [s.id, s]));
      const all = await store((before) => {
        const next: Store = {};
        for (const [id, wait] of Object.entries(before)) {
          const s = byId.get(id);
          if (s !== undefined && s.runId !== wait.runId) continue;
          // Taken over by the person meanwhile, even if they undo it later.
          next[id] = s !== undefined && (!isLive(s) || s.isStopped) ? { ...wait, isOver: true } : wait;
        }
        for (const s of waiting) {
          const known = next[s.id];
          if (left.has(s.id)) next[s.id] = { runId: s.runId, resetsAt: known?.resetsAt ?? clock.now().toISOString(), isOver: true };
          else if (known?.isOver !== true && held?.resetsAt != null) next[s.id] = { runId: s.runId, resetsAt: held.resetsAt, isOver: false };
        }
        return next;
      });
      const due = clock.now().getTime() - RESET_MARGIN_MS;
      return new Set(held !== null ? [] : waiting.filter((s) => all[s.id]?.isOver === false && Date.parse(all[s.id]!.resetsAt) <= due).map((s) => s.id));
    },

    // Its resume went: never a second one for the same stop.
    sent: end,

    // sessions-live FR-254: « Ne pas reprendre », the session « Arrêtée » from now on.
    async cancel(session: Session | undefined, id: string, isSending: boolean): Promise<void> {
      if (isSending) throw new ConflictError("queue_sending", "The session is being resumed");
      if (session === undefined || !waitsForReset(session)) throw new NotFoundError("Quota wait of session", id);
      await end(id, session.runId);
    },
  };
}

export type QuotaWaits = ReturnType<typeof createQuotaWaits>;
