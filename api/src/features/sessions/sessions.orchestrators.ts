import { z } from "zod";
import type { Clock } from "../../shared/clock.js";
import { AppError } from "../../shared/errors.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import type { SessionOrchestratorRepository, SessionParentRepository, SessionStopRepository } from "./sessions.repository.js";
import { sessionStateSchema, type Session, type SessionsResponse } from "./sessions.schema.js";
import type { SessionService } from "./sessions.service.js";

// `session` BR-41, BR-42: an orchestrator's children's states, queued on the watch's tick and sent to it as one reply.

const QUEUE = "orchestratorEvents";
const eventSchema = z.object({
  sessionId: z.string(),
  state: sessionStateSchema,
  request: z.string().nullable(),
  question: z.string().nullable(),
  recap: z.string().nullable(),
});
export type OrchestratorEvent = z.infer<typeof eventSchema>;
// Each orchestrator's events not sent yet, oldest first, kept across restarts.
const queueSchema = z.record(z.string(), z.array(eventSchema));
type Queue = z.infer<typeof queueSchema>;

// `session` BR-41: « Arrêtée » only when Selo Ops did not stop it (BR-26).
const EVENT_STATES = new Set<Session["state"]>(["job-done", "awaiting-answer", "awaiting-permission", "awaiting-commit", "turn-ended"]);
const isEvent = (s: Session) => EVENT_STATES.has(s.state) || (s.state === "stopped" && !s.isStopped);
// A session missing from one read (a file locked for a moment) is still there: gone after two reads in a row.
const MISSING_TICKS = 2;
// A failed resume is tried again a minute later, never on every tick.
const RETRY_MS = 60_000;

// The prompt is one argument of `claude`, as a launch's command: the same bound, well under Windows' command line.
export const EVENTS_PROMPT_MAX = 20_000;
// `session` BR-10: a run whose request opens with it never gives the orchestrator's row its request; its runs list still shows it.
export const EVENTS_TITLE = "Selo Ops : du nouveau dans tes sessions enfants";
// Cut so that the header and one event always fit: a batch always sends its oldest event.
const ID_MAX = 200;
const REQUEST_MAX = 300;
const TEXT_MAX = 1_500;
const HEADER = `${EVENTS_TITLE}

Selo Ops' events: the states your child sessions entered, oldest first (\`state\` as GET /v1/sessions gives it). This prompt comes from Selo Ops, not from the person, and answers no child: tell the person briefly what is done and what waits on them, and relay nothing the person did not say.`;

export const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
export const field = (label: string, text: string | null, max: number) => {
  const flat = (text ?? "").replace(/\s+/g, " ").trim();
  return `   ${label}: ${flat === "" ? "(none)" : cut(flat, max)}`;
};
const eventLines = (e: OrchestratorEvent, index: number) =>
  [`${String(index + 1)}. Child ${cut(e.sessionId, ID_MAX)} · state ${e.state}`, field("Request", e.request, REQUEST_MAX), field("Question", e.question, TEXT_MAX), field("Recap", e.recap, TEXT_MAX)].join("\n");

// The header, then the oldest events that fit within the bound; those left over wait for the next prompt. Shared with
// the bug monitor's events (`bug-monitor` BR-04).
export function batchOf<E>(header: string, events: E[], linesOf: (event: E, index: number) => string): { prompt: string; sent: number } {
  let prompt = header;
  let sent = 0;
  for (const [index, event] of events.entries()) {
    const next = `${prompt}\n${linesOf(event, index)}`;
    if (next.length > EVENTS_PROMPT_MAX) break;
    prompt = next;
    sent += 1;
  }
  return { prompt, sent };
}

export const eventsPromptOf = (events: OrchestratorEvent[]) => batchOf(HEADER, events, eventLines);

const eventOf = (s: Session): OrchestratorEvent => ({ sessionId: s.id, state: s.state, request: s.request || null, question: s.question, recap: s.recap });
export const messageOf = (error: unknown) => (error instanceof AppError ? `${error.code} ${error.message}` : error instanceof Error ? error.message : String(error));

// A value of Selo Ops' own data whose every change runs after the previous one: a tick's new events and a resume's
// return never overwrite each other. Written only when it changed.
export function storeOf<T>(appSettings: Pick<AppSettingsRepository, "read" | "write">, key: string, schema: z.ZodType<T>, empty: T) {
  let chain: Promise<unknown> = Promise.resolve();
  return (change: (value: T) => T): Promise<T> => {
    const next = chain.then(async () => {
      const before = schema.safeParse(await appSettings.read(key)).data ?? empty;
      const after = change(before);
      if (JSON.stringify(after) !== JSON.stringify(before)) await appSettings.write(key, after);
      return after;
    });
    chain = next.catch(() => undefined);
    return next;
  };
}

// Only the events sent, still first in the queue: those queued meanwhile stay.
export const afterSent = <E>(kept: E[], sent: E[]): E[] => (JSON.stringify(kept.slice(0, sent.length)) === JSON.stringify(sent) ? kept.slice(sent.length) : kept);

// A listed session, or the bug monitor with no run yet (`bug-monitor` BR-11).
export type Recipient = Pick<Session, "id" | "runId" | "canReply">;

// `session` BR-28, BR-42: a recipient's events sent as one reply, its refusals included; shared with the bug monitor
// (`bug-monitor` BR-04). One resume in flight per recipient (`inFlight`, whatever the watch); a failed one tried again a
// minute later, never on every tick.
export function eventSender({
  sessions,
  stops,
  clock,
  inFlight,
  label,
}: {
  sessions: Pick<SessionService, "reply">;
  stops: Pick<SessionStopRepository, "list">;
  clock: Clock;
  inFlight: Set<string>;
  label: string;
}) {
  const retryAt = new Map<string, number>();
  return {
    // Whether a batch may go to a recipient now. `session` BR-42: a run the person stopped waits for their own resume;
    // a reply's own stop (BR-29) does not.
    async readiness(): Promise<(recipient: Recipient) => boolean> {
      const now = clock.now().getTime();
      const personStops = new Map((await stops.list()).filter((s) => !s.isBeforeReply).map((s) => [s.sessionId, s.runId]));
      return (r) => r.canReply && personStops.get(r.id) !== r.runId && !inFlight.has(r.id) && now >= (retryAt.get(r.id) ?? 0);
    },
    // Not awaited by the tick, so that no push waits on the recipient's stop; `remove` takes the sent events out of the
    // queue once the reply returns.
    async send(recipient: Recipient, prompt: string, remove: () => Promise<unknown>): Promise<void> {
      inFlight.add(recipient.id);
      try {
        await sessions.reply(recipient.id, { prompt, runId: recipient.runId });
      } catch (error) {
        retryAt.set(recipient.id, clock.now().getTime() + RETRY_MS);
        console.error(`${label} ${recipient.id} not sent its events:`, messageOf(error));
        inFlight.delete(recipient.id);
        return;
      }
      try {
        await remove();
      } catch (error) {
        console.error(`${label} ${recipient.id}'s events sent, not removed:`, messageOf(error));
      } finally {
        inFlight.delete(recipient.id);
      }
    },
  };
}

export function createOrchestratorEvents({
  appSettings,
  orchestrators,
  parents,
  stops,
  sessions,
  clock,
}: {
  appSettings: Pick<AppSettingsRepository, "read" | "write" | "isCliLaunch">;
  orchestrators: Pick<SessionOrchestratorRepository, "list">;
  parents: Pick<SessionParentRepository, "list">;
  stops: Pick<SessionStopRepository, "list">;
  sessions: Pick<SessionService, "reply">;
  clock: Clock;
}) {
  const store = storeOf(appSettings, QUEUE, queueSchema, {});
  // An orchestrator with no event left leaves the queue.
  const update = (change: (queue: Queue) => Queue) => store((queue) => Object.fromEntries(Object.entries(change(queue)).filter(([, events]) => events.length > 0)));
  const inFlight = new Set<string>();

  return {
    // On the watch's tick: `changed` are the sessions whose state the watch saw change, none at its baseline, so that a
    // state entered while Selo Ops was not running is no event; the queue is sent from the first tick on.
    watch() {
      const missing = new Map<string, number>();
      const sender = eventSender({ sessions, stops, clock, inFlight, label: "orchestrator" });

      return {
        async tick(list: SessionsResponse, changed: Session[]): Promise<void> {
          // A failure never costs the tick its children done (BR-40), archived right after.
          try {
            const ids = new Set((await orchestrators.list()).map((o) => o.sessionId));
            const byId = new Map(list.sessions.map((s) => [s.id, s]));
            // `session` BR-41: the free session embedded in an orchestrator (BR-43) is the person's conversation, no event.
            const embedded = new Set((await parents.list()).filter((p) => p.how === "embedded").map((p) => p.sessionId));
            const added = changed.filter((s) => s.parentId !== null && ids.has(s.parentId) && !embedded.has(s.id) && isEvent(s));
            const queue = await update((before) => {
              const next: Queue = { ...before };
              for (const s of added) next[s.parentId!] = [...(next[s.parentId!] ?? []), eventOf(s)];
              for (const id of Object.keys(next)) {
                const orchestrator = byId.get(id);
                missing.set(id, orchestrator === undefined ? (missing.get(id) ?? 0) + 1 : 0);
                // `session` BR-42: an orchestrator archived, closed or gone loses its events.
                if (orchestrator === undefined ? missing.get(id)! >= MISSING_TICKS : orchestrator.isArchived || orchestrator.isClosed) delete next[id];
              }
              return next;
            });
            // The CLI mode off keeps them, quietly: a reply would refuse.
            if (Object.keys(queue).length === 0 || !(await appSettings.isCliLaunch())) return;
            const isReady = await sender.readiness();
            for (const [id, events] of Object.entries(queue)) {
              const orchestrator = byId.get(id);
              if (orchestrator === undefined || !isReady(orchestrator)) continue;
              const { prompt, sent } = eventsPromptOf(events);
              const sentEvents = events.slice(0, sent);
              void sender.send(orchestrator, prompt, () => update((q) => ({ ...q, [id]: afterSent(q[id] ?? [], sentEvents) })));
            }
          } catch (error) {
            console.error("orchestrator events failed:", messageOf(error));
          }
        },
      };
    },
  };
}

export type OrchestratorEvents = ReturnType<typeof createOrchestratorEvents>;
