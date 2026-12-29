import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AppError, BusinessRuleError, ConflictError, NotFoundError } from "../../shared/errors.js";
import type { Clock } from "../../shared/clock.js";
import type { SharedReads } from "../../shared/reads.js";
import type { AttachmentService } from "../attachments/attachments.service.js";
import type { BugsResponse } from "../bugs/bugs.schema.js";
import { WORK_COMMAND, type LaunchSession } from "../launches/launches.schema.js";
import { seloPath } from "../projects/projects.home.js";
import { lockedChoice, noChoice, type TestQueueService, type UnderTest } from "../projects/projects.testqueue.js";
import { isEntryHeld, pathKey, type LandingEntryFile } from "../projects/projects.landings.js";
import type { Idea } from "../projects/projects.schema.js";
import type { QuestionRunner } from "../questions/questions.runner.js";
import { isLive, NAME_MAX, type DevAgentWork, type DevLaunch, type Session, type TestChoice } from "../sessions/sessions.schema.js";
import type { SessionTestChoiceRepository } from "../sessions/sessions.repository.js";
import { worktreeKeyOf } from "../sessions/sessions.service.js";
import { TICKET_MODEL_KEY, ticketModelOf } from "../settings/settings.models.js";
import { ESTIMATE_JSON_SCHEMA, ESTIMATE_TIMEOUT_MS, estimatePromptOf, parseEstimate } from "../todos/todos.estimate.js";
import { estimateOf, itemsOf, readTodos, writeAtomically, type TodoItem } from "../todos/todos.file.js";
import { INTAKE_IMAGES_TIMEOUT_MS, INTAKE_JSON_SCHEMA, INTAKE_TIMEOUT_MS, intakePromptOf, parseSuggestion } from "./tickets.intake.js";
import { RETIRED_TICKET_STATUSES, ticketSchema, type StoredTicket, TICKET_HOLDS, type TICKET_STALLS, type TicketBatch, type TicketGap, type TicketInput, type TicketMove, type TicketPatch, type TicketsResponse, type TicketSuggestion, type TicketView } from "./tickets.schema.js";
import type { SessionStepRepository } from "./tickets.repository.js";
import type { SessionStepRow } from "./tickets.table.js";
import { nextStep, seededStep, type RunFacts, type WorkStep } from "./tickets.steps.js";

// `ticket` BR-01: the project's tickets, beside its to-do list, never committed by Selo Ops.
export const TICKETS_FILE = ".planning/tickets.json";

// An entry that does not parse is kept as it is and skipped (BR-01).
// `removed`: the sources of the imported tickets deleted, `{kind}:{key}`, never read again (BR-13).
interface TicketDoc {
  next: number;
  entries: unknown[];
  removed: string[];
}
const ticketsOf = (doc: TicketDoc): StoredTicket[] => doc.entries.flatMap((e) => (ticketSchema.safeParse(e).success ? [e as StoredTicket] : []));

// `todo` BR-02: a ticket's shares are its size's, never those the file holds.
function withShares(entry: unknown): unknown {
  const { success, data } = ticketSchema.safeParse(entry);
  return !success || data.estimate === null ? entry : { ...(entry as StoredTicket), estimate: estimateOf(data.estimate.size, data.estimate.duration, data.estimate.isSizeChosen) };
}

function readDoc(root: string): TicketDoc {
  let text: string;
  try {
    text = readFileSync(seloPath(root, TICKETS_FILE), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { next: 1, entries: [], removed: [] };
    throw new AppError(503, "tickets_unreadable", `${TICKETS_FILE} cannot be read: ${error instanceof Error ? error.message : String(error)}`);
  }
  try {
    const data = JSON.parse(text) as { next?: unknown; tickets?: unknown; removed?: unknown };
    if (!Array.isArray(data.tickets)) throw new Error("no tickets array");
    const highest = Math.max(0, ...ticketsOf({ next: 1, entries: data.tickets, removed: [] }).map((t) => t.id));
    const removed = Array.isArray(data.removed) ? data.removed.filter((r): r is string => typeof r === "string") : [];
    return { next: Math.max(typeof data.next === "number" && Number.isInteger(data.next) ? data.next : 1, highest + 1), entries: data.tickets.map(withShares), removed };
  } catch (error) {
    // Never overwritten: an empty read would lose the tickets.
    throw new AppError(503, "tickets_unreadable", `${TICKETS_FILE} is not a tickets file: ${error instanceof Error ? error.message : String(error)}`);
  }
}
const writeDoc = (root: string, doc: TicketDoc) => writeAtomically(seloPath(root, TICKETS_FILE), `${JSON.stringify({ next: doc.next, tickets: doc.entries, ...(doc.removed.length === 0 ? {} : { removed: doc.removed }) }, null, 2)}\n`, "tickets_write_failed");

const TITLE_CUT = 80;
// Also a research's session name (`researcher` BR-10).
export function cutTitle(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  if (line.length <= TITLE_CUT) return line;
  const cut = line.slice(0, TITLE_CUT - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > TITLE_CUT / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}
// `ticket` BR-12: a failed bug research's title, the person's text cut at a word before 200 characters.
const TITLE_MAX = 200;
function cutAtWord(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  if (line.length < TITLE_MAX) return line;
  const cut = line.slice(0, TITLE_MAX - 1);
  const space = cut.lastIndexOf(" ");
  return (space > 0 ? cut.slice(0, space) : cut).trimEnd();
}

// `ticket` BR-12: a bug research's ticket, its fiche from the research's reply (null when it failed: `failure` says why).
export interface ReportedBug {
  researchId: string;
  text: string;
  reportedSessionId: string;
  reportedProject: string | null;
  researchSessionId: string;
  fiche: { title: string; steps: string; expected: string; observed: string; where: string; evidence: string } | null;
  failure: string | null;
}

// `ticket` BR-12, BR-16: a bug research's fiche as its ticket holds it, flattened and bounded; its title empty when it gives none.
function bugFicheOf(f: NonNullable<ReportedBug["fiche"]>): { title: string; fields: StoredTicket["fields"] } {
  return {
    title: f.title.replace(/\s+/g, " ").trim().slice(0, TITLE_MAX),
    fields: { steps: f.steps.trim().slice(0, 4000), expected: f.expected.trim().slice(0, 2000), observed: f.observed.trim().slice(0, 2000), where: f.where.trim().slice(0, 200), evidence: f.evidence.trim().slice(0, 8000) },
  };
}

export const ideaKeyOf = (idea: Idea) => createHash("sha1").update([idea.scope ?? "", idea.date, idea.title ?? "", idea.text].join("\u0000")).digest("hex").slice(0, 16);

// `ticket` BR-15: the time a hand-off, or a session's listing, may take before its ticket stalls.
export const STALL_MS = 10 * 60 * 1000;
type Stall = (typeof TICKET_STALLS)[number];
export type TicketHold = (typeof TICKET_HOLDS)[number];
// BR-15: why a ticket's work waits; `isLaunch`, its launch held (`session` BR-78), given back or not, with its holder
// (`behind`, null once given back) and when it was held or given back (`at`, null when unknown).
export interface HeldTicket {
  stall: TicketHold;
  isLaunch: boolean;
  behind: { sessionId: string; name: string | null } | null;
  at: string | null;
}

// `ticket` BR-02: the fiche each type shows.
export const FICHE_OF: Record<StoredTicket["type"], readonly string[]> = { dev: ["description"], idea: ["text", "scope"], bug: ["steps", "expected", "observed", "where", "evidence"] };

// `ticket` BR-05: a bug of the bug list moves its ticket, unless the person set its status.
const BUG_STATUS: Record<string, StoredTicket["status"] | null> = { open: null, launched: "in_progress", fixed: "done", dismissed: "archived" };

type Bug = BugsResponse["bugs"][number];
interface Sources {
  ideas: Idea[];
  todos: TodoItem[];
  bugs: Bug[];
  links: { sha: string | null; sessionId: string | null; at: string | null }[] | null;
  // `ticket` BR-25: the orchestrators' tickets a landed work may move to « Livré ».
  settled: ReadonlySet<number>;
}

// `ticket` BR-18: a session of the export; `worktree`, the `pathKey` of the selo worktree its folder lies in, null elsewhere.
// `phase`: its main run's (`working`, `awaiting-answer`…), null without one; `run`: that run's facts (`session` BR-91).
// `commits`: those of every run of the session but a framing one, oldest first (`session` BR-91: its work, whichever run
// committed it).
export type SessionFacts = { state: "live" | "ended"; worktree: string | null; phase: string | null; run?: RunFacts | null; commits: readonly { sha: string; subject: string }[] };
// `session` BR-91, BR-92: a ticket's work step and its passage (1 plus its returns from « Review »).
type Steps = ReadonlyMap<number, { step: WorkStep; passage: number }>;
type ReadStatus = TicketView["status"];
// `ticket` BR-29: the refusal of a move to a column its session's step decides.
const STEP_FOLLOWS = "The step follows its session: it moves there by itself";
const RETIRED = "« En cours » and « Prêt à merger » are retired: a ticket's step follows its session";

// `ticket` BR-24: the children an orchestrator's ticket recorded, `session` events whose `from` is their orchestrator.
export const childrenOf = (t: StoredTicket): string[] => (t.launchMode === "orchestrator" ? t.history.flatMap((h) => (h.kind === "session" && h.from !== null && h.to !== null ? [h.to] : [])) : []);

// `ticket` BR-18: the one rule linking a work (a landing entry, a landed entry) to its ticket: the one whose session, or
// whose orchestrator's child (BR-24), produced it; else the ticket not landed whose session, or child, is of the work's
// worktree, the one handed last, handed before the work was registered or landed; a session recorded by a ticket never
// gives its work to another one.
export function ticketOfWork(tickets: StoredTicket[], sessions: ReadonlyMap<string, SessionFacts>, work: { sessionId: string | null; worktree: string | null; at: string | null }): StoredTicket | undefined {
  const open = tickets.filter((t) => t.sessionId !== null && t.landed === null);
  const own = open.find((t) => t.sessionId === work.sessionId || (work.sessionId !== null && childrenOf(t).includes(work.sessionId)));
  if (own !== undefined || work.worktree === null || work.at === null) return own;
  const at = Date.parse(work.at);
  const recording = tickets.filter((t) => work.sessionId !== null && (t.sessionId === work.sessionId || t.history.some((h) => h.kind === "session" && h.to === work.sessionId)));
  return open
    .filter(
      (t) =>
        (recording.length === 0 || recording.includes(t)) &&
        t.status !== "done" &&
        t.status !== "archived" &&
        t.handedAt !== null &&
        Date.parse(t.handedAt) <= at &&
        [t.sessionId ?? "", ...childrenOf(t)].some((s) => sessions.get(s)?.worktree === work.worktree),
    )
    .sort((a, b) => (b.handedAt ?? "").localeCompare(a.handedAt ?? ""))[0];
}

// `ticket` BR-27: a « #{n} » standing alone, as `sessions-live` FR-181 reads it, never in inline code nor a code block.
const TICKET_REF = /(?<![\p{L}\p{N}_&#/])#(\d+)(?![\p{L}\p{N}_-])/gu;
const CODE = /```[\s\S]*?```|`[^`\n]+`/g;
export const citedTicketsOf = (text: string): number[] => [...text.replace(CODE, " ").matchAll(TICKET_REF)].map((m) => Number(m[1]));
const firstRequestOf = (s: Session) => s.runs[0]?.request ?? s.request;
// `ticket` BR-27: a development session, its first request a selo lane or its folder a selo worktree; never a research, a
// recette, a landing nor an agent.
const isDevSession = (s: Session) => !s.isResearch && !s.isRecette && !s.isLanding && !s.isDevAgent && !s.isBugMonitor && (WORK_COMMAND.test(firstRequestOf(s)) || worktreeKeyOf(s.folder) !== null);
// `ticket` BR-27: a session still at work: listed, neither ended, « Job done », « Arrêtée » nor archived.
export const isAtWork = (s: Session | undefined): boolean => s !== undefined && isLive(s) && !s.isStopped && s.state !== "job-done" && s.state !== "stopped";

// `ticket` BR-32: the worktree whose test was abandoned, null once the ticket was launched again or a session was recorded.
const abandonedWorktreeOf = (t: StoredTicket): string | null => {
  const last = t.history.filter((h) => h.kind === "launched" || h.kind === "session" || (h.kind === "status" && h.reason === "abandoned")).at(-1);
  return last?.reason === "abandoned" ? (last.worktree ?? null) : null;
};

// `ticket` BR-29: delivered, by its landing or marked so without a merge.
export const isDelivered = (t: StoredTicket) => t.landed !== null || (t.deliveredAt ?? null) !== null;
// BR-07: « Mergé » as the board reads it: delivered, stored « Livré », or its session's step (`session` BR-91) by `steps`,
// each launched ticket's step as read.
export type ReadSteps = ReadonlyMap<number, { step: string }>;
export const isMergedRead = (t: StoredTicket, steps: ReadSteps = new Map()): boolean => t.status === "done" || isDelivered(t) || steps.get(t.id)?.step === "merged";
// BR-07: set back by hand before BR-29, its hand-off kept.
const isSetBack = (t: StoredTicket) => t.isStatusManual && (t.status === "new" || t.status === "accepted");
const linkWorkOf = (t: StoredTicket): TicketLink["work"] => (isMergedRead(t) ? "merged" : t.handedAt === null || t.status === "archived" || isSetBack(t) ? null : "open");
// `ticket` BR-11: every session a ticket recorded, its research and earlier sessions included.
const recordedBy = (t: StoredTicket): Set<string> =>
  new Set([...(t.sessionId === null ? [] : [t.sessionId]), ...(t.researchSessionId === null ? [] : [t.researchSessionId]), ...t.history.flatMap((h) => ((h.kind === "session" || h.kind === "research") && h.to !== null ? [h.to] : []))]);

// `ticket` BR-27: the sessions waiting to attach to each ticket of the project, with why: a development session citing it
// (`cite`), or one started after its session in that session's worktree (`resume`). `atWork`: whether a ticket's own
// session still works, so that a candidate waits for the person. `sessions`: the project's, the candidates; `everyone`: every
// listed session, where a ticket's own session is found, a ticket handed on running it in another project (BR-19).
// `isResume`: of its session's worktree too, whatever `reason` says.
export type Candidate = { session: Session; reason: "cite" | "resume"; isResume: boolean };
export function candidatesOf(tickets: StoredTicket[], sessions: Session[], everyone: Session[] = sessions, steps: ReadSteps = new Map()): Map<number, Candidate[]> {
  const byId = new Map(everyone.map((s) => [s.id, s]));
  const recorded = new Map<string, number>();
  for (const t of tickets) for (const id of recordedBy(t)) recorded.set(id, t.id);
  const orchestrators = new Set([...everyone.filter((s) => s.isOrchestrator && !s.isDevAgent).map((s) => s.id), ...tickets.flatMap((t) => (t.launchMode === "orchestrator" && t.sessionId !== null ? [t.sessionId] : []))]);
  const open = tickets.filter((t) => t.status !== "archived" && !isMergedRead(t, steps));
  const result = new Map<number, Candidate[]>();
  for (const s of sessions) {
    if (recorded.has(s.id) || !isDevSession(s) || (s.parentId !== null && orchestrators.has(s.parentId))) continue;
    const cited = new Set([...citedTicketsOf(s.name ?? ""), ...citedTicketsOf(firstRequestOf(s))]);
    const worktree = worktreeKeyOf(s.folder);
    for (const t of open) {
      if ((t.refusedSessionIds ?? []).includes(s.id)) continue;
      const own = t.sessionId === null ? undefined : byId.get(t.sessionId);
      const isResume = worktree !== null && own !== undefined && worktreeKeyOf(own.folder) === worktree && s.createdAt > own.createdAt;
      // A session older than the ticket cites another « #n » (a pull request, an earlier list's number).
      const isCite = cited.has(t.id) && Date.parse(s.createdAt) >= Date.parse(t.createdAt);
      if (!isCite && !isResume) continue;
      result.set(t.id, [...(result.get(t.id) ?? []), { session: s, reason: isCite ? "cite" : "resume", isResume }]);
    }
  }
  return result;
}

// `ticket` BR-11: a ticket a session is linked to, by its number and title.
// BR-31: `root`, the base checkout holding it, `sessionId` and `isTested` as it stores them; `isLanded`, its work landed.
// `session` BR-117: `work`, `open` once launched, neither merged nor archived; `isDelivered`,
// marked « Livré » without a merge (BR-29); `childIds`, an orchestrator's children (BR-24).
export type TicketLink = { work: "open" | "merged" | null; isDelivered: boolean; childIds: string[]; id: number; title: string; root: string; sessionId: string | null; isTested: boolean | undefined; isLanded: boolean };

// `ticket` BR-11: each session's ticket over the given base checkouts' files, for its title (`session` BR-75), the one that recorded it last (its history's
// `session` and `research` events, its dev session at its hand-off, its research at its creation); a deleted ticket
// (BR-13) is gone from its file, a ticket handed on (BR-19) read in its own project's. Each file read again only when it
// changes; one that cannot be read links nothing.
export function createTicketLinkReader() {
  const cache = new Map<string, { stamp: string; tickets: StoredTicket[] }>();
  const ticketsAt = (root: string): StoredTicket[] => {
    let stamp: string;
    try {
      const stat = statSync(seloPath(root, TICKETS_FILE));
      stamp = `${String(stat.mtimeMs)}:${String(stat.size)}`;
    } catch {
      cache.delete(root);
      return [];
    }
    const kept = cache.get(root);
    if (kept?.stamp === stamp) return kept.tickets;
    let tickets: StoredTicket[] = [];
    try {
      tickets = ticketsOf(readDoc(root));
    } catch {
      // Read as no ticket: the board names the unreadable file (BR-01).
    }
    cache.set(root, { stamp, tickets });
    return tickets;
  };
  return (roots: readonly string[]): Map<string, TicketLink> => {
    const newest = new Map<string, { link: TicketLink; at: string }>();
    for (const root of new Set(roots)) {
      for (const t of ticketsAt(root)) {
        // `session` BR-75: an orchestrator's child (BR-24) keeps its own title, not its ticket's.
        const children = new Set(childrenOf(t));
        const recorded = [
          ...t.history.flatMap((h) => ((h.kind === "session" || h.kind === "research") && h.to !== null && !children.has(h.to) ? [{ sessionId: h.to, at: h.at }] : [])),
          ...(t.sessionId === null ? [] : [{ sessionId: t.sessionId, at: t.handedAt ?? t.createdAt }]),
          ...(t.researchSessionId === null ? [] : [{ sessionId: t.researchSessionId, at: t.createdAt }]),
        ];
        for (const { sessionId, at } of recorded) {
          const known = newest.get(sessionId);
          if (known === undefined || at > known.at) newest.set(sessionId, { link: { id: t.id, title: t.title, root, sessionId: t.sessionId, isTested: t.isTested, isLanded: t.landed !== null, work: linkWorkOf(t), isDelivered: t.deliveredAt != null, childIds: [...children] }, at });
        }
      }
    }
    return new Map([...newest].map(([sessionId, { link }]) => [sessionId, link]));
  };
}
export type TicketLinkReader = ReturnType<typeof createTicketLinkReader>;

export function createTicketService({
  sharedReads,
  projects,
  bugs,
  links,
  sessionsById,
  isWorkOnBase,
  devAgents,
  research,
  deepen,
  runner,
  appSettings,
  attachments,
  orchestrators,
  projectIds,
  listed,
  stopSession,
  steps,
  reviews,
  testQueue,
  clock,
  estimateRuns,
  estimateTimeoutMs = ESTIMATE_TIMEOUT_MS,
  intakeTimeoutMs = INTAKE_TIMEOUT_MS,
}: {
  sharedReads: Pick<SharedReads, "fresh">;
  projects: {
    rootOf(id: string): string;
    ideas(id: string): Idea[];
    landings(id: string): { entries: (Pick<LandingEntryFile, "worktree" | "branch" | "path" | "sha" | "readyAt" | "review" | "isReviewUnreadable"> & { sessionId: string | null })[] };
    projectIdsHolding(folders: string[]): (string | null)[];
  };
  // BR-04: the bug list, read in Selo Ops' own project only.
  bugs: { list(): Promise<BugsResponse> };
  // BR-08: the changelog's entries with their landing commit and session.
  links: (projectId: string) => Promise<Sources["links"]>;
  // BR-15, BR-18: the export's sessions, read once per call.
  sessionsById: () => ReadonlyMap<string, SessionFacts>;
  // `session` BR-91: whether a session's commits are on the project's base branch; null when git cannot say.
  isWorkOnBase: (projectId: string, sessionId: string, commits: SessionFacts["commits"]) => Promise<boolean | null>;
  // `project` BR-20: the entries' commits validated (`entryKeyOf`); BR-29: a correction sent as `session` BR-94's, the text
  // alone, while its session's review waits.
  reviews?: { validated(): readonly string[]; correct(sessionId: string, text: string): Promise<void> };
  // BR-15: `heldTickets`, the tickets of the project whose work waits unsent behind its dev agent's question or pause, or
  // whose launch is held behind another work's session; BR-29: `forgetLaunches`, those launches forgotten.
  devAgents: {
    handOff(projectId: string, input: DevAgentWork): Promise<{ devAgentId: string }>;
    heldTickets(projectId: string): Promise<ReadonlyMap<number, HeldTicket>>;
    forgetLaunches(projectId: string, ticketIds: number[]): Promise<void>;
  };
  // `subject`: what the research's name says it is about (`researcher` BR-10).
  research: (projectId: string, text: string, followsSessionId: string | null, subject: string) => Promise<{ agentSessionId: string | null }>;
  // BR-10: the deepening sent to the earlier research as a reply, the session it went on in; null when that session is gone.
  deepen: (projectId: string, sessionId: string, text: string) => Promise<{ agentSessionId: string | null } | null>;
  runner: QuestionRunner;
  appSettings: { read(key: string): Promise<unknown> };
  // BR-14: a ticket's attached files, held by Selo Ops.
  attachments: Pick<AttachmentService, "describe" | "referencesOf" | "pathOf">;
  // BR-24, BR-25: the orchestrators Selo Ops starts for tickets; `resume` false when the orchestrator is gone (out of the
  // export, archived, its folder gone); `isBusy` while it holds its children's events unsent or works chained.
  orchestrators: {
    launch(projectId: string, input: LaunchSession): Promise<{ sessionId: string | null }>;
    resume(sessionId: string, prompt: string): Promise<boolean>;
    isBusy(sessionId: string): Promise<boolean>;
  };
  // BR-24: every project, an orchestrator's ticket possibly held by another one than its children's (BR-19).
  projectIds: () => string[];
  // BR-27, BR-30: the sessions as the sessions list gives them, for the sessions waiting to attach and a reply's refusal.
  listed: () => Promise<Session[]>;
  // BR-29: a session stopped as « Arrêter » does (`sessions-live` FR-64).
  stopSession: (sessionId: string) => Promise<void>;
  // `session` BR-91, BR-92: the step each session's work reached and its returns from « Review ».
  steps: SessionStepRepository;
  // BR-31: whether a project's « File de test » is on, why a finished branch's choice is fixed, the sessions' own choices.
  // BR-32: the branch under test in a project's checkout and its problems (`project` BR-61).
  testQueue: { isOn(projectId: string): boolean; locksOf: TestQueueService["locksOf"]; choices: SessionTestChoiceRepository; underTest: UnderTest; report(projectId: string, worktree: string, text: string): Promise<unknown> };
  clock: Clock;
  estimateRuns: Set<string>;
  estimateTimeoutMs?: number;
  intakeTimeoutMs?: number;
}) {
  // shortcut: in memory, as the to-do estimates (`todo` BR-02); enough for one API process.
  const estimating = new Set<string>();
  const launching = new Set<string>();
  const keyOf = (root: string, id: number) => `${root}\u0000${String(id)}`;
  const now = () => clock.now().toISOString();
  // BR-25: a child of an orchestrator's ticket at work: listed, not ended, neither done nor stopped; or recorded less than
  // STALL_MS ago and not listed yet, as a ticket's own session (BR-15).
  const isChildAtWork = (t: StoredTicket, sessions: ReadonlyMap<string, SessionFacts>) =>
    t.history.some((h) => {
      if (h.kind !== "session" || h.from === null || h.to === null || t.launchMode !== "orchestrator") return false;
      const s = sessions.get(h.to);
      return s === undefined ? clock.now().getTime() - Date.parse(h.at) < STALL_MS : s.state === "live" && s.phase !== "job-done" && s.phase !== "stopped";
    });
  const isOrchestratorWaiting = (t: StoredTicket, sessions: ReadonlyMap<string, SessionFacts>) => {
    const s = t.launchMode === "orchestrator" && t.sessionId !== null ? sessions.get(t.sessionId) : undefined;
    return s?.state === "live" && s.phase === "awaiting-answer";
  };
  const isWorking = (sessions: ReadonlyMap<string, SessionFacts>, id: string | null) => {
    const s = id === null ? undefined : sessions.get(id);
    return s?.state === "live" && s.phase !== "job-done" && s.phase !== "stopped";
  };
  // BR-07: handed (BR-06) or a session attached (BR-27, BR-28), neither archived nor delivered; a ticket set back by hand
  // before BR-29, its hand-off kept, reads as not launched while nothing of it works.
  const isLaunched = (t: StoredTicket, sessions: ReadonlyMap<string, SessionFacts>) => {
    // « Livré » by the bug list (BR-05), its landing, or by hand before BR-29 (BR-30 lists the latter).
    if (t.handedAt === null || t.status === "archived" || t.status === "done" || isDelivered(t)) return false;
    return !isSetBack(t) || isWorking(sessions, t.sessionId) || isChildAtWork(t, sessions);
  };
  // BR-07: the status computed on each read, a launched ticket's its session's step (`session` BR-91, BR-92): « Cadrage »
  // while no session started yet, « Review » only while its work waits, « Mergé » once its session's job is done on the base
  // branch; an orchestrator's by its children (BR-25). A status stored before the steps (« En cours », « Prêt à merger ») or by
  // hand beyond « À trier », « Accepté » and « Archivé » before BR-29 reads « À lancer » when the ticket is not launched, a
  // bug of the bug list « lancé » « Construction » (BR-05) (« Livré » kept: BR-30 lists it).
  const statusOf = (t: StoredTicket, waiting: ReadonlyMap<number, unknown>, sessions: ReadonlyMap<string, SessionFacts>, steps: Steps = new Map()): ReadStatus => {
    if (t.status === "archived") return "archived";
    if (isDelivered(t)) return "done";
    if (isLaunched(t, sessions)) {
      if (t.launchMode === "orchestrator") {
        const isAtWork = isChildAtWork(t, sessions) || sessions.get(t.sessionId ?? "")?.phase === "working";
        if (waiting.has(t.id)) return isAtWork ? "building" : "review";
        return childrenOf(t).length === 0 ? "framing" : "building";
      }
      if (t.sessionId === null) return "framing";
      const step = steps.get(t.id)?.step;
      if (step === "merged") return "done";
      if (step === "review" || step === undefined) return waiting.has(t.id) ? "review" : "building";
      return step;
    }
    if (t.isStatusManual && (t.status === "in_progress" || t.status === "ready")) return "accepted";
    return t.status === "in_progress" ? "building" : t.status === "ready" ? "accepted" : t.status;
  };
  // BR-15: a launched ticket (a `launched` or `session` event), not landed, whose session runs nowhere: its work held
  // unsent or its launch held (`held`, at once), none started STALL_MS after the hand-off, one ended, « Job done » or « Arrêtée » with no
  // landing entry waiting, or one the export no longer has (a session not listed yet gets STALL_MS from its record).
  // `session` BR-91: a session whose job is done on the base branch is « Mergé », never stalled.
  // BR-15: its held launch still waits: no session of it at work, nor recorded since the launch was held or given back; an
  // orchestrator's ticket follows its orchestrator (BR-25).
  const isQueued = (t: StoredTicket, { at }: HeldTicket, sessions: ReadonlyMap<string, SessionFacts>) =>
    t.launchMode !== "orchestrator" && !isWorking(sessions, t.sessionId) && !(at !== null && t.history.some((h) => h.kind === "session" && h.at >= at));
  const stallsOf = (tickets: StoredTicket[], waiting: ReadonlyMap<number, unknown>, held: ReadonlyMap<number, HeldTicket> = new Map(), steps: Steps = new Map()): Map<number, Stall> => {
    const stalls = new Map<number, Stall>();
    const sessions = sessionsById();
    for (const t of tickets) {
      if (t.landed !== null || waiting.has(t.id) || steps.get(t.id)?.step === "merged") continue;
      const isHanded = isLaunched(t, sessions) && t.history.some((h) => h.kind === "launched" || h.kind === "session");
      const hold = held.get(t.id);
      // A held launch holds a ticket never handed from the board too, its dev agent having launched it by itself.
      const isOpen = t.status !== "archived" && t.status !== "done" && !isDelivered(t);
      if (hold !== undefined && (hold.isLaunch ? isOpen && isQueued(t, hold, sessions) : isHanded && t.sessionId === null)) {
        stalls.set(t.id, hold.stall);
        continue;
      }
      if (!isHanded) continue;
      // BR-25: an orchestrator waiting on the person holds its ticket; one whose turn ended never stalls while a child runs.
      if (isOrchestratorWaiting(t, sessions)) {
        stalls.set(t.id, "orchestrator_waiting");
        continue;
      }
      if (isChildAtWork(t, sessions)) continue;
      // BR-32: at once, its session's turn over since the branch was registered.
      if (abandonedWorktreeOf(t) !== null && !isWorking(sessions, t.sessionId)) {
        stalls.set(t.id, "test_abandoned");
        continue;
      }
      const state = t.sessionId === null ? null : (sessions.get(t.sessionId)?.state ?? null);
      // BR-25: an orchestrator done with its turn stalls only once it ended.
      if (state === "live" && (t.launchMode === "orchestrator" || isWorking(sessions, t.sessionId))) continue;
      // BR-25: an orchestrator resumed through a reply reads ended until the export sees it again: STALL_MS of grace.
      if ((state === "ended" || state === "live") && !(t.launchMode === "orchestrator" && clock.now().getTime() - Date.parse(t.handedAt ?? "") < STALL_MS)) {
        stalls.set(t.id, "session_ended");
        continue;
      }
      const since = Math.max(Date.parse(t.handedAt ?? ""), ...t.history.filter((h) => h.kind === "session").map((h) => Date.parse(h.at)));
      if (clock.now().getTime() - since >= STALL_MS) stalls.set(t.id, t.sessionId === null ? "no_session" : "session_gone");
    }
    return stalls;
  };
  // BR-19: the other projects its tickets' sessions run in, handed on there (`dev-agent` BR-14).
  const elsewhereOf = (projectId: string, tickets: StoredTicket[]): string[] => [...new Set(tickets.flatMap((t) => (t.workProjectId != null && t.workProjectId !== projectId && t.landed === null && t.status !== "archived" ? [t.workProjectId] : [])))];
  // A project gone from the export holds no landing.
  const landingsOf = (projectId: string) => {
    try {
      return projects.landings(projectId).entries.map((e) => ({ ...e, projectId }));
    } catch {
      return [];
    }
  };
  // BR-18: the landing entry holding each ticket's work, by the ticket's number; BR-19: in the projects its tickets were
  // handed on to too, that project named (null for its own).
  // `readyAt`: when the entry became ready (`session` BR-92).
  // `isHeld`, `review`: « Retenu » by its review (`project` BR-20).
  type Waiting = { worktree: string; branch: string; projectId: string | null; readyAt: string; isHeld: boolean; review: TicketView["review"] };
  const entriesOf = (projectId: string, tickets: StoredTicket[]) => [...projects.landings(projectId).entries.map((e) => ({ ...e, projectId: null })), ...elsewhereOf(projectId, tickets).flatMap(landingsOf)];
  const waitingOf = (projectId: string, tickets: StoredTicket[], entries: ReturnType<typeof entriesOf> = entriesOf(projectId, tickets)): Map<number, Waiting> => {
    const sessions = sessionsById();
    const waiting = new Map<number, Waiting>();
    const validated = new Set(reviews?.validated() ?? []);
    for (const e of entries) {
      const ticket = ticketOfWork(tickets, sessions, { sessionId: e.sessionId, worktree: pathKey(e.path), at: e.readyAt });
      if (ticket !== undefined && !waiting.has(ticket.id)) {
        waiting.set(ticket.id, { worktree: e.worktree, branch: e.branch, projectId: e.projectId, readyAt: e.readyAt, isHeld: isEntryHeld(e, validated), review: e.review === null ? null : { kind: e.review.kind, reason: e.review.reason } });
      }
    }
    return waiting;
  };
  // BR-32: the ticket holding a landing entry's work, in whichever project (BR-19); null for a work without one.
  const holderOfEntry = (projectId: string, worktree: string): { root: string; id: number } | null => {
    for (const holder of new Set([projectId, ...projectIds()])) {
      try {
        const root = projects.rootOf(holder);
        const found = [...waitingOf(holder, ticketsOf(readDoc(root)))].find(([, w]) => w.worktree === worktree && (w.projectId ?? holder) === projectId);
        if (found !== undefined) return { root, id: found[0] };
      } catch {
        // A project gone, or whose tickets cannot be read.
      }
    }
    return null;
  };
  // `session` BR-91, BR-92: each launched ticket's session observed, the step it reached and its returns kept in Selo Ops'
  // data; a session attached in place of one that reached « Review » starts from that one's count; a session not in the
  // export yet is not observed (« Cadrage » from its launch, as a ticket with no session yet). An orchestrator's ticket
  // reads its children (BR-25) and keeps no passage.
  const stepsOf = async (projectId: string, tickets: StoredTicket[], waiting: ReadonlyMap<number, Waiting>, sessions: ReadonlyMap<string, SessionFacts>): Promise<Map<number, { step: WorkStep; passage: number }>> => {
    const followed = tickets.filter((t) => t.sessionId !== null && t.launchMode !== "orchestrator" && isLaunched(t, sessions));
    const result = new Map<number, { step: WorkStep; passage: number }>();
    if (followed.length === 0) return result;
    const ids = new Set(followed.flatMap((t) => [t.sessionId ?? "", ...t.history.flatMap((h) => (h.kind === "session" && h.to !== null ? [h.to] : []))]));
    const rows = new Map((await steps.list([...ids])).map((r) => [r.sessionId, r]));
    const changed = new Map<string, SessionStepRow>();
    for (const t of followed) {
      const sessionId = t.sessionId ?? "";
      const facts = sessions.get(sessionId);
      const kept = rows.get(sessionId);
      const prior = kept === undefined ? [...t.history].reverse().find((h) => h.kind === "session" && h.to !== null && h.to !== sessionId && rows.has(h.to)) : undefined;
      const prev = kept ?? seededStep(sessionId, prior?.to == null ? undefined : rows.get(prior.to), now());
      const w = waiting.get(t.id);
      // git cannot say: the folder it runs in decides, a worktree's work landing only through its changelog entry.
      const isMerged = async (f: SessionFacts) =>
        w === undefined && prev?.step !== "merged" && f.phase === "job-done" && f.commits.length > 0 && ((await isWorkOnBase(t.workProjectId ?? projectId, sessionId, f.commits)) ?? f.worktree === null);
      const next =
        facts === undefined
          ? prev
          : nextStep(sessionId, prev, {
              run: facts.run ?? null,
              isMerged: await isMerged(facts),
              waitingSince: w?.readyAt ?? null,
              now: now(),
            });
      if (next !== undefined && next !== kept) {
        changed.set(sessionId, next);
        rows.set(sessionId, next);
      }
      result.set(t.id, { step: (next?.step as WorkStep | undefined) ?? "framing", passage: (next?.returns ?? 0) + 1 });
    }
    if (changed.size > 0) await steps.save([...changed.values()]);
    return result;
  };
  // BR-25: the orchestrators' tickets whose work may read as landed: none of it waiting, no child at work, the
  // orchestrator neither at work nor waiting on the person, nor holding its children's events unsent or works chained.
  const settledOf = async (tickets: StoredTicket[], waiting: ReadonlyMap<number, Waiting>): Promise<Set<number>> => {
    const open = tickets.filter((t) => t.launchMode === "orchestrator" && t.sessionId !== null && t.landed === null);
    const settled = new Set<number>();
    if (open.length === 0) return settled;
    const sessions = sessionsById();
    for (const t of open) {
      const s = sessions.get(t.sessionId ?? "");
      const isAtWork = s?.state === "live" && (s.phase === "working" || s.phase === "awaiting-answer");
      if (!waiting.has(t.id) && !isChildAtWork(t, sessions) && !isAtWork && !(await orchestrators.isBusy(t.sessionId ?? ""))) settled.add(t.id);
    }
    return settled;
  };
  // BR-31: each ticket's choice, in the project its work runs in; a ticket launched as an orchestrator keeps it for the
  // children to come, whatever its works became.
  const testChoicesOf = async (projectId: string, tickets: StoredTicket[], waiting: ReadonlyMap<number, Waiting>, sessions: ReadonlyMap<string, SessionFacts>): Promise<ReadonlyMap<number, TestChoice>> => {
    const result = new Map<number, TestChoice>();
    const homeOf = (t: StoredTicket) => t.workProjectId ?? projectId;
    const on = new Set([...new Set(tickets.map(homeOf))].filter((id) => testQueue.isOn(id)));
    if (on.size === 0) return result;
    const kept = new Map((await testQueue.choices.list()).map((c) => [c.sessionId, c.isTested]));
    const locks = new Map<string, Awaited<ReturnType<TestQueueService["locksOf"]>>>();
    for (const id of on) locks.set(id, await testQueue.locksOf(id));
    for (const t of tickets) {
      const lockOf = locks.get(homeOf(t));
      if (lockOf === undefined) continue;
      const isOrchestrated = t.launchMode === "orchestrator";
      const w = isOrchestrated ? undefined : waiting.get(t.id);
      const own = t.sessionId === null ? undefined : sessions.get(t.sessionId);
      const isInCheckout = (own?.worktree ?? null) === null && (t.isOnCheckout === true || own?.phase === "job-done");
      if (w === undefined && !isOrchestrated && isInCheckout) continue;
      result.set(t.id, { isTested: t.isTested ?? kept.get(t.sessionId ?? "") ?? true, lock: w !== undefined ? lockOf(w) : t.landed === null ? null : "merging" });
    }
    return result;
  };
  // A ticket read with no fact of its work: just created, or its launch not recorded.
  const bareChoice = (projectId: string, t: StoredTicket): TestChoice | null => (testQueue.isOn(projectId) ? { isTested: t.isTested ?? true, lock: null } : null);
  type Facts = Pick<TicketView, "testChoice" | "status" | "passage" | "stall" | "queuedBehind" | "landingWorktree" | "landingProjectId" | "review" | "isHeld">;
  // `workbench` FR-76: the review waiting on the person: its session's current run's, else its held entry's.
  const reviewOf = (t: StoredTicket | undefined, w: Waiting | undefined, sessions: ReadonlyMap<string, SessionFacts>): Pick<TicketView, "review" | "isHeld"> => {
    const own = t?.sessionId == null ? undefined : sessions.get(t.sessionId)?.run?.review;
    const isHeld = w?.isHeld === true;
    const review = own != null ? { kind: own.kind, reason: own.reason } : isHeld ? (w?.review ?? null) : null;
    return { review, isHeld };
  };
  const heldOf = (projectId: string) => devAgents.heldTickets(projectId).catch(() => new Map<number, HeldTicket>());
  // BR-15: a ticket's stall, a queued one with the session it waits behind and that session's ticket.
  const stallOf = (id: number, stalls: ReadonlyMap<number, Stall>, held: ReadonlyMap<number, HeldTicket>, tickets: StoredTicket[]): Pick<TicketView, "stall" | "queuedBehind"> => {
    const stall = stalls.get(id) ?? null;
    const behind = stall === "queued" ? (held.get(id)?.behind ?? null) : null;
    return { stall, queuedBehind: behind && { ...behind, ticketId: tickets.find((t) => t.sessionId === behind.sessionId || childrenOf(t).includes(behind.sessionId))?.id ?? null } };
  };
  const factsOf = async (projectId: string, root: string, id: number): Promise<Facts> => {
    const held = await heldOf(projectId);
    const tickets = ticketsOf(readDoc(root));
    const waiting = waitingOf(projectId, tickets);
    const ticket = tickets.find((t) => t.id === id);
    const sessions = sessionsById();
    const steps = await stepsOf(projectId, ticket === undefined ? [] : [ticket], waiting, sessions);
    return {
      status: ticket === undefined ? "new" : statusOf(ticket, waiting, sessions, steps),
      passage: steps.get(id)?.passage ?? 1,
      ...stallOf(id, stallsOf(tickets, waiting, held, steps), held, tickets),
      landingWorktree: waiting.get(id)?.worktree ?? null,
      landingProjectId: waiting.get(id)?.projectId ?? null,
      ...reviewOf(ticket, waiting.get(id), sessions),
      testChoice: ticket === undefined ? null : ((await testChoicesOf(projectId, [ticket], waiting, sessions)).get(id) ?? null),
    };
  };
  const view = (root: string, t: StoredTicket, facts?: Facts): TicketView => ({
    ...t,
    isEstimating: estimating.has(keyOf(root, t.id)),
    ...(facts ?? { status: statusOf(t, new Map(), sessionsById()), passage: 1, stall: null, queuedBehind: null, landingWorktree: null, landingProjectId: null, testChoice: null, ...reviewOf(t, undefined, sessionsById()) }),
  });
  type TicketEvent = StoredTicket["history"][number];
  const event = (kind: TicketEvent["kind"], from: string | null = null, to: string | null = null, reason?: TicketEvent["reason"]) => ({ at: now(), kind, from, to, ...(reason === undefined ? {} : { reason }) });
  // BR-17: an idea becomes a dev, its fiche kept whole, its text as the description a dev shows when it has none.
  const asDev = (t: StoredTicket): Pick<StoredTicket, "type" | "fields"> => ({ type: "dev", fields: t.fields.description === undefined && t.fields.text !== undefined ? { ...t.fields, description: t.fields.text } : t.fields });

  // Read again before each write, read and written in one synchronous step, as the to-do list (`todo` BR-01).
  const update = (root: string, change: (doc: TicketDoc) => TicketDoc | null): TicketDoc => {
    const doc = readDoc(root);
    const next = change(doc);
    if (next === null) return doc;
    writeDoc(root, next);
    return next;
  };
  const replace = (doc: TicketDoc, ticket: StoredTicket): TicketDoc => ({
    ...doc,
    entries: doc.entries.map((e) => ((e as { id?: unknown }).id === ticket.id && ticketSchema.safeParse(e).success ? ticket : e)),
  });
  const find = (root: string, id: number): StoredTicket => {
    const ticket = ticketsOf(readDoc(root)).find((t) => t.id === id);
    if (ticket === undefined) throw new NotFoundError("Ticket", String(id));
    return ticket;
  };
  const change = (root: string, id: number, edit: (t: StoredTicket) => StoredTicket): StoredTicket => {
    let changed: StoredTicket | null = null;
    update(root, (doc) => {
      const current = ticketsOf(doc).find((t) => t.id === id);
      if (current === undefined) throw new NotFoundError("Ticket", String(id));
      changed = edit(current);
      return replace(doc, changed);
    });
    return changed as unknown as StoredTicket;
  };

  // `todo` BR-02, BR-03 on a dev ticket: written once it answers, unless the person chose a size.
  const estimate = async (root: string, ticket: StoredTicket): Promise<void> => {
    const key = keyOf(root, ticket.id);
    const sessionId = randomUUID();
    estimating.add(key);
    estimateRuns.add(sessionId);
    try {
      const { structuredOutput } = await runner.run({ cwd: tmpdir(), prompt: estimatePromptOf(ticket.title, ticket.fields.description ?? null), sessionId, signal: AbortSignal.timeout(estimateTimeoutMs), jsonSchema: ESTIMATE_JSON_SCHEMA });
      const size = parseEstimate(structuredOutput);
      if (size === null) return;
      update(root, (doc) => {
        const current = ticketsOf(doc).find((t) => t.id === ticket.id);
        return current === undefined || current.estimate?.isSizeChosen === true ? null : replace(doc, { ...current, estimate: estimateOf(size, null, false) });
      });
    } catch (error) {
      console.error(`ticket ${String(ticket.id)} not estimated:`, error instanceof Error ? error.message : error);
    } finally {
      estimating.delete(key);
      estimateRuns.delete(sessionId);
    }
  };

  const blank = (id: number, fields: Partial<StoredTicket> & Pick<StoredTicket, "type" | "title">): StoredTicket => ({
    id,
    status: "new",
    isStatusManual: false,
    fields: {},
    estimate: null,
    intake: "manual",
    rawText: null,
    suggestedType: null,
    source: null,
    createdAt: now(),
    handedAt: null,
    sessionId: null,
    landed: null,
    researchSessionId: null,
    history: [],
    ...fields,
  });

  // BR-04, BR-05, BR-08: the ideas, to-do items and bugs not read yet become tickets; the bug list and the landed works
  // move theirs. Null when nothing changed, so that a read writes nothing.
  const synced = (doc: TicketDoc, sources: Sources): TicketDoc | null => {
    const tickets = ticketsOf(doc);
    const known = new Set([...doc.removed, ...tickets.flatMap((t) => (t.source === null ? [] : [`${t.source.kind}:${t.source.key}`]))]);
    let next = doc.next;
    const added: StoredTicket[] = [];
    const add = (source: StoredTicket["source"] & object, make: (id: number) => StoredTicket) => {
      if (known.has(`${source.kind}:${source.key}`)) return;
      added.push(make(next++));
    };
    for (const idea of sources.ideas) {
      const text = idea.text.trim();
      const title = idea.title?.trim() || (text === "" ? `Idée du ${idea.date}` : cutTitle(text));
      add({ kind: "idea", key: ideaKeyOf(idea) }, (id) =>
        blank(id, { type: "idea", title: title.slice(0, 200), fields: { ...(text === "" ? {} : { text }), ...(idea.scope ? { scope: idea.scope } : {}) }, intake: "import", source: { kind: "idea", key: ideaKeyOf(idea) }, createdAt: `${idea.date}T00:00:00.000Z`, history: [event("created", null, "new")] }),
      );
    }
    for (const item of sources.todos) {
      const status = item.launchedOn === null ? "accepted" : "in_progress";
      add({ kind: "todo", key: item.id }, (id) =>
        blank(id, {
          type: "dev",
          status,
          title: item.title,
          fields: item.description === null ? {} : { description: item.description },
          estimate: estimateOf(item.size, item.duration, item.isSizeChosen),
          intake: "import",
          source: { kind: "todo", key: item.id },
          handedAt: item.launchedOn === null ? null : `${item.launchedOn}T00:00:00.000Z`,
          history: [event("created", null, status)],
        }),
      );
    }
    for (const bug of sources.bugs) {
      const status = BUG_STATUS[bug.status] ?? "new";
      add({ kind: "bug", key: bug.id }, (id) =>
        blank(id, { type: "bug", status, title: bug.title.slice(0, 200), fields: { observed: bug.description.slice(0, 2000), evidence: bug.evidence.slice(0, 8000) }, intake: "import", source: { kind: "bug", key: bug.id }, createdAt: bug.createdAt, history: [event("created", null, status)] }),
      );
    }
    let isChanged = added.length > 0;
    // BR-18: the works landed under another session of a ticket's worktree.
    const sessions = sources.links === null ? new Map<string, SessionFacts>() : sessionsById();
    const linkOf = new Map<number, NonNullable<Sources["links"]>[number]>();
    for (const l of sources.links ?? []) {
      const ticket = l.sha === null || l.sessionId === null ? undefined : ticketOfWork(tickets, sessions, { sessionId: l.sessionId, worktree: sessions.get(l.sessionId)?.worktree ?? null, at: l.at });
      // BR-25: an orchestrator's ticket, reopened by a later child, lands with its newest work.
      const known = ticket === undefined ? undefined : linkOf.get(ticket.id);
      if (ticket !== undefined && (known === undefined || (ticket.launchMode === "orchestrator" && (l.at ?? "") > (known.at ?? "")))) linkOf.set(ticket.id, l);
    }
    const moved = tickets.map((t) => {
      let ticket = t;
      const bug = t.source?.kind === "bug" ? sources.bugs.find((b) => b.id === t.source?.key) : undefined;
      const bugStatus = bug === undefined ? null : BUG_STATUS[bug.status];
      // BR-26: an archived ticket moves only by hand.
      if (!t.isStatusManual && t.status !== "archived" && bugStatus != null && bugStatus !== t.status) ticket = { ...ticket, status: bugStatus, history: [...ticket.history, event("status", t.status, bugStatus)] };
      const link = t.sessionId === null || t.landed !== null ? undefined : t.launchMode === "orchestrator" ? linkOf.get(t.id) : (sources.links?.find((l) => l.sessionId === t.sessionId && l.sha !== null) ?? linkOf.get(t.id));
      if (link?.sha != null && (t.launchMode !== "orchestrator" || sources.settled.has(t.id))) {
        ticket = { ...ticket, landed: { sha: link.sha, at: link.at }, history: [...ticket.history, event("landed", null, link.sha)] };
        if (!ticket.isStatusManual && ticket.status !== "archived") ticket = { ...ticket, status: "done" };
      }
      if (ticket !== t) isChanged = true;
      return ticket;
    });
    if (!isChanged) return null;
    const byId = new Map(moved.map((t) => [t.id, t]));
    return { ...doc, next, entries: [...doc.entries.map((e) => byId.get((e as { id?: number }).id ?? -1) ?? e), ...added] };
  };

  // BR-27: the listed sessions whose folder the project holds (`own`), and every listed one (`all`, where a ticket's own
  // session is found, BR-19); none when the list cannot be read.
  type Listed = { own: Session[]; all: Session[] };
  const projectSessionsOf = async (projectId: string): Promise<Listed> => {
    const all = await listed().catch(() => [] as Session[]);
    const holders = projects.projectIdsHolding(all.map((s) => s.folder));
    return { own: all.filter((_, i) => holders[i] === projectId), all };
  };
  // BR-27: a session recorded on the ticket as BR-06's is, its step from it, its history saying why; an orchestrator's mode kept
  // only for a resume of its orchestrator.
  const attached = (t: StoredTicket, c: Candidate): StoredTicket => {
    const rest = { ...t };
    if (c.reason !== "resume") delete rest.launchMode;
    return {
      ...rest,
      sessionId: c.session.id,
      workProjectId: null,
      handedAt: t.handedAt ?? now(),
      status: "in_progress",
      isStatusManual: false,
      history: [...t.history, ...(t.status === "in_progress" ? [] : [event("status", t.status, "building")]), event("session", null, c.session.id, c.reason)],
    };
  };
  // BR-27: each ticket's only candidate attached by itself once the ticket's own session no longer works (a session not
  // listed yet, recorded less than STALL_MS ago, still counting as at work); a session candidate of several tickets waits, as
  // does one that only cites a ticket whose work is committed or waits in « File de merge » (`waiting`).
  const attachIn = (root: string, { own: sessions, all }: Listed, steps: ReadSteps, waiting: ReadonlyMap<number, Waiting>, facts: ReadonlyMap<string, SessionFacts>): TicketDoc =>
    update(root, (doc) => {
      const tickets = ticketsOf(doc);
      const candidates = candidatesOf(tickets, sessions, all, steps);
      const counts = new Map<string, number>();
      for (const list of candidates.values()) for (const c of list) counts.set(c.session.id, (counts.get(c.session.id) ?? 0) + 1);
      const byId = new Map(all.map((s) => [s.id, s]));
      let next: TicketDoc | null = null;
      for (const [id, list] of candidates) {
        const c = list[0];
        const t = tickets.find((x) => x.id === id);
        if (list.length !== 1 || c === undefined || t === undefined || counts.get(c.session.id) !== 1) continue;
        const own = t.sessionId === null ? undefined : byId.get(t.sessionId);
        const lastRecord = Math.max(Date.parse(t.handedAt ?? ""), ...t.history.filter((h) => h.kind === "session").map((h) => Date.parse(h.at)));
        const hasWork = waiting.has(id) || [t.sessionId, ...t.history.map((h) => (h.kind === "session" ? h.to : null))].some((s) => s !== null && (facts.get(s)?.commits.length ?? 0) > 0);
        if (hasWork && !c.isResume) continue;
        if (isAtWork(own) || (t.sessionId !== null && own === undefined && clock.now().getTime() - lastRecord < STALL_MS)) continue;
        next = replace(next ?? doc, attached(t, c));
      }
      return next;
    });
  // BR-30: the tickets out of sync with their session, each with its fixes.
  const gapsOf = (tickets: StoredTicket[], stalls: ReadonlyMap<number, Stall>, { own: sessions, all }: Listed, steps: ReadSteps): TicketGap[] => {
    const gaps: TicketGap[] = [];
    const open = tickets.filter((t) => t.status !== "archived");
    for (const t of open) {
      const stall = stalls.get(t.id) ?? null;
      if (stall !== null && stall !== "orchestrator_waiting" && !(TICKET_HOLDS as readonly string[]).includes(stall)) {
        const own = all.find((s) => s.id === t.sessionId);
        gaps.push({ ticketId: t.id, kind: "stalled", stall, sessionId: t.sessionId, fixes: [own?.replyBlock === null && stall !== "test_abandoned" ? "resume" : "relaunch", "deliver"] });
      }
      if (t.status === "done" && t.isStatusManual && !isDelivered(t)) gaps.push({ ticketId: t.id, kind: "undelivered", stall: null, sessionId: null, fixes: ["deliver", "reopen"] });
    }
    for (const [id, list] of candidatesOf(tickets, sessions, all, steps)) for (const c of list) gaps.push({ ticketId: id, kind: "attach", stall: null, sessionId: c.session.id, fixes: ["attach", "refuse"] });
    return gaps;
  };
  // BR-29: its session and its children at work stopped as « Arrêter » does; a session at work that cannot be stopped
  // refuses the move before anything stops.
  const stopAll = async (t: StoredTicket): Promise<void> => {
    if (t.sessionId === null) return;
    const all = await listed();
    const children = new Set(childrenOf(t));
    const own = all.find((s) => s.id === t.sessionId);
    if (isAtWork(own) && own?.canStop !== true) throw new ConflictError("not_stoppable", `Session ${t.sessionId} works and cannot be stopped from Selo Ops`);
    const targets = all.filter((s) => s.canStop && (s.id === t.sessionId || ((s.parentId === t.sessionId || children.has(s.id)) && isAtWork(s))));
    for (const s of targets) await stopSession(s.id);
  };
  // BR-29: the hand-off cleared, its sessions kept in its history (BR-09, BR-11).
  const unhanded = (t: StoredTicket): StoredTicket => {
    const rest = { ...t };
    delete rest.launchMode;
    return { ...rest, handedAt: null, sessionId: null, workProjectId: null };
  };

  // BR-31: an orchestrator's child starts with its ticket's choice, then has its own; the child recorded whatever this does.
  const childStarts = async (sessionId: string, isTested: boolean | undefined): Promise<void> => {
    if (isTested === undefined) return;
    await testQueue.choices.save({ sessionId, isTested }).catch((error: unknown) => console.error("test choice of the child not recorded:", error instanceof Error ? error.message : error));
  };

  // BR-14: the references of its files follow the request, room kept for them within the work's bound.
  // BR-32: `goesOn`, where an abandoned work goes on.
  const requestOf = (t: StoredTicket, goesOn: string | null = null): string => {
    const after = [goesOn ?? "", attachments.referencesOf((t.attachments ?? []).map((a) => a.id)).join("\n")].filter((p) => p !== "").join("\n\n");
    return after === "" ? textOf(t, 9_900) : `${textOf(t, 9_900 - after.length - 2)}\n\n${after}`;
  };
  const textOf = (t: StoredTicket, max: number): string => {
    const f = t.fields;
    const parts =
      t.type === "bug"
        ? [
            f.description,
            t.reportedSessionId &&
              `Reported from the session ${t.reportedSessionId}${t.reportedProject ? ` of the project ${t.reportedProject}` : ""}: read it through Selo Ops (its entry and its conversation).`,
            f.steps && `Steps to reproduce:\n${f.steps}`,
            f.expected && `Expected: ${f.expected}`,
            f.observed && `Observed: ${f.observed}`,
            f.where && `Where: ${f.where}`,
            f.evidence && `Evidence:\n${f.evidence}`,
            "Reproduce it first, then fix it.",
          ]
        : t.type === "idea"
          ? [f.text ?? f.description, f.scope && `Scope: ${f.scope}`]
          : [f.description ?? f.text];
    const request = parts.filter((p): p is string => typeof p === "string" && p.trim() !== "").join("\n\n");
    return (request === "" ? t.title : request).slice(0, max);
  };

  const service = {
    // `workbench` FR-42; `ticket` BR-26: `open` leaves the archived tickets out, `archived` returns them alone.
    // Whoever asks, it attaches sessions and saves their steps: never from a run a page's polls read a moment ago.
    list: (projectId: string, scope: "open" | "archived" | "all" = "all") => sharedReads.fresh(async (): Promise<TicketsResponse> => {
      const root = projects.rootOf(projectId);
      const before = readDoc(root);
      const bugList = await bugs.list().catch(() => null);
      const isSeloOps = bugList?.seloOpsProject?.id === projectId;
      const needsLinks = ticketsOf(before).some((t) => t.sessionId !== null && t.landed === null && t.status !== "archived");
      // BR-18: the entries as they stood before git says what landed: one that lands meanwhile still waits in this read, never
      // gone with no landing.
      const entries = entriesOf(projectId, ticketsOf(before));
      const sources: Sources = {
        ideas: projects.ideas(projectId),
        todos: itemsOf(readTodos(root)),
        bugs: isSeloOps ? (bugList?.bugs ?? []) : [],
        // BR-19: with the changelogs of the projects its tickets were handed on to, one that fails reading as none.
        links: needsLinks ? await links(projectId).then(async (own) => own && [...own, ...(await Promise.all(elsewhereOf(projectId, ticketsOf(before)).map((id) => links(id).catch(() => null)))).flatMap((l) => l ?? [])]).catch(() => null) : null,
        // Read before the write, which awaits nothing.
        settled: needsLinks ? await settledOf(ticketsOf(before), waitingOf(projectId, ticketsOf(before), entries)) : new Set(),
      };
      const afterSync = update(root, (d) => synced(d, sources));
      // BR-27: the sessions waiting for a ticket attached before the read, as the watch's tick does.
      const seen = ticketsOf(afterSync).some((t) => t.status !== "archived") ? await projectSessionsOf(projectId) : null;
      // `session` BR-91: a ticket « Mergé » by its session's step takes no candidate.
      const attaching = async (listed: Listed) => {
        const synced = ticketsOf(afterSync);
        const waiting = waitingOf(projectId, synced, entries);
        const facts = sessionsById();
        return attachIn(root, listed, await stepsOf(projectId, synced, waiting, facts), waiting, facts);
      };
      const doc = seen === null ? afterSync : await attaching(seen);
      // A landing just made whose link failed to read would show its ticket ended with nothing to land: none this read.
      const all = ticketsOf(doc);
      const put = all.filter((t) => t.status === "archived");
      const tickets = scope === "all" ? all : scope === "archived" ? put : all.filter((t) => t.status !== "archived");
      // Read over every ticket, so that a work recorded by an archived one goes to no other (BR-18).
      const waiting = waitingOf(projectId, all, entries);
      const sessions = sessionsById();
      const steps = await stepsOf(projectId, all, waiting, sessions);
      const held = await heldOf(projectId);
      const testChoices = await testChoicesOf(projectId, tickets, waiting, sessions);
      const stalls = needsLinks && sources.links === null ? new Map<number, Stall>() : stallsOf(all, waiting, held, steps);
      return {
        tickets: tickets.map((t) =>
          view(root, t, { status: statusOf(t, waiting, sessions, steps), passage: steps.get(t.id)?.passage ?? 1, ...stallOf(t.id, stalls, held, all), landingWorktree: waiting.get(t.id)?.worktree ?? null, landingProjectId: waiting.get(t.id)?.projectId ?? null, testChoice: testChoices.get(t.id) ?? null, ...reviewOf(t, waiting.get(t.id), sessions) }),
        ),
        gaps: seen === null ? [] : gapsOf(all, stalls, seen, steps),
        skippedCount: doc.entries.length - all.length,
        archivedCount: put.length,
        archivedLandedShas: put.flatMap((t) => (t.landed === null ? [] : [t.landed.sha])),
        archivedWaitingWorktrees: put.flatMap((t) => { const w = waiting.get(t.id); return w === undefined || w.projectId !== null ? [] : [w.worktree]; }),
      };
    }),

    // `workbench` FR-73: every « Mergé » ticket to « Archivé » in one write, set by hand (BR-07), one by its session's step
    // (`session` BR-91) included.
    async archiveDelivered(projectId: string): Promise<{ archivedCount: number }> {
      const root = projects.rootOf(projectId);
      const before = ticketsOf(readDoc(root));
      const steps = await stepsOf(projectId, before, waitingOf(projectId, before), sessionsById());
      let archivedIds: number[] = [];
      update(root, (doc) => {
        const delivered = ticketsOf(doc).filter((t) => t.status !== "archived" && isMergedRead(t, steps));
        archivedIds = delivered.map((t) => t.id);
        if (delivered.length === 0) return null;
        return delivered.reduce((d, t) => replace(d, { ...t, status: "archived", isStatusManual: true, history: [...t.history, event("status", "done", "archived")] }), doc);
      });
      if (archivedIds.length > 0) await devAgents.forgetLaunches(projectId, archivedIds);
      return { archivedCount: archivedIds.length };
    },

    // `workbench` FR-46: the project's next number; `size` (`ticket` BR-22, the dev agent's), chosen, so never estimated.
    create(projectId: string, input: TicketInput & { size?: TicketPatch["size"] }): TicketView {
      const root = projects.rootOf(projectId);
      const files = input.attachments === undefined ? [] : attachments.describe(input.attachments);
      let ticket: StoredTicket | null = null;
      update(root, (doc) => {
        const status = input.status ?? "new";
        ticket = blank(doc.next, {
          type: input.type,
          title: input.title,
          status,
          fields: cleaned(input.fields ?? {}),
          intake: input.intake ?? "manual",
          rawText: input.rawText ?? null,
          suggestedType: input.suggestedType ?? null,
          // BR-03: only a ticket created from a suggestion keeps its tokens.
          ...(input.intakeTokens !== undefined && input.intake === "auto" && input.suggestedType !== undefined ? { intakeTokens: input.intakeTokens } : {}),
          ...(files.length === 0 ? {} : { attachments: files }),
          // BR-20: the recette's check of « Créer un bug ».
          ...(input.source === undefined ? {} : { source: input.source }),
          ...(input.reportedSessionId === undefined ? {} : { reportedSessionId: input.reportedSessionId }),
          ...(input.dueDate === undefined ? {} : { dueDate: input.dueDate }),
          ...(input.size === undefined ? {} : { estimate: estimateOf(input.size, null, true) }),
          history: [event("created", null, status)],
        });
        return { ...doc, next: doc.next + 1, entries: [...doc.entries, ticket] };
      });
      const created = ticket as unknown as StoredTicket;
      if (created.type === "dev" && created.estimate === null) void estimate(root, created);
      return { ...view(root, created), testChoice: bareChoice(projectId, created) };
    },

    // `workbench` FR-61, `ticket` BR-20: « Générer les tickets », in « À trier », in one write; a check a ticket of the
    // project records, or one given twice, is skipped.
    createMany(projectId: string, inputs: TicketBatch["tickets"]): TicketView[] {
      const root = projects.rootOf(projectId);
      const created: StoredTicket[] = [];
      update(root, (doc) => {
        const held = new Set(ticketsOf(doc).flatMap((t) => (t.source?.kind === "recette" ? [t.source.key] : [])));
        let next = doc.next;
        for (const input of inputs) {
          if (held.has(input.source.key)) continue;
          held.add(input.source.key);
          created.push(
            blank(next++, {
              type: input.type,
              title: input.title,
              fields: cleaned(input.fields ?? {}),
              source: input.source,
              ...(input.reportedSessionId === undefined ? {} : { reportedSessionId: input.reportedSessionId }),
              history: [event("created", null, "new")],
            }),
          );
        }
        return created.length === 0 ? null : { ...doc, next, entries: [...doc.entries, ...created] };
      });
      for (const t of created) if (t.type === "dev") void estimate(root, t);
      return created.map((t) => ({ ...view(root, t), testChoice: bareChoice(projectId, t) }));
    },

    // `workbench` FR-44, FR-45, `ticket` BR-07; BR-16: `researchSessionId`, the research that made the edit, kept on its
    // « edited » event; `guard`: the caller's own rules on the ticket as read in the write (`ticket` BR-23), throwing to refuse.
    // Not async: the write and its refusals happen before it returns (BR-16 catches them); only the facts read after it
    // (BR-15's holds) are awaited.
    update(projectId: string, id: number, asked: TicketPatch, researchSessionId?: string, guard?: (t: StoredTicket) => void): Promise<TicketView> {
      const root = projects.rootOf(projectId);
      const files = asked.attachments === undefined ? undefined : attachments.describe(asked.attachments);
      const sessions = sessionsById();
      // BR-07: compared with the status the ticket reads, not the one stored (a launched ticket stored « Accepté »).
      const readsOf = (current: StoredTicket, all: StoredTicket[]) => {
        try {
          return statusOf(current, waitingOf(projectId, all), sessions);
        } catch {
          return statusOf(current, new Map(), sessions);
        }
      };
      let isPutBack = false;
      const changed = change(root, id, (current) => {
        guard?.(current);
        // BR-29: by hand, only between « À trier », « Accepté » and « Archivé » for a ticket no session is attached to, a
        // ticket « Livré » without a landing reopened; any other move goes through `move`; the status it reads already, no move.
        let t = current;
        const reads = asked.status === undefined ? current.status : readsOf(current, ticketsOf(readDoc(root)));
        const patch = { ...asked };
        if (patch.status === reads) delete patch.status;
        if (patch.status !== undefined) {
          if ((RETIRED_TICKET_STATUSES as readonly string[]).includes(patch.status)) throw new ConflictError("status_retired", RETIRED);
          if (patch.status === "review") throw new ConflictError("step_follows_session", STEP_FOLLOWS);
          if (isLaunched(current, sessions) || !["new", "accepted", "archived"].includes(patch.status)) throw new ConflictError("move_needs_choice", "This move acts on the ticket's session: it asks first");
          if (current.landed !== null && patch.status !== "archived") throw new ConflictError("move_refused", "A landed ticket only goes to « Archivé »");
          t = patch.status === "archived" ? current : { ...unhanded(current), deliveredAt: null };
          // BR-29: accepted out of triage, its held launch goes on.
          isPutBack = patch.status !== "accepted";
        }
        // BR-16: a research changes only the texts its ticket's type shows.
        if (researchSessionId !== undefined && Object.keys(patch.fields ?? {}).some((k) => !FICHE_OF[t.type].includes(k))) throw new BusinessRuleError("field_outside_fiche", `A ${t.type} ticket has no such field`);
        const history = [...t.history];
        const isFilesChanged = files !== undefined && files.map((f) => f.id).join() !== (t.attachments ?? []).map((f) => f.id).join();
        // BR-17: an idea accepted out of triage becomes a dev, unless the same edit makes it a bug.
        const isAccepted = t.type === "idea" && t.status === "new" && patch.status === "accepted" && patch.type !== "bug";
        if (isAccepted) history.push(event("type", t.type, "dev", "accepted"));
        else if (patch.type !== undefined && patch.type !== t.type) history.push(event("type", t.type, patch.type));
        if (patch.status !== undefined && patch.status !== t.status) history.push(event("status", t.status, patch.status));
        // BR-21: a due date changed is an edit.
        const isDueChanged = patch.dueDate !== undefined && patch.dueDate !== (t.dueDate ?? null);
        if (patch.title !== undefined || patch.fields !== undefined || isFilesChanged || isDueChanged) history.push(researchSessionId === undefined ? event("edited") : event("edited", "research", researchSessionId));
        const edited: StoredTicket = {
          ...t,
          ...(patch.title === undefined ? {} : { title: patch.title }),
          ...(patch.type === undefined ? {} : { type: patch.type }),
          ...(patch.fields === undefined ? {} : { fields: cleaned({ ...t.fields, ...patch.fields }) }),
          ...(patch.status === undefined ? {} : { status: patch.status as StoredTicket["status"], isStatusManual: true }),
          ...(files === undefined ? {} : { attachments: files }),
          ...(patch.dueDate === undefined ? {} : { dueDate: patch.dueDate }),
          ...(patch.size === undefined ? {} : { estimate: estimateOf(patch.size, t.estimate?.duration ?? null, true) }),
          history,
        };
        return isAccepted ? { ...edited, ...asDev(edited) } : edited;
      });
      if (changed.type === "dev" && changed.estimate === null && !estimating.has(keyOf(root, id))) void estimate(root, changed);
      return (isPutBack ? devAgents.forgetLaunches(projectId, [id]) : Promise.resolve()).then(() => factsOf(projectId, root, id)).then((facts) => view(root, changed, facts));
    },

    // `ticket` BR-06: a dev, idea or bug ticket handed to the dev agent once, with its number; BR-17: an idea not handed
    // before becomes a dev.
    // BR-15: once more while it stalls, its new session recorded in place of the old one, which its history keeps.
    // `handedToProjectId`: the other project whose dev agent got the work (a bug's fix, `bug-monitor` BR-17), else null.
    // BR-24: `mode` "orchestrator" hands it to an orchestrator Selo Ops starts, with or without a dev agent, on the model and
    // the effort of `launch` alone; BR-25: once more while it stalls, through a reply to the same orchestrator while it is not gone.
    async launch(projectId: string, id: number, launch?: DevLaunch, mode?: "orchestrator", isTested?: boolean): Promise<{ ticket: TicketView; handedToProjectId: string | null }> {
      const root = projects.rootOf(projectId);
      const ticket = find(root, id);
      const key = keyOf(root, id);
      // BR-25: an orchestrator waiting on the person is no stall: the person answers it; nor, for an orchestrator, a work its
      // dev agent holds (BR-15), which would later record its session over the orchestrator's.
      // BR-07: a ticket set back by hand before BR-29, nothing of it at work, launches as a new one.
      const isHanded = isLaunched(ticket, sessionsById());
      const stall = (await factsOf(projectId, root, id)).stall;
      // BR-15: nor a launch held, or just given back, which would then start twice, the ticket never handed included.
      const isHold = stall === "orchestrator_waiting" || stall === "queued" || (mode === "orchestrator" && (TICKET_HOLDS as readonly string[]).includes(stall ?? ""));
      if ((isHanded && stall === null) || isHold || launching.has(key)) throw new ConflictError("already_launched", `Ticket ${String(id)} was already handed to the dev agent`);
      launching.add(key);
      try {
        // BR-15: a relaunch leaves the bug list's bug as its first launch set it (« lancé »), its fix no longer refused.
        const origin = ticket.source?.kind === "bug" && ticket.handedAt === null ? { origin: { kind: "bug" as const, key: ticket.source.key } } : {};
        const files = (ticket.attachments ?? []).map((a) => a.id);
        // `bug-monitor` BR-17: a bug of the bug list goes to the dev agent of the project holding its defect, handed on from
        // this one, which keeps the ticket (`dev-agent` BR-14).
        const bugKey = ticket.source?.kind === "bug" ? ticket.source.key : null;
        const target = (bugKey === null ? undefined : (await bugs.list().catch(() => null))?.bugs.find((b) => b.id === bugKey)?.fixProjectId) ?? projectId;
        const handedToProjectId = target === projectId ? null : target;
        const title = `#${String(id)} ${ticket.title}`;
        const abandoned = abandonedWorktreeOf(ticket);
        const goesOn = abandoned === null ? null : goesOnPromptOf(abandoned);
        let handed: Pick<StoredTicket, "sessionId" | "workProjectId" | "launchMode"> = { sessionId: null, workProjectId: null };
        if (mode === "orchestrator") {
          const isResumed = ticket.launchMode === "orchestrator" && ticket.sessionId !== null && (await orchestrators.resume(ticket.sessionId, [relaunchPromptOf(id, ticket.title), ...(goesOn === null ? [] : [goesOn])].join("\n\n")));
          // Its session recorded by the launch itself (`sessionLaunched`), kept here.
          const { sessionId } = isResumed
            ? { sessionId: ticket.sessionId }
            : await orchestrators.launch(target, {
                folder: projects.rootOf(target),
                command: `Ticket ${title}\n\n${requestOf(ticket, goesOn)}`,
                title,
                name: title.slice(0, NAME_MAX),
                isAutoMode: true,
                isOrchestrator: true,
                ticketId: id,
                ...(target === projectId ? {} : { ticketProjectId: projectId }),
                ...("origin" in origin ? { bugId: origin.origin.key } : {}),
                ...(files.length === 0 ? {} : { attachments: files }),
                ...(launch?.model === undefined ? {} : { model: launch.model }),
                ...(launch?.effort === undefined ? {} : { effort: launch.effort }),
              });
          handed = { sessionId, workProjectId: handedToProjectId, launchMode: "orchestrator" };
        } else {
          await devAgents.handOff(target, {
            title: title.slice(0, 80),
            request: requestOf(ticket, goesOn),
            ticketId: id,
            ...origin,
            ...(files.length === 0 ? {} : { attachments: files }),
            ...(launch === undefined ? {} : { launch }),
            ...(target === projectId ? {} : { originProjectId: projectId }),
          });
        }
        // BR-15: a launch given back but unsent, or held for an orchestrator that never takes it, is replaced by this one.
        await devAgents.forgetLaunches(projectId, [id]).catch((error: unknown) => console.error(`ticket ${String(id)}'s held launch not forgotten:`, error instanceof Error ? error.message : error));
        // Handed before this launch, as read before it: an orchestrator's launch has recorded its session already.
        const becomesDev = (t: StoredTicket) => t.type === "idea" && ticket.handedAt === null;
        // An « Agent dev » launch clears the orchestrator's mode.
        const handedTicket = (t: StoredTicket): StoredTicket => {
          const rest = { ...t };
          delete rest.launchMode;
          delete rest.isOnCheckout;
          // BR-31: « Sur le checkout » has no branch to test, an orchestrator no « Sur le checkout ».
          const isOnCheckout = mode === undefined && launch?.checkout === true;
          return { ...rest, ...(isOnCheckout ? { isOnCheckout } : isTested === undefined ? {} : { isTested }), ...(becomesDev(t) ? asDev(t) : {}), handedAt: now(), ...handed, status: "in_progress", isStatusManual: false, ...(t.deliveredAt == null ? {} : { deliveredAt: null }) };
        };
        try {
          let isConverted = false;
          const changed = change(root, id, (t) => {
            isConverted = becomesDev(t);
            const launched = { ...event("launched", t.status, "framing"), ...(mode === undefined ? {} : { mode }) };
            return { ...handedTicket(t), history: [...t.history, ...(isConverted ? [event("type", t.type, "dev", "launched")] : []), launched] };
          });
          // BR-02: a ticket that becomes a dev gets its size.
          if (isConverted && changed.estimate === null && !estimating.has(key)) void estimate(root, changed);
          return { ticket: view(root, changed, await factsOf(projectId, root, id)), handedToProjectId };
        } catch (error) {
          // The dev agent, or the orchestrator, has it already: a refusal now would invite a second hand-off.
          console.error(`ticket ${String(id)} launch not recorded:`, error instanceof Error ? error.message : error);
          return { ticket: { ...view(root, handedTicket(ticket)), testChoice: bareChoice(projectId, handedTicket(ticket)) }, handedToProjectId };
        }
      } finally {
        launching.delete(key);
      }
    },

    // `ticket` BR-31: the person's choice, refused while its branch is under test or once its merge started.
    async setTestChoice(projectId: string, id: number, isTested: boolean): Promise<TicketView> {
      const root = projects.rootOf(projectId);
      find(root, id);
      const facts = await factsOf(projectId, root, id);
      if (facts.testChoice === null) throw noChoice();
      if (facts.testChoice.lock !== null) throw lockedChoice(facts.testChoice.lock);
      return view(root, service.choose(projectId, id, isTested), { ...facts, testChoice: { isTested, lock: null } });
    },

    // The choice written, its checks the caller's (its session's switch, a launch).
    choose(projectId: string, id: number, isTested: boolean): StoredTicket {
      return change(projects.rootOf(projectId), id, (t) => ({ ...t, isTested }));
    },

    // The ticket as stored, for a caller's own checks before a move (BR-23).
    stored(projectId: string, id: number): StoredTicket {
      return find(projects.rootOf(projectId), id);
    },

    // `ticket` BR-29: a move acting on its session, the action the question chose (`implied`: the dev agent's, BR-23, the
    // one the move takes); a move to the status it reads already answers the ticket as it is.
    async move(projectId: string, id: number, { status: target, action: chosen, text }: TicketMove, implied = false): Promise<TicketView> {
      const root = projects.rootOf(projectId);
      if ((RETIRED_TICKET_STATUSES as readonly string[]).includes(target)) throw new ConflictError("status_retired", RETIRED);
      const ticket = find(root, id);
      const facts = await factsOf(projectId, root, id);
      const isAttached = isLaunched(ticket, sessionsById());
      const isStart = target === "framing" || target === "building";
      // BR-23: a correction carries its text: the dev agent replies to its session itself.
      const action = implied ? (isStart ? (isAttached ? (facts.status === "review" ? undefined : "relaunch") : "launch") : target === "done" ? "deliver" : isAttached ? "stop" : undefined) : chosen;
      const refused = (code: string, detail: string) => new ConflictError(code, detail);
      const after = async (changed: StoredTicket) => view(root, changed, await factsOf(projectId, root, changed.id));
      // BR-23: the dev agent's move to the status the ticket reads is a replay, whatever it would imply; « Cadrage » or
      // « Construction » while the ticket stalls (a dev agent's hold or an orchestrator waiting on the person aside) relaunches it.
      const isStalled = facts.stall !== null && facts.stall !== "orchestrator_waiting" && !(TICKET_HOLDS as readonly string[]).includes(facts.stall);
      if (implied && target === facts.status && !(isStart && isStalled)) return view(root, ticket, facts);
      // BR-30: « Reprendre la session » and « Relancer » keep it at its step.
      if (action === "resume" || action === "relaunch") {
        // BR-15: nor one whose work or launch is held resumed: it would start beside its session.
        if (!isStart || !isAttached || facts.stall === null || facts.stall === "queued" || (action === "resume" && (TICKET_HOLDS as readonly string[]).includes(facts.stall))) throw refused("move_refused", "Only a ticket that stalls is resumed or launched again");
        if (action === "relaunch") return (await service.launch(projectId, id, undefined, ticket.launchMode)).ticket;
        const own = (await listed()).find((s) => s.id === ticket.sessionId);
        if (own === undefined || own.replyBlock !== null) throw refused("not_resumable", own?.replyBlock ?? "Its session is gone");
        await orchestrators.resume(own.id, resumePromptOf(id, ticket.title));
        return after(ticket);
      }
      // BR-30: « Déjà livré » marks a ticket « Livré » by hand before BR-29; a correction already sent reads « Construction ».
      if (target === facts.status && !(action === "deliver" && !isDelivered(ticket))) return view(root, ticket, facts);
      // `session` BR-92: « Envoyer la correction », the text sent to its session as a reply, the ticket back in
      // « Construction » at once, one more passage.
      if (action === "correct") {
        if (target !== "building" || facts.status !== "review" || ticket.sessionId === null) throw refused("move_refused", "Only a ticket in « Review » takes a correction");
        if (text === undefined) throw refused("move_needs_choice", "A correction carries its text");
        // BR-32: a problem found, fixed in the checkout: the ticket stays in « Review ».
        const work = waitingOf(projectId, ticketsOf(readDoc(root))).get(id);
        const workProjectId = work?.projectId ?? projectId;
        if (work !== undefined && (await testQueue.underTest(workProjectId))?.branch === work.branch) {
          await testQueue.report(workProjectId, work.worktree, text);
          return after(find(root, id));
        }
        if (ticket.launchMode === "orchestrator") throw refused("move_refused", "Only a ticket in « Review » takes a correction");
        const own = (await listed()).find((s) => s.id === ticket.sessionId);
        if (own === undefined || own.replyBlock !== null) throw refused("not_resumable", own?.replyBlock ?? "Its session is gone");
        const kept = (await steps.list([own.id]))[0];
        // BR-29: while its review waits, as `session` BR-94's corrections, so that the pass comes back reviewed.
        if (reviews !== undefined && (facts.review !== null || facts.isHeld)) await reviews.correct(own.id, text);
        else if (!(await orchestrators.resume(own.id, text))) throw refused("not_resumable", "Its session is gone");
        await steps.save([{ sessionId: own.id, step: "building", returns: (kept?.returns ?? 0) + 1, runId: own.runId, since: clock.now() }]);
        return after(change(root, id, (t) => ({ ...t, history: [...t.history, event("status", "review", "building", "corrected")] })));
      }
      if (target === "review") throw refused("step_follows_session", STEP_FOLLOWS);
      const isBack = target === "new" || target === "accepted" || target === "archived";
      if (!isAttached) {
        if (isBack) return service.update(projectId, id, { status: target });
        if (isStart && action === "launch") return (await service.launch(projectId, id)).ticket;
        if (target === "done" && action === "deliver") {
          await devAgents.forgetLaunches(projectId, [id]);
          return after(change(root, id, (t) => ({ ...t, status: "done", deliveredAt: now(), history: [...t.history, event("status", facts.status, "done", "delivered")] })));
        }
        throw refused(isStart || target === "done" ? "move_needs_choice" : "move_refused", `Moving ticket ${String(id)} there asks first`);
      }
      if (isBack && action === "stop") {
        // Its hand-off cleared, the work queued would land with no ticket to follow it: the queue's entry goes first.
        if (facts.landingWorktree !== null) throw refused("ready_follows_queue", `Ticket ${String(id)}'s work waits in the merge queue: remove its entry first`);
        await stopAll(ticket);
        await devAgents.forgetLaunches(projectId, [id]);
        return after(change(root, id, (t) => ({ ...unhanded(t), status: target, isStatusManual: true, history: [...t.history, event("status", facts.status, target, "stopped")] })));
      }
      if (target === "done" && action === "deliver") {
        await stopAll(ticket);
        await devAgents.forgetLaunches(projectId, [id]);
        return after(change(root, id, (t) => ({ ...t, status: "done", deliveredAt: now(), history: [...t.history, event("status", facts.status, "done", "delivered")] })));
      }
      // From « Review » to « Construction », a correction asks for its text first.
      if (target === "building" && facts.status === "review" && ticket.sessionId !== null && ticket.launchMode !== "orchestrator") throw refused("move_needs_choice", "A correction asks for its text first");
      if (isStart) throw refused("step_follows_session", STEP_FOLLOWS);
      throw refused(isBack || target === "done" ? "move_needs_choice" : "move_refused", `Ticket ${String(id)} is attached to a session: this move is not one it takes`);
    },

    // `ticket` BR-30: « Rattacher » attaches a session waiting for the ticket, « Non » never offers it again for it.
    async attach(projectId: string, id: number, sessionId: string, isAccepted: boolean): Promise<TicketView> {
      const root = projects.rootOf(projectId);
      const { own, all } = await projectSessionsOf(projectId);
      const before = ticketsOf(readDoc(root));
      const steps = await stepsOf(projectId, before, waitingOf(projectId, before), sessionsById());
      const changed = change(root, id, (t) => {
        const c = candidatesOf(ticketsOf(readDoc(root)), own, all, steps).get(id)?.find((x) => x.session.id === sessionId);
        if (c === undefined) throw new ConflictError("not_a_candidate", `Session ${sessionId} no longer waits for ticket ${String(id)}`);
        return isAccepted ? attached(t, c) : { ...t, refusedSessionIds: [...(t.refusedSessionIds ?? []), sessionId] };
      });
      return view(root, changed, await factsOf(projectId, root, id));
    },

    // `ticket` BR-27: on the watch's tick, each project's sessions waiting for a ticket attached by themselves, then its
    // tickets' sessions observed (`session` BR-91, BR-92); a project whose tickets cannot be read is left for the next tick.
    async attachTick(sessions: Session[]): Promise<void> {
      const holders = projects.projectIdsHolding(sessions.map((s) => s.folder));
      const byProject = new Map<string, Session[]>();
      sessions.forEach((s, i) => {
        const p = holders[i];
        if (p != null) byProject.set(p, [...(byProject.get(p) ?? []), s]);
      });
      for (const [projectId, own] of byProject) {
        if (!own.some(isDevSession)) continue;
        try {
          const root = projects.rootOf(projectId);
          const before = ticketsOf(readDoc(root));
          const waiting = waitingOf(projectId, before);
          const facts = sessionsById();
          const tickets = ticketsOf(attachIn(root, { own, all: sessions }, await stepsOf(projectId, before, waiting, facts), waiting, facts));
          await stepsOf(projectId, tickets, waitingOf(projectId, tickets), sessionsById());
        } catch (error) {
          console.error(`tickets of ${projectId} not attached:`, error instanceof Error ? error.message : error);
        }
      }
    },

    // `ticket` BR-28: the « Dev » ticket of a development Selo Ops launched with none, its session recorded.
    createdWithSession(projectId: string, sessionId: string, title: string, request: string): void {
      const root = projects.rootOf(projectId);
      const created: StoredTicket[] = [];
      update(root, (doc) => {
        if (ticketsOf(doc).some((t) => recordedBy(t).has(sessionId))) return null;
        const at = now();
        const ticket = blank(doc.next, {
          type: "dev",
          status: "in_progress",
          title: cutAtWord(title) || `Session ${sessionId.slice(0, 8)}`,
          fields: cleaned({ description: request.trim().slice(0, 4000) }),
          intake: "session",
          handedAt: at,
          sessionId,
          history: [event("created", null, "framing"), event("session", null, sessionId, "created")],
        });
        created.push(ticket);
        return { ...doc, next: doc.next + 1, entries: [...doc.entries, ticket] };
      });
      for (const t of created) void estimate(root, t);
    },

    // `ticket` BR-13: the entry goes, its number not given again; an imported ticket's source is never read again, its file
    // untouched. A session started for it runs on, without its ticket.
    remove(projectId: string, id: number): void {
      const root = projects.rootOf(projectId);
      update(root, (doc) => {
        const ticket = ticketsOf(doc).find((t) => t.id === id);
        if (ticket === undefined) throw new NotFoundError("Ticket", String(id));
        return {
          ...doc,
          entries: doc.entries.filter((e) => e !== ticket),
          removed: ticket.source === null ? doc.removed : [...doc.removed, `${ticket.source.kind}:${ticket.source.key}`],
        };
      });
    },

    // `ticket` BR-06: the session the dev agent started for it; BR-19: in `workProjectId` when handed on there.
    sessionLaunched(projectId: string, id: number, sessionId: string, workProjectId: string): void {
      const root = projects.rootOf(projectId);
      change(root, id, (t) => ({
        ...t,
        sessionId,
        workProjectId: workProjectId === projectId ? null : workProjectId,
        handedAt: t.handedAt ?? now(),
        // BR-07: its session starting is its launch happening, a status set back by hand to « À trier » or « Accepté » included.
        // BR-26: nor an archived one.
        ...((t.isStatusManual ? t.status === "new" || t.status === "accepted" : t.status !== "done" && t.status !== "archived") ? { status: "in_progress" as const, isStatusManual: false } : {}),
        history: [...t.history, event("session", null, sessionId)],
      }));
    },

    // `session` BR-116: whether a ticket that recorded the session as its own was launched again or given another one since; an
    // orchestrator's children aside, several going at once.
    isReplaced(sessionId: string): boolean {
      return projectIds().some((projectId) => {
        try {
          return ticketsOf(readDoc(projects.rootOf(projectId))).some((t) => t.launchMode !== "orchestrator" && t.sessionId !== sessionId && t.history.some((h) => h.kind === "session" && h.to === sessionId));
        } catch {
          // A project gone, or whose tickets cannot be read.
          return false;
        }
      });
    },

    // `ticket` BR-28: a development launched as the next step of a session a ticket recorded as its work (its dev session, an
    // earlier one, an orchestrator's child; « Action suivante », `session` BR-38) is recorded on that ticket, in whichever
    // project holds it: as its session (BR-06), or as a child of its orchestrator (BR-24). False when no ticket neither
    // « Livré » nor « Archivé » recorded the parent: the launch then makes its own.
    async nextLaunched(projectId: string, parentId: string, sessionId: string, workProjectId: string): Promise<boolean> {
      for (const holder of new Set([projectId, ...projectIds()])) {
        let root: string;
        let tickets: StoredTicket[];
        try {
          root = projects.rootOf(holder);
          tickets = ticketsOf(readDoc(root));
        } catch {
          continue;
        }
        const ticket = tickets
          .filter((t) => t.sessionId === parentId || t.history.some((h) => h.kind === "session" && h.to === parentId))
          .sort((a, b) => Number(b.sessionId === parentId) - Number(a.sessionId === parentId))[0];
        if (ticket === undefined) continue;
        if (ticket.status === "archived" || isDelivered(ticket) || ticket.status === "done") return false;
        if (ticket.launchMode === "orchestrator" && ticket.sessionId !== null) {
          change(root, ticket.id, (t) => ({ ...t, history: [...t.history, event("session", parentId, sessionId, "next")] }));
          // BR-31: a child's next step goes on with that child's own choice.
          await childStarts(sessionId, (await testQueue.choices.list()).find((c) => c.sessionId === parentId)?.isTested ?? ticket.isTested);
          return true;
        }
        change(root, ticket.id, (t) => ({
          ...t,
          sessionId,
          workProjectId: workProjectId === holder ? null : workProjectId,
          handedAt: t.handedAt ?? now(),
          ...((t.isStatusManual ? t.status === "new" || t.status === "accepted" : t.status !== "done" && t.status !== "archived") ? { status: "in_progress" as const, isStatusManual: false } : {}),
          history: [...t.history, event("session", null, sessionId, "next")],
        }));
        return true;
      }
      return false;
    },

    // `ticket` BR-24: a child an orchestrator of a ticket starts, recorded on that ticket, in whichever project holds it;
    // a ticket it had landed goes back to « Construction » (BR-25). False when the parent is no ticket's orchestrator.
    async childLaunched(projectId: string, parentId: string, sessionId: string): Promise<boolean> {
      // shortcut: reads every project's tickets.json on each child launch, index by orchestrator if projects grow.
      for (const holder of new Set([projectId, ...projectIds()])) {
        let root: string;
        let tickets: StoredTicket[];
        try {
          root = projects.rootOf(holder);
          tickets = ticketsOf(readDoc(root));
        } catch {
          continue;
        }
        const ticket = tickets.find((t) => t.launchMode === "orchestrator" && t.sessionId === parentId);
        if (ticket === undefined) continue;
        change(root, ticket.id, (t) => {
          // BR-26: an archived ticket keeps its landing and its status.
          const isArchived = t.status === "archived";
          const isReopened = t.landed !== null && !t.isStatusManual && !isArchived;
          return {
            ...t,
            ...(t.landed === null || isArchived ? {} : { landed: null }),
            ...(isReopened ? { status: "in_progress" as const } : {}),
            history: [...t.history, ...(isReopened ? [event("status", t.status, "building")] : []), event("session", parentId, sessionId)],
          };
        });
        await childStarts(sessionId, ticket.isTested);
        return true;
      }
      return false;
    },

    // `ticket` BR-32, `project` BR-61: a fix of its branch under test, listed on it, its own session kept.
    fixLaunched(projectId: string, worktree: string, sessionId: string): void {
      const held = holderOfEntry(projectId, worktree);
      if (held !== null) change(held.root, held.id, (t) => ({ ...t, history: [...t.history, event("session", null, sessionId, "test")] }));
    },

    // `ticket` BR-32: found while the entry is there, written once it is gone.
    abandonedMark(projectId: string, worktree: string): () => void {
      const held = holderOfEntry(projectId, worktree);
      return () => {
        if (held !== null) change(held.root, held.id, (t) => ({ ...t, history: [...t.history, { ...event("status", "review", "building", "abandoned"), worktree }] }));
      };
    },

    // `ticket` BR-10: « Approfondir (recherche) », a reply to the ticket's earlier research while it takes one, else a research
    // of its own on the idea, the successor of the earlier one when there was one, recorded on it.
    async research(projectId: string, id: number): Promise<TicketView> {
      const root = projects.rootOf(projectId);
      const ticket = find(root, id);
      const body = ticket.fields.text ?? ticket.fields.description;
      const text = `Approfondis cette idée (ticket #${String(id)}) : ${ticket.title}${body ? `\n\n${body}` : ""}`.slice(0, 2000);
      const earlier = ticket.researchSessionId;
      const { agentSessionId } = (earlier === null ? null : await deepen(projectId, earlier, text)) ?? (await research(projectId, text, earlier, `#${String(id)} ${ticket.title}`));
      // A research Claude Code did not start is recorded as failed: nothing to link (`researcher` BR-06).
      if (agentSessionId === null) throw new AppError(502, "agent_unnamed", "Claude Code started the research without naming its session");
      return view(root, change(root, id, (t) => ({ ...t, researchSessionId: agentSessionId, history: [...t.history, event("research", earlier, agentSessionId)] })));
    },

    // `ticket` BR-12: one « Bug · Accepté » ticket per bug research, checked and written in one step, so that a second read
    // of its answer creates none; a failed research's from the person's text.
    reported(projectId: string, bug: ReportedBug): void {
      const root = projects.rootOf(projectId);
      const fiche = bug.fiche === null ? null : bugFicheOf(bug.fiche);
      update(root, (doc) => {
        if (doc.removed.includes(`report:${bug.researchId}`) || ticketsOf(doc).some((t) => t.source?.kind === "report" && t.source.key === bug.researchId)) return null;
        const ticket = blank(doc.next, {
          type: "bug",
          status: "accepted",
          title: fiche === null || fiche.title === "" ? cutAtWord(bug.text) : fiche.title,
          fields: cleaned(fiche === null ? { observed: bug.text.slice(0, 2000) } : fiche.fields),
          intake: "import",
          rawText: bug.text,
          source: { kind: "report", key: bug.researchId },
          researchSessionId: bug.researchSessionId,
          reportedSessionId: bug.reportedSessionId,
          reportedProject: bug.reportedProject,
          history: [event("created", null, "accepted"), event("research", null, bug.researchSessionId), ...(bug.failure === null ? [] : [event("research_failed", null, bug.failure)])],
        });
        return { ...doc, next: doc.next + 1, entries: [...doc.entries, ticket] };
      });
    },

    // `ticket` BR-16: a later fiche of the same bug research replaces its ticket's title and fiche, as a research's update
    // (an « edited » entry by `researchSessionId`); one that changes nothing writes nothing, so that the creating turn read
    // again leaves no entry. A ticket of that report gone: `NotFoundError`.
    revised(projectId: string, researchId: string, given: NonNullable<ReportedBug["fiche"]>, researchSessionId: string): Promise<unknown> {
      const ticket = ticketsOf(readDoc(projects.rootOf(projectId))).find((t) => t.source?.kind === "report" && t.source.key === researchId);
      if (ticket === undefined) throw new NotFoundError("Ticket", `report ${researchId}`);
      const fiche = bugFicheOf(given);
      const title = fiche.title === "" ? ticket.title : fiche.title;
      const fields = cleaned(fiche.fields);
      const isSame = title === ticket.title && FICHE_OF.bug.every((k) => fields[k as keyof typeof fields] === ticket.fields[k as keyof typeof fields]);
      return isSame ? Promise.resolve(undefined) : service.update(projectId, ticket.id, { title, fields: fiche.fields }, researchSessionId);
    },

    // `ticket` BR-03: one run outside the project, on « Modèle de saisie », 20 s at most; with images attached, its one
    // tool reads them alone, in an empty folder of the OS temp folder, 60 s at most.
    async suggest(projectId: string, text: string, attachmentIds: string[] = []): Promise<TicketSuggestion> {
      projects.rootOf(projectId);
      const images = attachments
        .describe(attachmentIds)
        .filter((f) => f.isImage)
        .map((f) => attachments.pathOf(f.id));
      const model = ticketModelOf(await appSettings.read(TICKET_MODEL_KEY));
      const sessionId = randomUUID();
      const timeoutMs = images.length === 0 ? intakeTimeoutMs : INTAKE_IMAGES_TIMEOUT_MS;
      const signal = AbortSignal.timeout(timeoutMs);
      const cwd = images.length === 0 ? tmpdir() : mkdtempSync(join(tmpdir(), "selo-intake-"));
      estimateRuns.add(sessionId);
      try {
        const { structuredOutput, tokens } = await runner.run({ cwd, prompt: intakePromptOf(text, images), sessionId, signal, model, jsonSchema: INTAKE_JSON_SCHEMA, ...(images.length === 0 ? {} : { files: images }) });
        const suggestion = parseSuggestion(structuredOutput, model);
        if (suggestion === null) throw new AppError(502, "suggest_failed", "The run answered out of shape");
        return { ...suggestion, tokens };
      } catch (error) {
        if (error instanceof AppError) throw error;
        if (signal.aborted) throw new AppError(504, "suggest_timeout", `No suggestion within ${String(timeoutMs / 1000)} s`);
        throw new AppError(502, "suggest_failed", error instanceof Error ? error.message : String(error));
      } finally {
        estimateRuns.delete(sessionId);
        // A process still dying may hold the folder on Windows: an empty folder left in the temp folder is harmless.
        try {
          if (images.length > 0) rmSync(cwd, { recursive: true, force: true, maxRetries: 3 });
        } catch {
          // left behind, empty
        }
      }
    },
  };
  return service;
}

// `ticket` BR-30: « Reprendre la session », sent to its session as a reply (`session` BR-28).
const resumePromptOf = (id: number, title: string) =>
  `Selo Ops: ticket #${String(id)} « ${title} » stalls: nothing of it at work nor waiting to land. Pick its work up where it stopped and take it to its landing.`;

// `ticket` BR-32: « Relancer un dev » after an abandoned test.
const goesOnPromptOf = (worktree: string) =>
  `Its branch already holds this work, taken out of the person's test queue neither merged nor deleted: go on there, in its worktree .claude/worktrees/${worktree} (--worktree ${worktree} in place of --worktree), never on a new branch.`;

// `ticket` BR-25: « Relancer l'orchestrateur », sent to the same orchestrator as a reply (`session` BR-29's bound).
const relaunchPromptOf = (id: number, title: string) =>
  `Selo Ops: ticket #${String(id)} « ${title} » stalls, nothing of it at work nor waiting to land. Pick its orchestration up where it stopped: check your children, then start what is left.`;

// An emptied field goes.
function cleaned(fields: StoredTicket["fields"]): StoredTicket["fields"] {
  return Object.fromEntries(Object.entries(fields).filter(([, v]) => typeof v === "string" && v.trim() !== "")) as StoredTicket["fields"];
}

export type TicketService = ReturnType<typeof createTicketService>;
