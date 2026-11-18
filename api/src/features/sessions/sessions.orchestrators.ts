import { z } from "zod";
import type { Clock } from "../../shared/clock.js";
import { AppError } from "../../shared/errors.js";
import type { ProjectService } from "../projects/projects.service.js";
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
  // `dev-agent` BR-07: the branch to land; optional, so that a queue stored before it still parses.
  landing: z.string().optional(),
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
// `bug-monitor` BR-12, `dev-agent` BR-06: the prompt resuming an agent switched on again, never its request (`session` BR-10).
export const AGENT_RESUME_TITLE = "Selo Ops : agent réactivé";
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
  [
    `${String(index + 1)}. ${e.landing === undefined ? "Child" : "Session"} ${cut(e.sessionId, ID_MAX)} · state ${e.state}`,
    field("Request", e.request, REQUEST_MAX),
    field("Question", e.question, TEXT_MAX),
    field("Recap", e.recap, TEXT_MAX),
    ...(e.landing === undefined ? [] : [`   Land: branch ${cut(e.landing, ID_MAX)}, committed and not merged: land it as your landing rule says, this session your child or not.`]),
  ].join("\n");

// The header, then the oldest events that fit within the bound; those left over wait for the next prompt. Shared with
// the bug monitor's events (`bug-monitor` BR-04). `footer` (`dev-agent` BR-04) ends the prompt, counted in the bound.
export function batchOf<E>(header: string, events: E[], linesOf: (event: E, index: number) => string, footer = ""): { prompt: string; sent: number } {
  let prompt = header;
  let sent = 0;
  for (const [index, event] of events.entries()) {
    const next = `${prompt}\n${linesOf(event, index)}`;
    if (next.length + footer.length > EVENTS_PROMPT_MAX) break;
    prompt = next;
    sent += 1;
  }
  return { prompt: `${prompt}${footer}`, sent };
}

export const eventsPromptOf = (events: OrchestratorEvent[], footer = "") => batchOf(HEADER, events, eventLines, footer);

// `dev-agent` BR-04: the dev agents, kept and sent their events while closed, and the restatement ending their prompt.
export interface DevAgentEvents {
  ids: () => Promise<Set<string>>;
  // `dev-agent` BR-06: switched off, sent nothing, its events kept.
  disabledIds: () => Promise<Set<string>>;
  // `dev-agent` BR-07: each project's dev agent by `/v1/projects` id.
  byProject: () => Promise<Record<string, string>>;
  footer: string;
}

const LANDED = "devAgentLandings";
// shortcut: only the newest ids are kept, so a session older than the last 1 000 landings could trigger again; the dev
// agent's one landing child per branch absorbs it; upgrade if seen.
const LANDED_MAX = 1_000;
const landedSchema = z.array(z.string());

// `dev-agent` BR-07: a finished run that committed and points to no next step, in a worktree on another branch than the
// base one and still ahead of it (a landed branch's worktree is gone).
const isLandable = (s: Session) => s.state === "job-done" && !s.isArchived && s.commits.length > 0 && s.nextSteps.length === 0;
const normPath = (path: string) => path.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
// shortcut: a branch squashed while its worktree stayed (a refused removal) still reads ahead; the landing child's
// sync reports it; upgrade if seen.
const worktreeHolding = <W extends { root: string }>(worktrees: W[], folder: string) => {
  const f = normPath(folder);
  return worktrees.find((w) => f === normPath(w.root) || f.startsWith(`${normPath(w.root)}/`));
};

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

// `bug-monitor` BR-11, `dev-agent` BR-05: the run id a reply to a kept session's successor names before its first run shows.
export const NO_RUN_YET = "no-run-yet";

// A listed session, or a kept session's successor with no run yet (`bug-monitor` BR-11, `dev-agent` BR-05).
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
  devAgents,
  projects,
  clock,
}: {
  appSettings: Pick<AppSettingsRepository, "read" | "write" | "isCliLaunch">;
  orchestrators: Pick<SessionOrchestratorRepository, "list">;
  parents: Pick<SessionParentRepository, "list">;
  stops: Pick<SessionStopRepository, "list">;
  sessions: Pick<SessionService, "reply" | "runlessRootOf">;
  devAgents: DevAgentEvents;
  projects: Pick<ProjectService, "list">;
  clock: Clock;
}) {
  const store = storeOf(appSettings, QUEUE, queueSchema, {});
  const landed = storeOf(appSettings, LANDED, landedSchema, []);

  // `dev-agent` BR-07: each session newly finished on a branch to land, with its project's dev agent; once per session.
  const landingsOf = async (changed: Session[], devAgentIds: Set<string>) => {
    const candidates = changed.filter((s) => isLandable(s) && !devAgentIds.has(s.id));
    if (candidates.length === 0) return [];
    const done = new Set(await landed((ids) => ids));
    const byProject = await devAgents.byProject();
    const { projects: all } = projects.list();
    return candidates.flatMap((s) => {
      if (done.has(s.id)) return [];
      for (const p of all) {
        const w = worktreeHolding(p.worktrees, s.folder);
        const devAgentId = byProject[p.id];
        if (w !== undefined) return w.branch !== null && (w.aheadCount ?? 0) > 0 && devAgentId !== undefined ? [{ session: s, devAgentId, branch: w.branch }] : [];
      }
      return [];
    });
  };
  // An orchestrator with no event left leaves the queue.
  const update = (change: (queue: Queue) => Queue) => store((queue) => Object.fromEntries(Object.entries(change(queue)).filter(([, events]) => events.length > 0)));
  const inFlight = new Set<string>();

  return {
    // `dev-agent` BR-05: a dev agent's successor takes its events not sent yet, through the tick's own store.
    moveEvents: (from: string, to: string) =>
      update((queue) => {
        const { [from]: moved = [], ...rest } = queue;
        return { ...rest, [to]: [...moved, ...(rest[to] ?? [])] };
      }),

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
            const devAgentIds = await devAgents.ids();
            const disabledIds = await devAgents.disabledIds();
            const byId = new Map(list.sessions.map((s) => [s.id, s]));
            // `session` BR-41: the free session embedded in an orchestrator (BR-43) is the person's conversation, no event.
            const links = await parents.list();
            const embedded = new Set(links.filter((p) => p.how === "embedded").map((p) => p.sessionId));
            // `dev-agent` BR-05: the parent as recorded now, so that a child of a dev agent followed on this tick, after the
            // list was read, queues under its successor.
            const parentNow = new Map(links.map((p) => [p.sessionId, p.parentId]));
            const added = changed.flatMap((s) => {
              const parentId = parentNow.get(s.id) ?? s.parentId;
              return parentId !== null && ids.has(parentId) && !embedded.has(s.id) && isEvent(s) ? [{ parentId, event: eventOf(s) }] : [];
            });
            // `dev-agent` BR-07: on its own child's event when it has one, else an event of its own.
            // A failure never costs the tick its children's events, sent once per state change.
            const landings = await landingsOf(changed, devAgentIds).catch((error: unknown) => {
              console.error("dev agent landings failed:", messageOf(error));
              return [];
            });
            for (const { session, devAgentId, branch } of landings) {
              const own = added.find((a) => a.parentId === devAgentId && a.event.sessionId === session.id);
              if (own !== undefined) own.event.landing = branch;
              else added.push({ parentId: devAgentId, event: { ...eventOf(session), landing: branch } });
            }
            const queue = await update((before) => {
              const next: Queue = { ...before };
              for (const { parentId, event } of added) next[parentId] = [...(next[parentId] ?? []), event];
              for (const id of Object.keys(next)) {
                // `dev-agent` BR-04: kept while closed, or unlisted between two reads, until Selo Ops forgets it (BR-02).
                if (devAgentIds.has(id)) continue;
                const orchestrator = byId.get(id);
                missing.set(id, orchestrator === undefined ? (missing.get(id) ?? 0) + 1 : 0);
                // `session` BR-42: an orchestrator archived, closed or gone loses its events.
                if (orchestrator === undefined ? missing.get(id)! >= MISSING_TICKS : orchestrator.isArchived || orchestrator.isClosed) delete next[id];
              }
              return next;
            });
            // Recorded once queued: a lost landing is worse than a second one.
            if (landings.length > 0) await landed((before) => [...before, ...landings.map((l) => l.session.id)].slice(-LANDED_MAX));
            // The CLI mode off keeps them, quietly: a reply would refuse.
            if (Object.keys(queue).length === 0 || !(await appSettings.isCliLaunch())) return;
            const isReady = await sender.readiness();
            for (const [id, events] of Object.entries(queue)) {
              const isDevAgent = devAgentIds.has(id);
              // `dev-agent` BR-05, `bug-monitor` BR-11: a dev agent's successor with no run yet is sent them too.
              const orchestrator: Recipient | undefined = byId.get(id) ?? (isDevAgent && sessions.runlessRootOf(id) !== null ? { id, runId: NO_RUN_YET, canReply: true } : undefined);
              if (orchestrator === undefined || disabledIds.has(id) || !isReady(orchestrator)) continue;
              const { prompt, sent } = eventsPromptOf(events, isDevAgent ? devAgents.footer : "");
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
