import { z } from "zod";
import type { Clock } from "../../shared/clock.js";
import { AppError, ConflictError } from "../../shared/errors.js";
import { landingCommandOf, trainTitleOf } from "../launches/launches.prompt.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import type { SessionOrchestratorRepository, SessionParentRepository, SessionStopRepository } from "./sessions.repository.js";
import { sessionStateSchema, type Session, type SessionsResponse } from "./sessions.schema.js";
import type { SessionService } from "./sessions.service.js";

// `session` BR-41, BR-42: an orchestrator's children's states, queued on the watch's tick and sent to it as one reply.

const QUEUE = "orchestratorEvents";
const childEventSchema = z.object({
  sessionId: z.string(),
  state: sessionStateSchema,
  request: z.string().nullable(),
  question: z.string().nullable(),
  recap: z.string().nullable(),
});
// `dev-agent` BR-07: a worktree to land, from its landing entry (`project` BR-07), and what to do with it.
const landEventSchema = z.object({
  land: z.object({ worktree: z.string(), sha: z.string(), branch: z.string(), subject: z.string(), how: z.enum(["now", "ask", "yes"]) }),
});
// `dev-agent` BR-11: the « Prêt » entries held while its children worked, to land as one release train (`session` BR-56),
// oldest first.
const trainEventSchema = z.object({
  train: z.object({ entries: z.array(z.object({ worktree: z.string(), sha: z.string(), branch: z.string(), subject: z.string() })), how: z.enum(["now", "ask"]) }),
});
// `dev-agent` BR-10: a work the person handed it (an idea, a bug's fix), to start as a new child.
// `origin`: the idea, bug or to-do item it was made from, its project id kept since the dev agent's record is forgotten
// before its queue is dropped (`todo` BR-04); absent from a queue stored before it.
const workOriginSchema = z.object({ kind: z.enum(["idea", "bug", "todo"]), key: z.string(), projectId: z.string() });
const workEventSchema = z.object({
  work: z.object({ request: z.string(), bugId: z.string().nullable(), origin: workOriginSchema.optional() }),
});
// A queue stored before the land events (a child's `landing` branch) still parses: that key is dropped.
const eventSchema = z.union([landEventSchema, trainEventSchema, workEventSchema, childEventSchema]);
export type ChildEvent = z.infer<typeof childEventSchema>;
export type LandEvent = z.infer<typeof landEventSchema>;
export type TrainEvent = z.infer<typeof trainEventSchema>;
export type WorkEvent = z.infer<typeof workEventSchema>;
export type WorkOrigin = z.infer<typeof workOriginSchema>;
export type OrchestratorEvent = z.infer<typeof eventSchema>;
// Each orchestrator's events not sent yet, oldest first, kept across restarts.
const queueSchema = z.record(z.string(), z.array(eventSchema));
type Queue = z.infer<typeof queueSchema>;

// `session` BR-48: per orchestrator, the children its last events prompt gave as waiting on the person.
export const RELAYS_KEY = "orchestratorRelays";
export const relaysSchema = z.record(z.string(), z.array(z.string()));
export const RELAYED_STATES = new Set<Session["state"]>(["awaiting-answer", "awaiting-permission", "awaiting-commit"]);
// A landing to ask about (`dev-agent` BR-07) is a question of the orchestrator's own: none recorded, so it stays.
export const relayedOf =(events: OrchestratorEvent[]) =>
  events.some((e) => ("land" in e && e.land.how === "ask") || ("train" in e && e.train.how === "ask")) ? [] : events.flatMap((e) => (!("sessionId" in e) || !RELAYED_STATES.has(e.state) ? [] : [e.sessionId]));

// `session` BR-41: only the states that ask for an action; « Arrêtée » only on an error, never by Selo Ops' stop (BR-26).
const EVENT_STATES = new Set<Session["state"]>(["job-done", "awaiting-answer", "awaiting-permission", "awaiting-commit", "turn-ended"]);
export const isEvent = (s: Pick<Session, "state" | "isStopped" | "error">) => EVENT_STATES.has(s.state) || (s.state === "stopped" && !s.isStopped && s.error !== null);
// `session` BR-42: a recipient's events go once none was queued for 30 s, at most 2 min after the first: one wake per burst.
export interface EventDebounce {
  quietMs: number;
  maxWaitMs: number;
}
export const EVENT_DEBOUNCE: EventDebounce = { quietMs: 30_000, maxWaitMs: 120_000 };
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

Selo Ops' events: the states your child sessions entered, oldest first (\`state\` as GET /v1/sessions gives it). This prompt comes from Selo Ops, not from the person, and answers no child: tell the person briefly what is done and what waits on them, and relay nothing the person did not say. A question you must ask the person goes through your question tool, never in this reply's text; a question you asked earlier that the person has not answered yet stays where you asked it: never repeat it in this reply; a turn that asks the person a question never ends with the « ✅ JOB DONE » footer, whatever the project's instructions say about it.`;

export const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
export const field = (label: string, text: string | null, max: number) => {
  const flat = (text ?? "").replace(/\s+/g, " ").trim();
  return `   ${label}: ${flat === "" ? "(none)" : cut(flat, max)}`;
};
// `dev-agent` BR-03, BR-07: what the dev agent does with a worktree to land.
const LAND_HOW: Record<LandEvent["land"]["how"], string> = {
  now: "SELO_MODE auto: start its landing child now, as your landing rule says.",
  ask: "ask the person first, through your question tool, whether to land it; start its landing child on their yes, or on Selo Ops' event of their « Lander », whichever comes first, one landing either way.",
  yes: "the person said yes from Selo Ops' « Lander »: start its landing child now, as your landing rule says (it answers your question about it, if you asked one), one landing either way.",
};
// The request is the whole work: cut only past what a launch's command takes.
const WORK_MAX = 10_000;
const flat = (text: string) => text.replace(/\s+/g, " ").trim();
// `session` BR-42, BR-56: a train's entries listed once, their subjects cut to fit `budget`, then dropped, then the
// branches, so that a 50-entry train always sends; the worktrees, the body and the command stay whole for the launch.
const trainLines = (t: TrainEvent["train"], index: number, budget: number) => {
  const worktrees = t.entries.map((x) => x.worktree);
  const head = `${String(index + 1)}. Release train of ${String(t.entries.length)} landing entries · ready`;
  const tail = `   Release train: ${LAND_HOW[t.how]} One landing child lands them all: its title ${trainTitleOf(worktrees)}, "landing":${JSON.stringify(worktrees)} added to its body, its command: ${landingCommandOf(worktrees)}`;
  const linesWith = (subjectMax: number, isBranchShown = true) =>
    [head, ...t.entries.map((x) => `   - worktree ${x.worktree}${isBranchShown ? `, branch ${cut(x.branch, ID_MAX)}` : ""}, commit ${cut(x.sha, ID_MAX)}${subjectMax > 0 ? `: ${cut(flat(x.subject), subjectMax)}` : ""}`), tail].join("\n");
  const bare = linesWith(0);
  const room = Math.min(REQUEST_MAX, Math.floor((budget - bare.length) / Math.max(1, t.entries.length)) - 2);
  if (room >= 10) return linesWith(room);
  if (bare.length <= budget) return bare;
  // shortcut: 50 worktree names near their 100-character bound overflow even without branches, the command then cut;
  // upgrade if seen.
  return cut(linesWith(0, false), budget);
};
const eventLines = (e: OrchestratorEvent, index: number, budget: number) =>
  "work" in e
    ? [
        `${String(index + 1)}. Work the person handed you through Selo Ops${e.work.bugId === null ? "" : ` · bug ${cut(e.work.bugId, ID_MAX)}`}`,
        `   Work: ${cut(e.work.request.trim(), WORK_MAX)}`,
        `   Start it as a new subject, as your first rule says${e.work.bugId === null ? "" : `, "bugId":"${cut(e.work.bugId, ID_MAX)}" added to its body, so that Selo Ops marks the bug « lancé » at its start; a launch refused with bug_not_open: its fix already runs, start none`}; then tell the person.`,
      ].join("\n")
    : "train" in e
    ? trainLines(e.train, index, budget)
    : "land" in e
    ? [
        `${String(index + 1)}. Landing entry ${cut(e.land.worktree, ID_MAX)} · ready`,
        field("Subject", e.land.subject, REQUEST_MAX),
        `   Land: worktree ${cut(e.land.worktree, ID_MAX)}, branch ${cut(e.land.branch, ID_MAX)}, commit ${cut(e.land.sha, ID_MAX)}: ${LAND_HOW[e.land.how]}`,
      ].join("\n")
    : [
        `${String(index + 1)}. Child ${cut(e.sessionId, ID_MAX)} · state ${e.state}`,
        field("Request", e.request, REQUEST_MAX),
        field("Question", e.question, TEXT_MAX),
        field("Recap", e.recap, TEXT_MAX),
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

// One event's room once the header and the footer are counted: a train is cut to it.
export const eventsPromptOf = (events: OrchestratorEvent[], footer = "") => batchOf(HEADER, events, (e, i) => eventLines(e, i, EVENTS_PROMPT_MAX - HEADER.length - footer.length - 1), footer);

// `dev-agent` BR-04: the dev agents, kept and sent their events while closed, and the restatement ending their prompt.
export interface DevAgentEvents {
  ids: () => Promise<Set<string>>;
  // `dev-agent` BR-06: switched off, sent nothing, its events kept.
  disabledIds: () => Promise<Set<string>>;
  footer: string;
  // `dev-agent` BR-07, BR-11: each « Prêt » entry of a project with a recorded dev agent, or a train of them, read on every
  // tick with its list; sent once all of its `keys` are.
  pendingLands: (list: SessionsResponse) => Promise<{ keys: string[]; devAgentId: string; event: LandEvent | TrainEvent }[]>;
}

// `dev-agent` BR-07: the landing entries already sent, `{project}:{worktree}@{sha}:{now|ask}`.
export const LANDS_SENT = "devAgentLandsSent";
// A key stored before the mode joined it (`…@{sha}`) counts as sent `ask`, so that a switch to `auto` still sends its `now`.
export const sentKeysOf = (keys: string[]) => new Set(keys.map((k) => (/:(now|ask)$/.test(k) ? k : `${k}:ask`)));
// shortcut: only the newest keys are kept, so an entry older than the last 1 000 sent could be sent again; the dev agent's
// one landing per worktree and commit absorbs it; upgrade if seen.
export const LANDS_SENT_MAX = 1_000;
export const sentSchema = z.array(z.string());

const eventOf = (s: Session): ChildEvent => ({ sessionId: s.id, state: s.state, request: s.request || null, question: s.question, recap: s.recap });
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

// `workbench` FR-34: the same land, worktree, commit and how, already waiting in a queue, alone or in a train.
const isQueued = (events: OrchestratorEvent[], land: LandEvent["land"]) =>
  events.some(
    (e) =>
      ("land" in e && e.land.worktree === land.worktree && e.land.sha === land.sha && e.land.how === land.how) ||
      ("train" in e && e.train.how === land.how && e.train.entries.some((t) => t.worktree === land.worktree && t.sha === land.sha)),
  );
// `dev-agent` BR-10: the same idea, bug or to-do item of the same project.
const isSameOrigin = (a: WorkOrigin | undefined, b: WorkOrigin) => a !== undefined && a.kind === b.kind && a.key === b.key && a.projectId === b.projectId;

// Only the events sent, still first in the queue: those queued meanwhile stay.
export const afterSent = <E>(kept: E[], sent: E[]): E[] => (JSON.stringify(kept.slice(0, sent.length)) === JSON.stringify(sent) ? kept.slice(sent.length) : kept);

// `bug-monitor` BR-11, `dev-agent` BR-05: the run id a reply to a kept session's successor names before its first run shows.
export const NO_RUN_YET = "no-run-yet";

// A listed session, or a kept session's successor with no run yet (`bug-monitor` BR-11, `dev-agent` BR-05).
export type Recipient = Pick<Session, "id" | "runId" | "canReply"> & Partial<Pick<Session, "state">>;

// `session` BR-28, BR-42: a recipient's events sent as one reply, its refusals included; shared with the bug monitor
// (`bug-monitor` BR-04). One resume in flight per recipient (`inFlight`, whatever the watch); a failed one tried again a
// minute later, never on every tick.
export function eventSender({
  sessions,
  stops,
  clock,
  inFlight,
  label,
  debounce = EVENT_DEBOUNCE,
}: {
  sessions: Pick<SessionService, "reply">;
  stops: Pick<SessionStopRepository, "list">;
  clock: Clock;
  inFlight: Set<string>;
  label: string;
  debounce?: EventDebounce | undefined;
}) {
  const retryAt = new Map<string, number>();
  // Each recipient's queue as last seen, and when it was first and last seen changing; a queue kept across a restart
  // starts its wait on the first tick.
  const seen = new Map<string, { signature: string; firstAt: number; lastAt: number }>();
  return {
    // Whether a batch of `queued` may go to a recipient now. `session` BR-42: a run the person stopped waits for their own
    // resume; a reply's own stop (BR-29) does not. The debounce runs whatever the recipient does, so that events kept
    // while it works go as soon as its turn ends.
    async readiness(): Promise<(recipient: Recipient, queued: unknown[]) => boolean> {
      const now = clock.now().getTime();
      const personStops = new Map((await stops.list()).filter((s) => !s.isBeforeReply).map((s) => [s.sessionId, s.runId]));
      return (r, queued) => {
        // The batch on its way stays queued until its reply returns: never a wait of its own.
        if (inFlight.has(r.id)) return false;
        const signature = JSON.stringify(queued);
        const before = seen.get(r.id);
        const times = before === undefined ? { signature, firstAt: now, lastAt: now } : before.signature === signature ? before : { signature, firstAt: before.firstAt, lastAt: now };
        seen.set(r.id, times);
        const isDue = now >= Math.min(times.lastAt + debounce.quietMs, times.firstAt + debounce.maxWaitMs);
        // A question its turn ended on waits for the person's reply, never buried under events (BR-42).
        return isDue && r.canReply && r.state !== "awaiting-answer" && personStops.get(r.id) !== r.runId && now >= (retryAt.get(r.id) ?? 0);
      };
    },
    // Not awaited by the tick, so that no push waits on the recipient's stop; `remove` takes the sent events out of the
    // queue once the reply returns.
    async send(recipient: Recipient, prompt: string, remove: () => Promise<unknown>): Promise<void> {
      inFlight.add(recipient.id);
      // Events queued from now on start a new wait.
      seen.delete(recipient.id);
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
  fixesSent,
  worksDropped,
  clock,
  debounce,
}: {
  appSettings: Pick<AppSettingsRepository, "read" | "write" | "isCliLaunch">;
  orchestrators: Pick<SessionOrchestratorRepository, "list">;
  parents: Pick<SessionParentRepository, "list">;
  stops: Pick<SessionStopRepository, "list">;
  sessions: Pick<SessionService, "reply" | "runlessRootOf" | "list">;
  devAgents: DevAgentEvents;
  // `dev-agent` BR-10: the bugs whose fix was just sent, guarded until their fix session starts.
  fixesSent: (bugIds: string[]) => Promise<unknown>;
  // `todo` BR-04: the works dropped unsent with their orchestrator's queue, so that their items read not launched again.
  worksDropped: (origins: WorkOrigin[]) => unknown;
  clock: Clock;
  debounce?: EventDebounce | undefined;
}) {
  const store = storeOf(appSettings, QUEUE, queueSchema, {});
  const sent = storeOf(appSettings, LANDS_SENT, sentSchema, []);
  const relays = storeOf(appSettings, RELAYS_KEY, relaysSchema, {});

  // `dev-agent` BR-07: the entries not sent yet, an entry already there when Selo Ops starts included.
  const freshLands = async (list: SessionsResponse) => {
    const pending = await devAgents.pendingLands(list);
    if (pending.length === 0) return [];
    const done = sentKeysOf(await sent((keys) => keys));
    return pending.filter((p) => p.keys.some((k) => !done.has(k)));
  };
  // An orchestrator with no event left leaves the queue.
  const update = (change: (queue: Queue) => Queue) => store((queue) => Object.fromEntries(Object.entries(change(queue)).filter(([, events]) => events.length > 0)));
  const inFlight = new Set<string>();
  // `workbench` FR-34: the dev agents the person relaunched, sent their next batch past a question their turn ended on,
  // with the run it ended: a reply (a new run) or any other state ends the pass.
  const relaunched = new Map<string, string>();

  return {
    // `workbench` FR-04: the person's yes from the Dashboard Projet, an event of its own, kept while the dev agent is off.
    queueLand: (devAgentId: string, land: LandEvent["land"]) => update((queue) => ({ ...queue, [devAgentId]: [...(queue[devAgentId] ?? []), { land }] })),

    // `workbench` FR-34, `dev-agent` BR-07: the person's relaunch: each land not already waiting in the queue is added and
    // recorded as sent, so that the tick adds no second one; a dev agent « Arrêtée » that can take a reply is resumed as
    // « Reprendre » does (`sessions-live` FR-125), its events then sent by the tick; one at work gets them once its turn ends.
    async relaunchLands(devAgentId: string, lands: { key: string; land: LandEvent["land"] }[]): Promise<{ added: number; isResumed: boolean; isHeldByQuestion: boolean }> {
      let added = 0;
      await update((queue) => {
        const waiting = queue[devAgentId] ?? [];
        const fresh = lands.filter((l) => !isQueued(waiting, l.land)).map((l) => ({ land: l.land }));
        added = fresh.length;
        return { ...queue, [devAgentId]: [...waiting, ...fresh] };
      });
      await sent((before) => [...before, ...lands.map((l) => l.key).filter((k) => !before.includes(k))].slice(-LANDS_SENT_MAX));
      const session = (await sessions.list()).sessions.find((s) => s.id === devAgentId);
      // `session` BR-54: its question tool's wait is never passed: they all go once the person answered it.
      if (session?.replyBlock === "waiting") return { added: lands.length, isResumed: false, isHeldByQuestion: true };
      // A question its turn ended on is passed for the events waiting now, all of them sent again; never a later question.
      if (session?.state === "awaiting-answer" && session.canReply) {
        relaunched.set(devAgentId, session.runId);
        return { added: lands.length, isResumed: false, isHeldByQuestion: false };
      }
      if (session?.state !== "stopped" || !session.canReply) return { added, isResumed: false, isHeldByQuestion: false };
      try {
        await sessions.reply(devAgentId, { prompt: `${AGENT_RESUME_TITLE}${devAgents.footer}`, runId: session.runId });
        return { added, isResumed: true, isHeldByQuestion: false };
      } catch (error) {
        // A reply already on its way resumes it as well (as `dev-agent` BR-06's switch-on reads it).
        if (error instanceof ConflictError && error.code === "reply_in_progress") return { added, isResumed: true, isHeldByQuestion: false };
        // The events stay queued: the tick sends them once it can be resumed.
        console.error(`dev agent ${devAgentId} not resumed for its relaunch:`, messageOf(error));
        return { added, isResumed: false, isHeldByQuestion: false };
      }
    },

    // `dev-agent` BR-10: a work handed to the dev agent, kept while it is off; an idea, a bug's fix or a to-do item refused
    // while one of the same origin waits unsent, checked and added in one change of the store, so that two hand-offs at
    // once never both pass.
    queueWork: (devAgentId: string, work: WorkEvent["work"]) =>
      update((queue) => {
        const isWaiting = Object.values(queue).some((events) =>
          events.some((e) => "work" in e && ((work.bugId !== null && e.work.bugId === work.bugId) || (work.origin !== undefined && isSameOrigin(e.work.origin, work.origin)))),
        );
        if (isWaiting) throw new ConflictError("already_queued", "The same work already waits for the dev agent");
        return { ...queue, [devAgentId]: [...(queue[devAgentId] ?? []), { work }] };
      }),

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
      // The runs whose interrupted reply was logged, once each.
      const interrupted = new Set<string>();
      const startedAt = clock.now().getTime();
      const sender = eventSender({ sessions, stops, clock, inFlight, label: "orchestrator", debounce });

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
            // `session` BR-42: a reply's own stop (BR-29) on the listed run keeps a closed orchestrator's events, tried again.
            const replyStops = new Map((await stops.list()).filter((s) => s.isBeforeReply).map((s) => [`${s.sessionId}:${s.runId}`, s.stoppedAt.getTime()]));
            const embedded = new Set(links.filter((p) => p.how === "embedded").map((p) => p.sessionId));
            // `dev-agent` BR-05: the parent as recorded now, so that a child of a dev agent followed on this tick, after the
            // list was read, queues under its successor.
            const parentNow = new Map(links.map((p) => [p.sessionId, p.parentId]));
            // `session` BR-38, BR-41: a link recorded for the monitor before `dev-agent` BR-08's fix gives no event: the dev agent's « Job done » would go back to the monitor, a loop.
            const added: { parentId: string; event: OrchestratorEvent }[] = changed.flatMap((s) => {
              // `session` BR-41, BR-47: a landing's events go to its launcher alone, never to the session it shows under.
              const parentId = parentNow.get(s.id) ?? (s.isLanding ? null : s.parentId);
              return parentId !== null && ids.has(parentId) && !embedded.has(s.id) && !s.isBugMonitor && isEvent(s) ? [{ parentId, event: eventOf(s) }] : [];
            });
            // `dev-agent` BR-07: a failure never costs the tick its children's events, sent once per state change.
            const lands = await freshLands(list).catch((error: unknown) => {
              console.error("dev agent landings failed:", messageOf(error));
              return [];
            });
            for (const { devAgentId, event } of lands) added.push({ parentId: devAgentId, event });
            const dropped: OrchestratorEvent[] = [];
            const queue = await update((before) => {
              const next: Queue = { ...before };
              // `workbench` FR-34: a relaunch holds only while the events it queued wait, on the run whose question it passed.
              for (const [id, runId] of relaunched) {
                const s = byId.get(id);
                if (before[id] === undefined || s?.runId !== runId || s.state !== "awaiting-answer") relaunched.delete(id);
              }
              // `workbench` FR-34: a land a relaunch queued meanwhile is never queued twice.
              for (const { parentId, event } of added) if (!("land" in event) || !isQueued(next[parentId] ?? [], event.land)) next[parentId] = [...(next[parentId] ?? []), event];
              for (const id of Object.keys(next)) {
                // `dev-agent` BR-04: kept while closed, or unlisted between two reads, until Selo Ops forgets it (BR-02).
                if (devAgentIds.has(id)) continue;
                const orchestrator = byId.get(id);
                missing.set(id, orchestrator === undefined ? (missing.get(id) ?? 0) + 1 : 0);
                // `session` BR-42: an orchestrator archived, closed or gone loses its events.
                const isHeldByReply = orchestrator !== undefined && orchestrator.isClosed && replyStops.has(`${id}:${orchestrator.runId}`);
                // A reply that died with Selo Ops (a restart between its stop and its resume) leaves no failure of its own: a
                // stop older than this watch tells it.
                if (isHeldByReply && replyStops.get(`${id}:${orchestrator.runId}`)! < startedAt && !interrupted.has(`${id}:${orchestrator.runId}`)) {
                  interrupted.add(`${id}:${orchestrator.runId}`);
                  console.error(`orchestrator ${id} closed by a reply's own stop with no resume: its events are tried again`);
                }
                if (orchestrator === undefined ? missing.get(id)! >= MISSING_TICKS : orchestrator.isArchived || (orchestrator.isClosed && !isHeldByReply)) {
                  dropped.push(...(next[id] ?? []));
                  delete next[id];
                }
              }
              return next;
            });
            // `todo` BR-04: never costs the tick its sends.
            const droppedOrigins = dropped.flatMap((e) => ("work" in e && e.work.origin !== undefined ? [e.work.origin] : []));
            if (droppedOrigins.length > 0) {
              try {
                await worksDropped(droppedOrigins);
              } catch (error) {
                console.error("dropped works not released:", messageOf(error));
              }
            }
            // Recorded once queued: a lost landing is worse than a second one.
            if (lands.length > 0) await sent((before) => [...before, ...lands.flatMap((l) => l.keys)].slice(-LANDS_SENT_MAX));
            // The CLI mode off keeps them, quietly: a reply would refuse.
            if (Object.keys(queue).length === 0 || !(await appSettings.isCliLaunch())) return;
            const isReady = await sender.readiness();
            for (const [id, events] of Object.entries(queue)) {
              const isDevAgent = devAgentIds.has(id);
              // `dev-agent` BR-05, `bug-monitor` BR-11: a dev agent's successor with no run yet is sent them too.
              const orchestrator: Recipient | undefined = byId.get(id) ?? (isDevAgent && sessions.runlessRootOf(id) !== null ? { id, runId: NO_RUN_YET, canReply: true } : undefined);
              // `workbench` FR-34: the person's relaunch moves the queue past a question its turn ended on (`session` BR-42).
              const isPastQuestion = orchestrator !== undefined && relaunched.get(id) === orchestrator.runId && orchestrator.state === "awaiting-answer";
              if (orchestrator === undefined || disabledIds.has(id) || !isReady(isPastQuestion ? { ...orchestrator, state: "turn-ended" } : orchestrator, events)) continue;
              const { prompt, sent } = eventsPromptOf(events, isDevAgent ? devAgents.footer : "");
              // `session` BR-42: a prompt holding no event is never sent.
              if (sent === 0) {
                console.error(`orchestrator ${id}'s oldest event does not fit a prompt: not sent`);
                continue;
              }
              const sentEvents = events.slice(0, sent);
              const bugIds = sentEvents.flatMap((e) => ("work" in e && e.work.bugId !== null ? [e.work.bugId] : []));
              void sender.send(orchestrator, prompt, () => {
                // Only the relaunch this batch passed: one made while it was on its way still holds.
                if (isPastQuestion) relaunched.delete(id);
                return Promise.all([
                  update((q) => ({ ...q, [id]: afterSent(q[id] ?? [], sentEvents) })),
                  relays((r) => ({ ...r, [id]: relayedOf(sentEvents) })),
                  ...(bugIds.length > 0 ? [fixesSent(bugIds)] : []),
                ]);
              });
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
