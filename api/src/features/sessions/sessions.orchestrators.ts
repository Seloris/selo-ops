import { createHash } from "node:crypto";
import { z } from "zod";
import type { Clock } from "../../shared/clock.js";
import { AppError, ConflictError } from "../../shared/errors.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import { turnCutsOf, type SessionOrchestratorRepository, type SessionParentRepository, type SessionStopRepository } from "./sessions.repository.js";
import { devLaunchSchema, isLive, sessionStateSchema, type DevLaunch, type Session, type SessionsResponse } from "./sessions.schema.js";
import { waitsForReset } from "./sessions.attention.js";
import { nextTurn } from "./sessions.export.js";
import type { SessionService } from "./sessions.service.js";
import { doTouchesMeet, isKnownTouch, type SheetReader } from "./sessions.sheets.js";

// `session` BR-41, BR-42: an orchestrator's children's states, queued on the watch's tick and sent to it as one reply.

const QUEUE = "orchestratorEvents";
const childEventSchema = z.object({
  sessionId: z.string(),
  state: sessionStateSchema,
  request: z.string().nullable(),
  question: z.string().nullable(),
  recap: z.string().nullable(),
  // BR-41: what the orchestrator would otherwise read itself; absent in a queue stored before.
  runId: z.string().optional(),
  commits: z.array(z.string()).optional(),
  nextAction: z.string().nullable().optional(),
  // `held`: « Prêt » but « Retenu » by its review (`project` BR-20).
  // `test`: « Prêt » but waiting for its test, or under it (BR-56).
  landing: z.enum(["ready", "held", "test", "failed"]).nullable().optional(),
  mergeQueue: z.number().int().optional(),
  // `dev-agent` BR-17: the « Prêt » entry's worktree, which its merge tools take.
  worktree: z.string().optional(),
  // BR-71: the works it chained after this child, sent with its end.
  chained: z.array(z.string()).optional(),
  // BR-78: why Selo Ops could not start the held launch it gives back in `chained`.
  refusal: z.string().optional(),
  // BR-78: its start timed out, or Selo Ops stopped during it: a session may do that work already.
  isMaybeStarted: z.boolean().optional(),
});
// `dev-agent` BR-10: a work the person handed it (an idea, a bug's fix), to start as a new child.
const workEventSchema = z.object({
  // `ticket` BR-06: absent in a queue stored before tickets.
  // `ticket` BR-14: the ids of a ticket's files, whose references end the request.
  // `dev-agent` BR-14: the project a work was handed on from, which holds its ticket.
  work: z.object({ request: z.string(), bugId: z.string().nullable(), ticketId: z.number().int().nullable().optional(), attachments: z.array(z.string()).optional(), launch: devLaunchSchema.optional(), originProjectId: z.string().optional(), folder: z.string().optional() }),
});
// A child event stored with an old `landing` key still parses: that key is dropped.
const eventSchema = z.union([workEventSchema, childEventSchema]);
export type ChildEvent = z.infer<typeof childEventSchema>;
export type WorkEvent = z.infer<typeof workEventSchema>;
export type OrchestratorEvent = z.infer<typeof eventSchema>;
// A land or train event a dev agent was once sent (`dev-agent` BR-03: it never lands now), or a hand-over, now in its first
// request (BR-15), still in a stored queue.
const isRetiredEvent = (e: unknown) => typeof e === "object" && e !== null && ("land" in e || "train" in e || "handover" in e);
// Each orchestrator's events not sent yet, oldest first, kept across restarts; a stored retired event is dropped, never
// sent, the others kept.
const queueSchema = z.record(z.string(), z.preprocess((events) => (Array.isArray(events) ? events.filter((e) => !isRetiredEvent(e)) : events), z.array(eventSchema)));
type Queue = z.infer<typeof queueSchema>;

// `session` BR-71: per orchestrator, the works it chained after a child, oldest first.
const CHAINS = "orchestratorChains";
// BR-78: `touches` marks a launch held behind a session holding one of its spec sheets, started by Selo Ops once that one
// holds none; `isFree`: it holds none any more, the launch waiting for what else forbids its start.
// `startingAt`: its start is under way; found again once Selo Ops restarted, whether it started is unknown.
// BR-81: `at`, when it was held; absent in a store written before.
const chainSchema = z.object({ afterSessionId: z.string(), work: z.string(), touches: z.array(z.string()).optional(), at: z.string().optional(), isFree: z.boolean().optional(), startingAt: z.string().optional() });
const chainsSchema = z.record(z.string(), z.array(chainSchema));
export type HeldWork = z.infer<typeof chainSchema>;
// BR-81: a held work's id, read from what it holds, so that an entry stored before ids still has one, the same on each read.
export const heldIdOf = (c: HeldWork) => createHash("sha256").update(`${c.afterSessionId}\n${c.work}\n${c.at ?? ""}`).digest("hex").slice(0, 16);
const CHAINS_MAX = 20;
// BR-78: a held launch's arguments, as `launch_child` takes them; null for a chained work in the orchestrator's own words.
export function heldArgsOf(work: string): Record<string, unknown> | null {
  try {
    return JSON.parse(work.replace(/^launch_child /, "")) as Record<string, unknown>;
  } catch {
    return null;
  }
}
// `ticket` BR-15: the ticket a held launch works on, in the project holding it; null for one naming no ticket, or a launch
// chained after a child (BR-71), which declares no sheet of its own.
function heldTicketOf(work: string): { projectId: string; ticketId: number } | null {
  const args = heldArgsOf(work);
  const projectId = args?.ticketProjectId ?? args?.projectId;
  return typeof args?.ticketId === "number" && typeof projectId === "string" && Array.isArray(args.touches) && args.touches.length > 0 ? { projectId, ticketId: args.ticketId } : null;
}
const isOfTicket = (work: string, projectId: string, ticketIds: number[]) => {
  const ticket = heldTicketOf(work);
  return ticket !== null && ticket.projectId === projectId && ticketIds.includes(ticket.ticketId);
};
// `ticket` BR-15: the works given back and sent to their orchestrator, with when, until it launches them again; each kept
// RELEASED_MS (a ticket's STALL_MS), past which its ticket stalls.
const RELEASED = "orchestratorReleased";
const releasedSchema = z.array(z.object({ work: z.string(), at: z.string() }));
const RELEASED_MS = 10 * 60_000;
// A ticket's held launch: `behind`, the session it waits on, null once that one holds its sheets no more; `orchestratorId`,
// the one it is held for, null once sent to it; `at`, when it was held or sent, null when unknown; `isGivenBack`: its start
// refused, it waits for that orchestrator, no longer for Selo Ops.
export interface HeldLaunch {
  projectId: string;
  ticketId: number;
  behind: string | null;
  orchestratorId: string | null;
  at: string | null;
  isGivenBack: boolean;
}
// `session` BR-78: the spec sheets each session launched with `touches` declared, by session id; `registered`, its worktree's
// last landing entry seen (its commit) and the run it was on then.
const TOUCHES = "sessionTouches";
const touchesSchema = z.record(z.string(), z.object({ projectId: z.string(), touches: z.array(z.string()), registered: z.object({ sha: z.string(), runId: z.string() }).optional() }));
type Touched = z.infer<typeof touchesSchema>[string];
type Holder = Pick<Session, "isArchived" | "state" | "landingEntry" | "runId">;
// An entry not seen yet (a new commit) was registered by the run it is seen on.
const registeredOf = (s: Holder, registered: Touched["registered"]) => (s.landingEntry !== null && s.landingEntry.sha !== registered?.sha ? { sha: s.landingEntry.sha, runId: s.runId } : registered);
// BR-78: a session holds its sheets while open, until its work is registered in « File de merge » (« Prêt » or « Échec »),
// and again while a later run works on it (BR-92) or waits on the person, until that run's turn ends or it registers again.
export const holdsSheets = (s: Holder, registered?: Touched["registered"]) => {
  if (s.isArchived || s.state === "job-done" || s.state === "stopped") return false;
  const known = registeredOf(s, registered);
  return known === undefined || (known.runId !== s.runId && s.state !== "turn-ended");
};
// BR-78: what forbids any start for now: the launch stays held, never given back for it.
const START_HOLDS = new Set(["quota_near", "cli_launch_off", "checkout_under_test"]);
// `session` BR-41: the children's runs and states already queued once (`sessionId runId state`), the latest 500.
const DELIVERED = "orchestratorEventsDelivered";
const deliveredSchema = z.array(z.string());
const DELIVERED_MAX = 500;
const ONCE_STATES = new Set<Session["state"]>(["job-done", "turn-ended", "stopped"]);
// `dev-agent` BR-15: the context past which an idle dev agent hands over to a successor (`session` BR-45's size).
export const ROTATION_TOKENS = 300_000;
// `dev-agent` BR-15: in a compaction window the person set (`session` BR-52), the share of it that stays under Claude Code's own
// compaction, never so low that a fresh dev agent (60k to 85k) has no room: a smaller window is left to that compaction. The
// 200k deduced from a model is no window known: such a session goes well past it.
const ROTATION_SHARE = 0.75;
const ROTATION_TOKENS_MIN = 150_000;
export const rotationTokensOf = (window: number | null) => (window === null ? ROTATION_TOKENS : Math.min(ROTATION_TOKENS, Math.max(ROTATION_TOKENS_MIN, window * ROTATION_SHARE)));
// `dev-agent` BR-15: and only once it has said and done nothing for that long, the person's exchange with it over.
const ROTATION_IDLE_MS = 30 * 60_000;

// `session` BR-48: per orchestrator, the children its last events prompt gave as waiting on the person.
export const RELAYS_KEY = "orchestratorRelays";
export const relaysSchema = z.record(z.string(), z.array(z.string()));
export const RELAYED_STATES = new Set<Session["state"]>(["awaiting-answer", "awaiting-permission", "awaiting-commit"]);
export const relayedOf = (events: OrchestratorEvent[]) => events.flatMap((e) => (!("sessionId" in e) || !RELAYED_STATES.has(e.state) ? [] : [e.sessionId]));
// `session` BR-41: a child waiting on the person, which Selo Ops shows them itself: it wakes no dev agent, unless it gives a
// work back (BR-71, BR-78).
const isWaitEvent = (e: OrchestratorEvent): e is ChildEvent => "sessionId" in e && RELAYED_STATES.has(e.state) && (e.chained ?? []).length === 0;
export const wakingOf = (events: OrchestratorEvent[], isDevAgent: boolean) => (isDevAgent ? events.filter((e) => !isWaitEvent(e)) : events);
// Kept for the next event that wakes it only while the child still waits so, its latest wait alone.
export const withoutPastWaits = (events: OrchestratorEvent[], byId: ReadonlyMap<string, Pick<Session, "state" | "runId" | "isArchived">>) =>
  events.filter((e, i) => {
    if (!isWaitEvent(e)) return true;
    const child = byId.get(e.sessionId);
    const isLatest = !events.slice(i + 1).some((later) => "sessionId" in later && later.sessionId === e.sessionId);
    return isLatest && child !== undefined && !child.isArchived && child.state === e.state && (e.runId === undefined || child.runId === e.runId);
  });
// `session` BR-48: the orchestrator's descendants, at any depth, open and waiting on the person, so that a question a child
// relayed from its own child counts too.
export function waitingDescendantsOf(id: string, sessions: Pick<Session, "id" | "state" | "isClosed" | "isArchived" | "pendingWork">[], parentOf: (sessionId: string) => string | null): string[] {
  const found = new Set<string>([id]);
  let size = 0;
  // Each pass adds the children of those found; a loop of links adds nothing new and ends it.
  while (found.size > size) {
    size = found.size;
    for (const s of sessions) {
      const parentId = parentOf(s.id);
      if (parentId !== null && found.has(parentId)) found.add(s.id);
    }
  }
  return sessions.filter((s) => s.id !== id && found.has(s.id) && isLive(s) && RELAYED_STATES.has(s.state)).map((s) => s.id);
}

// `session` BR-41: only the states that ask for an action; « Arrêtée » only on an error, never by Selo Ops' stop (BR-26).
const EVENT_STATES = new Set<Session["state"]>(["job-done", "awaiting-answer", "awaiting-permission", "awaiting-commit", "turn-ended"]);
export const isEvent = (s: Pick<Session, "state" | "isStopped" | "error">) => EVENT_STATES.has(s.state) || (s.state === "stopped" && !s.isStopped && s.error !== null);
// `session` BR-41: a child's end that the orchestrator acts on: its « Job done » or a failure, which carry its chained works.
const isEnd = (s: Pick<Session, "state" | "isStopped" | "error">) => s.state === "job-done" || (s.state === "stopped" && !s.isStopped && s.error !== null);
// `session` BR-71: a child stopped by Selo Ops or the person, which no end follows.
const isStoppedBySeloOps = (s: Pick<Session, "state" | "isStopped">) => s.state === "stopped" && s.isStopped;
// `session` BR-41: an event that asks nothing of the orchestrator wakes it not: a turn ended with no question nor recap, and
// a « Job done » with no question, no next step and no work chained after it, which Selo Ops shows the person itself.
export const isWakeEvent = (s: Pick<Session, "state" | "isStopped" | "error" | "question" | "recap" | "nextAction">, hasChain: boolean) =>
  isEvent(s) && !(s.state === "turn-ended" && !s.question && !s.recap) && !(s.state === "job-done" && !s.question && !s.nextAction && !hasChain);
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

// `dev-agent` BR-06: how often a reset looks whether what was on its way to the dev agent went, how many times (a stop, its
// process's end and a resume at most), then how many times whether its prompt shows in the session.
export interface SettlePoll {
  intervalMs: number;
  sends: number;
  shown: number;
}
const SETTLE_POLL: SettlePoll = { intervalMs: 250, sends: 360, shown: 60 };

// The prompt is one argument of `claude`, as a launch's command: the same bound, well under Windows' command line.
export const EVENTS_PROMPT_MAX = 20_000;
// `session` BR-10: a run whose request opens with it never gives the orchestrator's row its request; its runs list still shows it.
export const EVENTS_TITLE = "Selo Ops : du nouveau dans tes sessions enfants";
// `bug-monitor` BR-12, `dev-agent` BR-06: the prompt resuming an agent switched on again, never its request (`session` BR-10).
export const AGENT_RESUME_TITLE = "Selo Ops : agent réactivé";
// `session` BR-60: the prompt waking a kept agent whose Selo Ops' API address changed, never its request (BR-10).
export const API_URL_TITLE = "Selo Ops : adresse de l'API changée";
// `session` BR-116: the prompt resuming a session the usage limit stopped, never its request (BR-10).
export const QUOTA_RESUME_TITLE = "Selo Ops : quota réinitialisé";
// `session` BR-118: the prompt giving a session its turn on the app's one instance, never its request (BR-10).
export const INSTANCE_TURN_TITLE = "Selo Ops : ton tour sur l'instance de l'app";
// `session` BR-60: in every prompt Selo Ops sends a kept agent, since Selo Ops may have moved port since its launch.
export const apiUrlLineOf = (apiUrl: string) =>
  `Selo Ops' API is now at ${apiUrl}: use this address for every call to Selo Ops' API, in place of any other address your launch prompt or your earlier turns gave for it.`;
// `session` BR-69: the last line of every prompt Selo Ops sends a kept agent after its launch, since a compaction may drop
// the launch prompt's language rule.
export const ANSWER_IN_FRENCH = "\n\nAnswer the person in French.";
export const apiUrlPromptOf = (apiUrl: string) => `${API_URL_TITLE}\n\n${apiUrlLineOf(apiUrl)} This prompt comes from Selo Ops, not from the person: reply in one short line.${ANSWER_IN_FRENCH}`;
// `session` BR-60: per dev agent, the API address Selo Ops last gave it.
const API_URLS = "devAgentApiUrls";
const apiUrlsSchema = z.record(z.string(), z.string());
// Cut so that the header and one event always fit: a batch always sends its oldest event.
const ID_MAX = 200;
const FOLDER_MAX = 1_000;
const REQUEST_MAX = 300;
const TEXT_MAX = 1_500;
const HEADER = `${EVENTS_TITLE}

Selo Ops' events: the states your child sessions entered, oldest first (\`state\` as list_children gives it), each with what Selo Ops knows of the child (its question, recap, commits, next step, landing): never read the child's conversation for it. A child's « Job done » that asks nothing of you is shown to the person by Selo Ops and never sent to you. This prompt comes from Selo Ops, not from the person, and answers no child: tell the person briefly what is done and what waits on them, and relay nothing the person did not say. A question you must ask the person goes through your question tool, never in this reply's text; a question you asked earlier that the person has not answered yet stays where you asked it: never repeat it in this reply; a turn that asks the person a question never ends with the « ✅ JOB DONE » footer, whatever the project's instructions say about it.`;

export const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
export const field = (label: string, text: string | null, max: number) => {
  const flat = (text ?? "").replace(/\s+/g, " ").trim();
  return `   ${label}: ${flat === "" ? "(none)" : cut(flat, max)}`;
};
// The request is the whole work: cut only past what a launch's command takes.
const WORK_MAX = 10_000;
// `dev-agent` BR-12: the person's launch choices, in pilot's order of options, in place of the dev agent's own; null when none.
function launchLineOf(launch: DevLaunch | undefined): string | null {
  if (launch === undefined) return null;
  const options = [launch.mockup && "--mockup", launch.lane && `--${launch.lane}`, launch.singleCommit && "--single-commit", launch.noBrowser && "--no-browser"].filter((o) => typeof o === "string");
  const parts = [
    ...(options.length === 0 ? [] : [`the options ${options.join(" ")}, in that order${launch.checkout ? "" : " before --worktree"}`]),
    ...(launch.checkout ? ["no --worktree: its command drops --worktree and it starts in the project's checkout (its `root` as {folder}), so that it works directly on the base branch, with no landing entry to wait for"] : []),
    ...(launch.grill
      ? [
          "--questions business in place of --questions none, last in its command, never both: {work} is then the request as the person wrote it, whole, with its context and its references, and you decide none of the business points it leaves open (whatever your rules say of a work stated with its decisions), so that pilot's grill asks the person; those questions are asked in the child's own session through its question tool, and you answer none of them in the person's place",
        ]
      : []),
    ...(launch.model === undefined ? [] : [`"model":${JSON.stringify(launch.model)} added to launch_child's arguments`]),
    ...(launch.effort === undefined ? [] : [`"effort":${JSON.stringify(launch.effort)} added to launch_child's arguments`]),
  ];
  return parts.length === 0 ? null : `Launch choices the person made, in place of your own: ${parts.join("; ")}. Choose the rest as your first rule says.`;
}
const launchLines = (launch: DevLaunch | undefined) => {
  const line = launchLineOf(launch);
  return line === null ? [] : [`   ${line}`];
};
// BR-41: the child's extras, each only when known.
const extraLines = (e: ChildEvent) => [
  ...(e.commits === undefined || e.commits.length === 0 ? [] : [field("Commits", e.commits.join(" · "), TEXT_MAX)]),
  ...(e.nextAction ? [field("Next step", e.nextAction, TEXT_MAX)] : []),
  ...(e.landing === "ready" ? [`   Landing: registered in « File de merge »${e.worktree === undefined ? "" : ` as worktree ${cut(e.worktree, ID_MAX)}`}, ${String(e.mergeQueue ?? 1)} work(s) waiting there`] : e.landing === "held" ? [`   Landing: registered in « File de merge »${e.worktree === undefined ? "" : ` as worktree ${cut(e.worktree, ID_MAX)}`}, « Retenu » until the person validates its review in Selo Ops: never land it`] : e.landing === "test" ? [`   Landing: registered in « File de test »${e.worktree === undefined ? "" : ` as worktree ${cut(e.worktree, ID_MAX)}`}, it waits for the person's own test: never land it`] : e.landing === "failed" ? ["   Landing: its landing failed"] : []),
  // BR-78: a held launch's arguments must reach the orchestrator whole.
  ...(e.chained ?? []).map((w) => `   ${e.refusal === undefined ? "Chained after this child, launch it now as your first rule says" : `Held behind this session, its start ${e.isMaybeStarted === true ? "cut short" : "refused"} (${cut(e.refusal.replace(/\s+/g, " ").trim(), REQUEST_MAX)})${e.isMaybeStarted === true ? ", so its session may be running: check the project's sessions for this work first, and launch it again only when none does it" : ": correct that, then launch it again"}`}: ${cut(w.replace(/\s+/g, " ").trim(), WORK_MAX)}`),
];
const eventLines = (e: OrchestratorEvent, index: number) =>
  "work" in e
    ? [
        `${String(index + 1)}. Work ${e.work.originProjectId === undefined ? "the person handed you through Selo Ops" : `handed on to you from project ${cut(e.work.originProjectId, ID_MAX)}`}${e.work.bugId === null ? "" : ` · bug ${cut(e.work.bugId, ID_MAX)}`}`,
        `   Work: ${cut(e.work.request.trim(), WORK_MAX)}`,
        // `dev-agent` BR-10: the next step of a session's work goes on in that session's checkout or worktree.
        `   ${e.work.folder === undefined ? "Start it as a new subject, as your first rule says" : `Start it as a child in folder ${cut(e.work.folder, FOLDER_MAX)} (its projectId from list_projects), its command the work as it is, no option added and no new worktree, in place of your first rule's launch: it is the next step of a session's work there`}${e.work.bugId === null ? "" : `, "bugId":"${cut(e.work.bugId, ID_MAX)}" added to launch_child's arguments, so that Selo Ops marks the bug « lancé » at its start; a launch refused with bug_not_open: the bug is no longer open (its fix already launched, or the bug fixed or dismissed), start none`}${e.work.ticketId == null ? "" : `, "ticketId":${String(e.work.ticketId)}${e.work.originProjectId === undefined ? "" : `,"ticketProjectId":"${cut(e.work.originProjectId, ID_MAX)}"`} added to launch_child's arguments, so that Selo Ops moves ticket #${String(e.work.ticketId)}${e.work.originProjectId === undefined ? "" : ` of project ${cut(e.work.originProjectId, ID_MAX)}`} along with its session`}${e.work.attachments === undefined || e.work.attachments.length === 0 ? "" : `, "attachments":${JSON.stringify(e.work.attachments)} added to launch_child's arguments and each [attached: …] reference of the work kept whole right after the request in its command, before any flag, so that its session reads those files`}; then tell the person.`,
        ...launchLines(e.work.launch),
      ].join("\n")
    : [
        `${String(index + 1)}. Child ${cut(e.sessionId, ID_MAX)} · state ${e.state}`,
        field("Request", e.request, REQUEST_MAX),
        field("Question", e.question, TEXT_MAX),
        field("Recap", e.recap, TEXT_MAX),
        ...extraLines(e),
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

export const eventsPromptOf = (events: OrchestratorEvent[], apiUrl: string, footer = ANSWER_IN_FRENCH) => batchOf(`${HEADER}\n\n${apiUrlLineOf(apiUrl)}`, events, eventLines, footer);

// `dev-agent` BR-04: the dev agents, kept and sent their events while closed, and the restatement ending their prompt.
export interface DevAgentEvents {
  ids: () => Promise<Set<string>>;
  // `dev-agent` BR-06: switched off, sent nothing, its events kept.
  disabledIds: () => Promise<Set<string>>;
  footer: string;
}

// BR-41: the merge queue's count is the project's listed sessions whose worktree's entry is « Prêt ».
// `project` BR-20, BR-55: by its review, or a launched guided one.
const isHeldEntry = (s: Session) => s.landingEntry?.isHeld === true || s.landingEntry?.isInGuidedReview === true;
const isInMergeQueue = (s: Session) => s.landingEntry?.status === "ready" && !isHeldEntry(s) && !s.landingEntry.isAwaitingTest;
const eventOf = (s: Session, list: Session[], chained: string[]): ChildEvent => ({
  sessionId: s.id,
  state: s.state,
  request: s.request || null,
  question: s.question,
  recap: s.recap,
  runId: s.runId,
  commits: s.commits.slice(-5).map((c) => `${c.sha.slice(0, 8)} ${c.subject}`),
  nextAction: s.nextAction,
  landing: isHeldEntry(s) ? "held" : s.landingEntry?.isAwaitingTest === true ? "test" : (s.landingEntry?.status ?? null),
  ...(isInMergeQueue(s) ? { mergeQueue: new Set(list.filter((o) => o.projectId === s.projectId && isInMergeQueue(o)).map((o) => o.landingEntry!.worktree)).size, worktree: s.landingEntry!.worktree } : {}),
  ...(s.landingEntry !== null && (isHeldEntry(s) || s.landingEntry.isAwaitingTest) ? { worktree: s.landingEntry.worktree } : {}),
  ...(chained.length === 0 ? {} : { chained }),
});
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
export type Recipient = Pick<Session, "id" | "runId" | "canReply"> & Partial<Pick<Session, "state" | "quotaWait" | "instanceWait">>;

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
  isHeld = () => Promise.resolve(false),
}: {
  sessions: Pick<SessionService, "reply">;
  stops: Pick<SessionStopRepository, "list">;
  clock: Clock;
  inFlight: Set<string>;
  label: string;
  debounce?: EventDebounce | undefined;
  // `session` BR-68: while the quota holds Selo Ops' own starts, nothing is sent; the events stay queued.
  isHeld?: () => Promise<boolean>;
}) {
  const retryAt = new Map<string, number>();
  // Each recipient's queue as last seen, and when it was first and last seen changing; a queue kept across a restart
  // starts its wait on the first tick.
  const seen = new Map<string, { signature: string; firstAt: number; lastAt: number }>();
  return {
    // Whether a batch of `queued` may go to a recipient now. `session` BR-42: a run the person stopped waits for their own
    // resume; a reply's own stop (BR-29) does not. The debounce runs whatever the recipient does, so that events kept
    // while it works go as soon as its turn ends.
    // `isUrgent` (BR-42): a work the person handed is among them, sent with no debounce.
    async readiness(): Promise<(recipient: Recipient, queued: unknown[], isUrgent?: boolean) => boolean> {
      if (await isHeld()) return () => false;
      const now = clock.now().getTime();
      const personStops = new Map((await stops.list()).filter((s) => !s.isBeforeReply && s.reason !== "landing").map((s) => [s.sessionId, s.runId]));
      return (r, queued, isUrgent = false) => {
        // The batch on its way stays queued until its reply returns: never a wait of its own.
        if (inFlight.has(r.id)) return false;
        const signature = JSON.stringify(queued);
        const before = seen.get(r.id);
        const times = before === undefined ? { signature, firstAt: now, lastAt: now } : before.signature === signature ? before : { signature, firstAt: before.firstAt, lastAt: now };
        seen.set(r.id, times);
        const isDue = isUrgent || now >= Math.min(times.lastAt + debounce.quietMs, times.firstAt + debounce.maxWaitMs);
        // A question its turn ended on waits for the person's reply, never buried under events (BR-42).
        // One the usage limit stopped is resumed first (BR-116); one waiting for the instance would lose its place (BR-118).
        return isDue && r.canReply && r.quotaWait == null && r.instanceWait == null && r.state !== "awaiting-answer" && personStops.get(r.id) !== r.runId && now >= (retryAt.get(r.id) ?? 0);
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
  apiUrl,
  clock,
  debounce,
  isHeld,
  sheetParts,
  startLaunch,
  settlePoll = SETTLE_POLL,
}: {
  appSettings: Pick<AppSettingsRepository, "read" | "write" | "isCliLaunch">;
  orchestrators: Pick<SessionOrchestratorRepository, "list">;
  parents: Pick<SessionParentRepository, "list">;
  stops: Pick<SessionStopRepository, "list">;
  sessions: Pick<SessionService, "reply" | "runlessRootOf" | "list">;
  devAgents: DevAgentEvents;
  apiUrl: string;
  clock: Clock;
  debounce?: EventDebounce | undefined;
  // `session` BR-68: the quota guard; the events stay queued while it holds.
  isHeld?: () => Promise<boolean>;
  // `session` BR-78: the parts of a project's spec sheet, null for a sheet it has not.
  sheetParts: SheetReader;
  // `session` BR-78: a held launch started under its orchestrator: the session it still waits behind, null once started.
  startLaunch: (orchestratorId: string, args: Record<string, unknown> | null) => Promise<string | null>;
  settlePoll?: SettlePoll | undefined;
}) {
  const store = storeOf(appSettings, QUEUE, queueSchema, {});
  const relays = storeOf(appSettings, RELAYS_KEY, relaysSchema, {});
  const apiUrls = storeOf(appSettings, API_URLS, apiUrlsSchema, {});
  const chains = storeOf(appSettings, CHAINS, chainsSchema, {});
  const touchStore = storeOf(appSettings, TOUCHES, touchesSchema, {});
  const released = storeOf(appSettings, RELEASED, releasedSchema, []);
  const delivered = storeOf(appSettings, DELIVERED, deliveredSchema, []);
  // `dev-agent` BR-15: the dev agent handing over now, at most one; the reply path holds its replies meanwhile.
  const rotatingIds = new Set<string>();
  // An orchestrator with no chain left leaves the store.
  const updateChains = (change: (all: z.infer<typeof chainsSchema>) => z.infer<typeof chainsSchema>) => chains((all) => Object.fromEntries(Object.entries(change(all)).filter(([, list]) => list.length > 0)));
  // `session` BR-60: a launch, an events prompt or a resume gave this dev agent the current address.
  const apiUrlGiven = (id: string) => apiUrls((urls) => ({ ...urls, [id]: apiUrl }));

  // An orchestrator with no event left leaves the queue.
  const update = (change: (queue: Queue) => Queue) => store((queue) => Object.fromEntries(Object.entries(change(queue)).filter(([, events]) => events.length > 0)));
  const inFlight = new Set<string>();

  // `dev-agent` BR-06: a reply or events on their way to a dev agent about to be replaced, gone and shown in its transcript, so
  // that its successor is handed them once. A send that never ends refuses the reset; one that never shows holds it no longer.
  const settled = async (id: string, isReplying: (id: string) => boolean) => {
    const pause = () => new Promise((resolve) => setTimeout(resolve, settlePoll.intervalMs));
    for (let i = 0; inFlight.has(id) || isReplying(id); i += 1) {
      if (i === settlePoll.sends) throw new ConflictError("reply_in_progress", "A reply to the dev agent is still on its way");
      await pause();
    }
    for (let i = 0; i < settlePoll.shown; i += 1) {
      await nextTurn();
      if ((await sessions.list()).sessions.find((s) => s.id === id)?.replyBlock !== "replied") return;
      await pause();
    }
  };

  // `session` BR-78: one pass at a time over the launches whose sheets are free, whatever the watch.
  let isStarting = false;
  // One held launch changed, or removed with null, wherever it is now: its orchestrator may have been replaced meanwhile.
  const replaceHeld = (held: HeldWork, next: HeldWork | null) =>
    updateChains((all) => Object.fromEntries(Object.entries(all).map(([id, list]) => [id, list.flatMap((c) => (c.touches === undefined || c.work !== held.work || c.at !== held.at ? [c] : next === null ? [] : [next]))])));
  // Oldest first, one after the other; `canStart` says the orchestrators under which Selo Ops may start one.
  async function startFree(list: Session[], canStart: (orchestratorId: string) => boolean): Promise<void> {
    const free = Object.entries(await chains((all) => all))
      .flatMap(([id, held]) => (canStart(id) ? held.filter((c) => c.isFree === true).map((c) => ({ id, held: c })) : []))
      .sort((a, b) => (a.held.at ?? "").localeCompare(b.held.at ?? ""));
    for (const { id, held } of free) {
      // Dropped, forgotten or replaced while an earlier one started.
      const isStillHeld = async () => (await chains((all) => all))[id]?.some((c) => c.work === held.work && c.at === held.at) === true;
      const giveBack = async (refusal: string, isMaybeStarted: boolean) => {
        const holder = list.find((s) => s.id === held.afterSessionId);
        const event = holder === undefined ? { sessionId: held.afterSessionId, state: "stopped" as const, request: null, question: null, recap: null, chained: [held.work] } : eventOf(holder, list, [held.work]);
        await update((queue) => ({ ...queue, [id]: [...(queue[id] ?? []), { ...event, refusal, ...(isMaybeStarted ? { isMaybeStarted } : {}) }] }));
        await replaceHeld(held, null);
      };
      if (rotatingIds.has(id) || !(await isStillHeld())) continue;
      // One pass at a time: a start under way before this pass was interrupted, never made again.
      if (held.startingAt !== undefined) {
        await giveBack("its start was interrupted, Selo Ops having stopped meanwhile", true);
        continue;
      }
      await replaceHeld(held, { ...held, startingAt: clock.now().toISOString() });
      try {
        const behind = await startLaunch(id, heldArgsOf(held.work));
        await replaceHeld(held, behind === null ? null : { ...held, afterSessionId: behind, isFree: false });
      } catch (error) {
        if (error instanceof AppError && START_HOLDS.has(error.code)) {
          await replaceHeld(held, held);
          continue;
        }
        // Forgotten while it was refused: nothing to give back.
        if (!(await isStillHeld())) continue;
        // Any other failure than a refusal comes once Claude Code was called.
        await giveBack(messageOf(error), !(error instanceof AppError) || error.code === "launch_timeout");
      }
    }
  }

  return {
    apiUrlGiven,
    // `session` BR-60: a successor after a `/clear` (`dev-agent` BR-05) takes the address its predecessor was last given.
    moveApiUrl: (from: string, to: string) => apiUrls(({ [from]: url, ...rest }) => (url === undefined ? rest : { ...rest, [to]: url })),

    // `dev-agent` BR-10: a work handed to the dev agent, kept while it is off; a bug's fix refused while one waits unsent,
    // a ticket's work in place of the one it still has waiting;
    // checked and added in one change of the store, so that two hand-offs at once never both pass.
    queueWork: (devAgentId: string, work: WorkEvent["work"]) =>
      update((queue) => {
        if (work.bugId !== null && Object.values(queue).some((events) => events.some((e) => "work" in e && e.work.bugId === work.bugId)))
          throw new ConflictError("already_queued", "A fix of this bug already waits for the dev agent");
        // `ticket` BR-15: a stalled ticket launched again replaces its work still waiting unsent, so that it starts once.
        // A ticket handed on (`dev-agent` BR-14) is its origin project's: the number alone names it only with that project.
        const isSameTicket = (e: OrchestratorEvent) => "work" in e && e.work.ticketId === work.ticketId && e.work.originProjectId === work.originProjectId;
        const kept = work.ticketId == null ? queue : Object.fromEntries(Object.entries(queue).map(([id, events]) => [id, events.filter((e) => !isSameTicket(e))]));
        return { ...kept, [devAgentId]: [...(kept[devAgentId] ?? []), { work }] };
      }),

    // `ticket` BR-15: the works each dev agent has waiting unsent.
    queuedWorks: async (): Promise<[string, WorkEvent["work"]][]> => Object.entries(await update((queue) => queue)).flatMap(([id, events]) => events.flatMap((e) => ("work" in e ? [[id, e.work] as [string, WorkEvent["work"]]] : []))),

    // `session` BR-102: the run each session's turn was cut on, its events held until the person's next message.
    turnCuts: () => turnCutsOf(stops),

    // `ticket` BR-25: an orchestrator holding events not sent yet.
    hasQueued: async (orchestratorId: string) => ((await update((queue) => queue))[orchestratorId]?.length ?? 0) > 0,

    // `dev-agent` BR-05, BR-06, BR-15: a dev agent's successor takes its events not sent yet, through the tick's own store,
    // its chained works (`session` BR-71) and the children its last prompt relayed (BR-48).
    moveEvents: async (from: string, to: string) => {
      await update((queue) => {
        const { [from]: moved = [], ...rest } = queue;
        return { ...rest, [to]: [...moved, ...(rest[to] ?? [])] };
      });
      await updateChains(({ [from]: moved = [], ...rest }) => ({ ...rest, [to]: [...moved, ...(rest[to] ?? [])] }));
      await relays(({ [from]: moved, ...rest }) => (moved === undefined ? rest : { ...rest, [to]: moved }));
    },

    isRotating: (id: string) => rotatingIds.has(id),

    // `dev-agent` BR-06: the person's reset holds the replies as a rotation does.
    whileReplaced: async (id: string, replace: () => Promise<unknown>, isReplying: (id: string) => boolean): Promise<void> => {
      const isRotation = rotatingIds.has(id);
      rotatingIds.add(id);
      try {
        await settled(id, isReplying);
        await replace();
      } finally {
        if (!isRotation) rotatingIds.delete(id);
      }
    },

    // `session` BR-71: a work chained after one of the orchestrator's open children, checked and added in one change; a child
    // already ended gives it back at once, its end gone by.
    async chain(orchestratorId: string, afterSessionId: string, work: string): Promise<void> {
      if (!(await orchestrators.list()).some((o) => o.sessionId === orchestratorId)) throw new ConflictError("not_an_orchestrator", "The session is no orchestrator");
      const parentId = (await parents.list()).find((p) => p.sessionId === afterSessionId)?.parentId;
      const list = (await sessions.list()).sessions;
      const child = list.find((s) => s.id === afterSessionId);
      if (child === undefined || (parentId ?? child.parentId) !== orchestratorId || child.isArchived) throw new ConflictError("not_a_child", "The session named is not an open child of the orchestrator");
      if (isEnd(child) || isStoppedBySeloOps(child)) {
        await update((queue) => ({ ...queue, [orchestratorId]: [...(queue[orchestratorId] ?? []), eventOf(child, list, [work])] }));
        return;
      }
      await updateChains((all) => {
        const list = all[orchestratorId] ?? [];
        if (list.length >= CHAINS_MAX) throw new ConflictError("chain_full", "The orchestrator already holds 20 chained works");
        return { ...all, [orchestratorId]: [...list, { afterSessionId, work, at: clock.now().toISOString() }] };
      });
    },

    // BR-81: a held work dropped on the person's request, forgotten for good.
    drop: (orchestratorId: string, heldId: string) =>
      updateChains((all) => {
        const list = all[orchestratorId] ?? [];
        const index = list.findIndex((c) => heldIdOf(c) === heldId);
        if (index < 0) throw new AppError(404, "held_unknown", "No work of yours held under this id");
        return { ...all, [orchestratorId]: list.filter((_, i) => i !== index) };
      }),

    // `session` BR-78: the session of the project holding one of `touches`, else null; `isOwn` spares the session a
    // follow-up goes on from (its worktree), which would otherwise wait on itself. A part its sheet has not is refused.
    async holderOf(projectId: string, touches: string[], isOwn: (s: Session) => boolean): Promise<string | null> {
      const partsOf = (sheet: string) => sheetParts(projectId, sheet);
      const unknown = touches.find((t) => !isKnownTouch(t, partsOf));
      if (unknown !== undefined) throw new AppError(400, "sheet_part_unknown", `No such zone, FR nor BR in the project's sheet: ${unknown}`);
      const records = Object.entries(await touchStore((all) => all)).filter(([, r]) => r.projectId === projectId && doTouchesMeet(r.touches, touches, partsOf));
      if (records.length === 0) return null;
      const byId = new Map((await sessions.list()).sessions.map((s) => [s.id, s]));
      return records.find(([id, r]) => {
        const s = byId.get(id);
        return s !== undefined && holdsSheets(s, r.registered) && !isOwn(s);
      })?.[0] ?? null;
    },
    recordTouches: (sessionId: string, projectId: string, touches: string[]) => touchStore((all) => ({ ...all, [sessionId]: { projectId, touches } })),
    // BR-78: a launch held behind `afterSessionId`, whoever's that session is, until it holds none of its sheets; in place
    // of the one held for the same ticket; at most 20 chained works per orchestrator, as BR-71's.
    async hold(orchestratorId: string, afterSessionId: string, work: string, touches: string[]): Promise<void> {
      const ticket = heldTicketOf(work);
      await updateChains((before) => {
        const all = ticket === null ? before : Object.fromEntries(Object.entries(before).map(([id, held]) => [id, held.filter((c) => c.touches === undefined || !isOfTicket(c.work, ticket.projectId, [ticket.ticketId]))]));
        const list = all[orchestratorId] ?? [];
        if (list.length >= CHAINS_MAX) throw new ConflictError("chain_full", "The orchestrator already holds 20 chained works");
        return { ...all, [orchestratorId]: [...list, { afterSessionId, work, touches, at: clock.now().toISOString() }] };
      });
      // `ticket` BR-15: its ticket's launch given back before is this one, held again.
      if (ticket !== null) await released((all) => all.filter((r) => !isOfTicket(r.work, ticket.projectId, [ticket.ticketId])));
    },

    // `ticket` BR-15: the tickets' held launches (BR-78), those sent first, then those given back but unsent, then those still
    // behind a session, so that a ticket's last one is the one that starts last. The stores are read the other way round, in
    // the order a launch moves through them, so that one moving meanwhile is seen at least once.
    async heldLaunches(): Promise<HeldLaunch[]> {
      const launchOf = (work: string, behind: string | null, orchestratorId: string | null, at: string | null, isGivenBack = true): HeldLaunch[] => {
        const ticket = heldTicketOf(work);
        return ticket === null ? [] : [{ ...ticket, behind, orchestratorId, at, isGivenBack }];
      };
      const waiting = Object.entries(await chains((all) => all)).flatMap(([id, list]) => list.flatMap((c) => (c.touches === undefined ? [] : launchOf(c.work, c.isFree === true ? null : c.afterSessionId, id, c.at ?? null, false))));
      const unsent = Object.entries(await update((queue) => queue)).flatMap(([id, events]) => events.flatMap((e) => ("sessionId" in e ? (e.chained ?? []) : []).flatMap((work) => launchOf(work, null, id, null))));
      const since = clock.now().getTime() - RELEASED_MS;
      const sent = (await released((all) => all)).flatMap((r) => (Date.parse(r.at) > since ? launchOf(r.work, null, null, r.at) : []));
      return [...sent, ...unsent, ...waiting];
    },

    // `ticket` BR-29: the held launches of these tickets forgotten, whichever orchestrator holds them; those on their way to
    // it now are as sent.
    async forgetLaunches(projectId: string, ticketIds: number[]): Promise<void> {
      const isKept = (work: string) => !isOfTicket(work, projectId, ticketIds);
      await updateChains((all) => Object.fromEntries(Object.entries(all).map(([id, list]) => [id, list.filter((c) => c.touches === undefined || isKept(c.work))])));
      await update((queue) =>
        Object.fromEntries(
          Object.entries(queue).map(([id, events]) => [
            id,
            inFlight.has(id)
              ? events
              : events.map((e) => {
                  if (!("sessionId" in e) || e.chained === undefined) return e;
                  const { chained, ...rest } = e;
                  const kept = chained.filter(isKept);
                  return kept.length === 0 ? rest : { ...rest, chained: kept };
                }),
          ]),
        ),
      );
      await released((all) => all.filter((r) => isKept(r.work)));
    },

    // `dev-agent` BR-15: the works an orchestrator chained, for its successor's hand-over.
    chainsOf: async (orchestratorId: string) => (await chains((all) => all))[orchestratorId] ?? [],

    // On the watch's tick: `changed` are the sessions whose state the watch saw change, none at its baseline, so that a
    // state entered while Selo Ops was not running is no event; the queue is sent from the first tick on.
    // `rotate`: the agents' reset of a dev agent (`dev-agent` BR-15), reached at call time.
    // `hasReplies`: messages queued while it worked, or a reply on its way, which go to it first.
    watch(rotate?: (devAgentId: string) => Promise<unknown>, hasReplies: (devAgentId: string) => Promise<boolean> = () => Promise.resolve(false)) {
      const missing = new Map<string, number>();
      const sender = eventSender({ sessions, stops, clock, inFlight, label: "orchestrator", debounce, ...(isHeld === undefined ? {} : { isHeld }) });
      // `session` BR-71: a chained child missing from the list, gone after two reads in a row.
      const childMissing = new Map<string, number>();
      // `dev-agent` BR-15: one rotation at a time; a failed one tried again a minute later, never on every tick.
      let rotateAt = 0;
      const isDue = (agent: Session) =>
        agent.canReply && !waitsForReset(agent) && agent.state !== "awaiting-answer" && agent.contextTokens !== null && agent.contextTokens > rotationTokensOf(agent.autoCompactWindow) && clock.now().getTime() - Date.parse(agent.updatedAt) >= ROTATION_IDLE_MS;
      const rotateOnce = async (id: string) => {
        if (rotate === undefined || rotatingIds.size > 0 || isStarting || clock.now().getTime() < rotateAt) return;
        rotatingIds.add(id);
        try {
          // Its replies held from here on: one sent since the tick read its list, on its way or gone, leaves it as it is.
          if (await hasReplies(id)) return;
          await nextTurn();
          const agent = (await sessions.list()).sessions.find((s) => s.id === id);
          if (agent === undefined || !isDue(agent)) return;
          await rotate(id);
        } catch (error) {
          rotateAt = clock.now().getTime() + RETRY_MS;
          console.error(`dev agent ${id} not rotated:`, messageOf(error));
        } finally {
          rotatingIds.delete(id);
        }
      };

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
            // `session` BR-38, BR-41: a link recorded for the monitor before `dev-agent` BR-08's fix gives no event: the dev agent's « Job done » would go back to the monitor, a loop.
            const chained = await chains((all) => all);
            const known = new Set(await delivered((keys) => keys));
            const keyOf = (sessionId: string, runId: string | undefined, state: string) => `${sessionId} ${runId ?? ""} ${state}`;
            // BR-71: the chained works given back on this tick, removed once their events are queued.
            const taken: { parentId: string; chain: z.infer<typeof chainSchema> }[] = [];
            // BR-78: a held launch (`touches`) is Selo Ops' to start, below.
            const take = (parentId: string, sessionId: string) => {
              const found = (chained[parentId] ?? []).filter((c) => c.afterSessionId === sessionId && c.touches === undefined);
              taken.push(...found.map((chain) => ({ parentId, chain })));
              return found.map((c) => c.work);
            };
            const added: { parentId: string; event: OrchestratorEvent }[] = changed.flatMap((s) => {
              // `session` BR-41, BR-47: a landing's events go to its recorded parent (`session_parents`) alone, never to the session whose work it lands.
              const parentId = parentNow.get(s.id) ?? (s.isLanding ? null : s.parentId);
              if (parentId === null || !ids.has(parentId) || embedded.has(s.id) || s.isBugMonitor) return [];
              // BR-118: its wait for the instance is Selo Ops' to show, and to end.
              if (s.instanceWait !== null) return [];
              // BR-41: an end already queued once for that run and state is none; a run may ask several questions.
              if (ONCE_STATES.has(s.state) && known.has(keyOf(s.id, s.runId, s.state))) return [];
              const hasChain = isEnd(s) && (chained[parentId] ?? []).some((c) => c.afterSessionId === s.id && c.touches === undefined);
              if (!isWakeEvent(s, hasChain)) return [];
              // BR-71: an end takes the works chained after that child.
              return [{ parentId, event: eventOf(s, list.sessions, hasChain ? take(parentId, s.id) : []) }];
            });
            // BR-71: a chained child that ended otherwise (archived, stopped by Selo Ops or the person, gone) gives its works back.
            for (const [parentId, chainList] of Object.entries(chained)) {
              for (const sessionId of new Set(chainList.filter((c) => c.touches === undefined).map((c) => c.afterSessionId))) {
                if (taken.some((t) => t.parentId === parentId && t.chain.afterSessionId === sessionId)) continue;
                const child = byId.get(sessionId);
                childMissing.set(sessionId, child === undefined ? (childMissing.get(sessionId) ?? 0) + 1 : 0);
                const isGone = child === undefined && childMissing.get(sessionId)! >= MISSING_TICKS;
                if (!isGone && !(child !== undefined && (child.isArchived || isStoppedBySeloOps(child)))) continue;
                const works = take(parentId, sessionId);
                added.push({ parentId, event: child === undefined ? { sessionId, state: "stopped", request: null, question: null, recap: null, chained: works } : eventOf(child, list.sessions, works) });
              }
            }
            // BR-78, BR-92: the run each entry was registered on; a session gone, or archived with nothing left to land (a
            // correction lifts the archive), forgets the sheets it declared.
            const isGoneTwice = (key: string, isMissing: boolean) => {
              childMissing.set(key, isMissing ? (childMissing.get(key) ?? 0) + 1 : 0);
              return childMissing.get(key)! >= MISSING_TICKS;
            };
            const touched = await touchStore((all) =>
              Object.fromEntries(
                Object.entries(all).flatMap(([id, r]) => {
                  const s = byId.get(id);
                  if (isGoneTwice(`touches ${id}`, s === undefined) || (s?.isArchived === true && s.landingEntry === null)) return [];
                  const registered = s === undefined ? r.registered : registeredOf(s, r.registered);
                  return [[id, registered === undefined ? r : { ...r, registered }]];
                }),
              ),
            );
            // BR-78: a held launch goes with its orchestrator archived or gone, and is free once its holder holds no sheet.
            const holderIds = new Set(Object.values(chained).flatMap((held) => held.flatMap((c) => (c.touches === undefined ? [] : [c.afterSessionId]))));
            const freeIds = new Set(
              [...holderIds].filter((id) => {
                const holder = byId.get(id);
                const isGone = isGoneTwice(`held ${id}`, holder === undefined);
                return holder === undefined ? isGone : !holdsSheets(holder, touched[id]?.registered);
              }),
            );
            const lostIds = new Set(Object.keys(chained).filter((id) => isGoneTwice(`orchestrator ${id}`, !byId.has(id)) ? !devAgentIds.has(id) : byId.get(id)?.isArchived === true));
            if (holderIds.size > 0)
              await updateChains((all) =>
                Object.fromEntries(
                  Object.entries(all).map(([id, held]) => [
                    id,
                    held.flatMap((c) => {
                      // One held since this tick's read waits for the next.
                      if (c.touches === undefined || !holderIds.has(c.afterSessionId)) return [c];
                      return lostIds.has(id) ? [] : [{ ...c, isFree: freeIds.has(c.afterSessionId) }];
                    }),
                  ]),
                ),
              );
            const queue = await update((before) => {
              const next: Queue = { ...before };
              for (const { parentId, event } of added) next[parentId] = [...(next[parentId] ?? []), event];
              for (const id of Object.keys(next)) {
                // `dev-agent` BR-04: kept while closed, or unlisted between two reads, until Selo Ops forgets it (BR-02).
                if (devAgentIds.has(id)) {
                  // BR-41: never under a batch on its way, whose events are removed as they were sent.
                  if (!inFlight.has(id)) next[id] = withoutPastWaits(next[id] ?? [], byId);
                  continue;
                }
                const orchestrator = byId.get(id);
                missing.set(id, orchestrator === undefined ? (missing.get(id) ?? 0) + 1 : 0);
                // `session` BR-42: an orchestrator archived or gone loses its events; a closed one keeps them for its resume.
                if (orchestrator === undefined ? missing.get(id)! >= MISSING_TICKS : orchestrator.isArchived) delete next[id];
              }
              return next;
            });
            // After the queue, so that a failed write loses no end nor chained work.
            const once = added.flatMap(({ event }) => ("sessionId" in event && ONCE_STATES.has(event.state) ? [keyOf(event.sessionId, event.runId, event.state)] : []));
            if (once.length > 0) await delivered((keys) => [...keys, ...once].slice(-DELIVERED_MAX));
            // Only the items given back: one chained meanwhile stays.
            if (taken.length > 0)
              await updateChains((all) =>
                Object.fromEntries(
                  Object.entries(all).map(([id, chainList]) => {
                    const left = taken.filter((t) => t.parentId === id).map((t) => t.chain);
                    return [id, chainList.filter((c) => {
                      const index = left.findIndex((l) => l.afterSessionId === c.afterSessionId && l.work === c.work);
                      if (index < 0) return true;
                      left.splice(index, 1);
                      return false;
                    })];
                  }),
                ),
              );
            // The CLI mode off keeps them, quietly: a reply would refuse.
            if (!(await appSettings.isCliLaunch())) return;
            // BR-78: not awaited, as a reply: a launch may take 30 s. A dev agent switched off or « En pause » starts none.
            if (freeIds.size > 0 && !isStarting && !(await isHeld?.())) {
              isStarting = true;
              void startFree(list.sessions, (id) => !disabledIds.has(id) && byId.get(id)?.isStopped !== true)
                .catch((error: unknown) => console.error("held launches not started:", messageOf(error)))
                .finally(() => (isStarting = false));
            }
            const isReady = await sender.readiness();
            // `dev-agent` BR-05, `bug-monitor` BR-11: a dev agent's successor with no run yet is sent them too.
            const recipientOf = (id: string): Recipient | undefined => byId.get(id) ?? (devAgentIds.has(id) && sessions.runlessRootOf(id) !== null ? { id, runId: NO_RUN_YET, canReply: true } : undefined);
            // `session` BR-48: a descendant's parent as its events go (BR-41): neither the embedded conversation nor a monitor.
            const descendantParentOf = (sessionId: string) => (embedded.has(sessionId) || byId.get(sessionId)?.isBugMonitor === true ? null : (parentNow.get(sessionId) ?? byId.get(sessionId)?.parentId ?? null));
            for (const [id, events] of Object.entries(queue)) {
              const isDevAgent = devAgentIds.has(id);
              const orchestrator = recipientOf(id);
              // `dev-agent` BR-15: a dev agent handing over sends nothing; its events go to its successor.
              if (orchestrator === undefined || disabledIds.has(id) || rotatingIds.has(id)) continue;
              const waking = wakingOf(events, isDevAgent);
              if (waking.length === 0 || !isReady(orchestrator, waking, waking.some((e) => "work" in e))) continue;
              const { prompt, sent } = eventsPromptOf(events, apiUrl, isDevAgent ? devAgents.footer : ANSWER_IN_FRENCH);
              const sentEvents = events.slice(0, sent);
              const sentWorks = sentEvents.flatMap((e) => ("sessionId" in e ? (e.chained ?? []) : []));
              const sentAt = clock.now();
              const release = () => released((all) => [...all.filter((r) => Date.parse(r.at) > sentAt.getTime() - RELEASED_MS), ...sentWorks.map((work) => ({ work, at: sentAt.toISOString() }))]);
              void sender.send(orchestrator, prompt, () => Promise.all([...(sentWorks.length === 0 ? [] : [release()]), update((q) => ({ ...q, [id]: afterSent(q[id] ?? [], sentEvents) })), relays((r) => ({ ...r, [id]: [...new Set([...relayedOf(sentEvents), ...waitingDescendantsOf(id, list.sessions, descendantParentOf)])] })), ...(isDevAgent ? [apiUrlGiven(id)] : [])]));
            }
            const isWakePending = (id: string) => wakingOf(queue[id] ?? [], true).length > 0;
            // `session` BR-60: a dev agent with no event that would wake it whose last given address is not the current one (none
            // recorded: unknown) is woken with it alone.
            const given = await apiUrls((urls) => urls);
            for (const id of devAgentIds) {
              if (given[id] === apiUrl || isWakePending(id) || disabledIds.has(id) || rotatingIds.has(id)) continue;
              const agent = recipientOf(id);
              if (agent === undefined || !isReady(agent, [{ apiUrl }])) continue;
              void sender.send(agent, apiUrlPromptOf(apiUrl), () => apiUrlGiven(id));
            }
            // `dev-agent` BR-15: an idle dev agent past its context, nothing that would wake it pending nor on its way, hands over to a successor.
            if (!(await isHeld?.())) {
              const cuts = await turnCutsOf(stops);
              for (const id of devAgentIds) {
                const agent = byId.get(id);
                if (agent === undefined || cuts.get(id) === agent.runId || disabledIds.has(id) || isWakePending(id) || inFlight.has(id)) continue;
                if (isDue(agent) && !(await hasReplies(id))) void rotateOnce(id);
              }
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
