import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AppError, BusinessRuleError, ConflictError, NotFoundError } from "../../shared/errors.js";
import type { Clock } from "../../shared/clock.js";
import type { AttachmentService } from "../attachments/attachments.service.js";
import type { BugsResponse } from "../bugs/bugs.schema.js";
import type { LaunchSession } from "../launches/launches.schema.js";
import { pathKey } from "../projects/projects.landings.js";
import type { Idea } from "../projects/projects.schema.js";
import type { QuestionRunner } from "../questions/questions.runner.js";
import { NAME_MAX, type DevAgentWork, type DevLaunch } from "../sessions/sessions.schema.js";
import { TICKET_MODEL_KEY, ticketModelOf } from "../settings/settings.models.js";
import { ESTIMATE_JSON_SCHEMA, ESTIMATE_TIMEOUT_MS, estimatePromptOf, parseEstimate } from "../todos/todos.estimate.js";
import { itemsOf, readTodos, writeAtomically, type TodoItem } from "../todos/todos.file.js";
import { INTAKE_IMAGES_TIMEOUT_MS, INTAKE_JSON_SCHEMA, INTAKE_TIMEOUT_MS, intakePromptOf, parseSuggestion } from "./tickets.intake.js";
import { ticketSchema, type StoredTicket, TICKET_HOLDS, type TICKET_STALLS, type TicketBatch, type TicketInput, type TicketPatch, type TicketsResponse, type TicketSuggestion, type TicketView } from "./tickets.schema.js";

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

function readDoc(root: string): TicketDoc {
  let text: string;
  try {
    text = readFileSync(join(root, TICKETS_FILE), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { next: 1, entries: [], removed: [] };
    throw new AppError(503, "tickets_unreadable", `${TICKETS_FILE} cannot be read: ${error instanceof Error ? error.message : String(error)}`);
  }
  try {
    const data = JSON.parse(text) as { next?: unknown; tickets?: unknown; removed?: unknown };
    if (!Array.isArray(data.tickets)) throw new Error("no tickets array");
    const highest = Math.max(0, ...ticketsOf({ next: 1, entries: data.tickets, removed: [] }).map((t) => t.id));
    const removed = Array.isArray(data.removed) ? data.removed.filter((r): r is string => typeof r === "string") : [];
    return { next: Math.max(typeof data.next === "number" && Number.isInteger(data.next) ? data.next : 1, highest + 1), entries: data.tickets, removed };
  } catch (error) {
    // Never overwritten: an empty read would lose the tickets.
    throw new AppError(503, "tickets_unreadable", `${TICKETS_FILE} is not a tickets file: ${error instanceof Error ? error.message : String(error)}`);
  }
}
const writeDoc = (root: string, doc: TicketDoc) => writeAtomically(join(root, TICKETS_FILE), `${JSON.stringify({ next: doc.next, tickets: doc.entries, ...(doc.removed.length === 0 ? {} : { removed: doc.removed }) }, null, 2)}\n`, "tickets_write_failed");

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

export const ideaKeyOf = (idea: Idea) => createHash("sha1").update([idea.scope ?? "", idea.date, idea.title ?? "", idea.text].join("\u0000")).digest("hex").slice(0, 16);

// `ticket` BR-15: the time a hand-off, or a session's listing, may take before its ticket stalls.
export const STALL_MS = 10 * 60 * 1000;
type Stall = (typeof TICKET_STALLS)[number];
export type TicketHold = (typeof TICKET_HOLDS)[number];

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
// `phase`: its main run's (`working`, `awaiting-answer`…), null without one.
type SessionFacts = { state: "live" | "ended"; worktree: string | null; phase: string | null };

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

// `ticket` BR-11: a ticket a session is linked to, by its number and title.
export type TicketLink = { id: number; title: string };

// `ticket` BR-11: each session's ticket over the given base checkouts' files, for its title (`session` BR-75), the one that recorded it last (its history's
// `session` and `research` events, its dev session at its hand-off, its research at its creation); a deleted ticket
// (BR-13) is gone from its file, a ticket handed on (BR-19) read in its own project's. Each file read again only when it
// changes; one that cannot be read links nothing.
export function createTicketLinkReader() {
  const cache = new Map<string, { stamp: string; tickets: StoredTicket[] }>();
  const ticketsAt = (root: string): StoredTicket[] => {
    let stamp: string;
    try {
      const stat = statSync(join(root, TICKETS_FILE));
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
          if (known === undefined || at > known.at) newest.set(sessionId, { link: { id: t.id, title: t.title }, at });
        }
      }
    }
    return new Map([...newest].map(([sessionId, { link }]) => [sessionId, link]));
  };
}
export type TicketLinkReader = ReturnType<typeof createTicketLinkReader>;

export function createTicketService({
  projects,
  bugs,
  links,
  sessionsById,
  devAgents,
  research,
  deepen,
  runner,
  appSettings,
  attachments,
  orchestrators,
  projectIds,
  clock,
  estimateRuns,
  estimateTimeoutMs = ESTIMATE_TIMEOUT_MS,
  intakeTimeoutMs = INTAKE_TIMEOUT_MS,
}: {
  projects: { rootOf(id: string): string; ideas(id: string): Idea[]; landings(id: string): { entries: { worktree: string; path: string; readyAt: string; sessionId: string | null }[] } };
  // BR-04: the bug list, read in Selo Ops' own project only.
  bugs: { list(): Promise<BugsResponse> };
  // BR-08: the changelog's entries with their landing commit and session.
  links: (projectId: string) => Promise<Sources["links"]>;
  // BR-15, BR-18: the export's sessions, read once per call.
  sessionsById: () => ReadonlyMap<string, SessionFacts>;
  // BR-15: `heldTickets`, the tickets of the project whose work waits unsent behind its dev agent's question or pause.
  devAgents: { handOff(projectId: string, input: DevAgentWork): Promise<{ devAgentId: string }>; heldTickets(projectId: string): Promise<ReadonlyMap<number, TicketHold>> };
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
  // BR-15: a ticket Selo Ops handed (a `launched` event), not landed, still « En cours » on its own or set back by hand to
  // « À trier » or « Accepté », whose session runs nowhere: its work held unsent (`held`, at once), none started STALL_MS
  // after the hand-off, or one ended with no landing entry waiting, or one the export no longer has (a session not listed
  // yet gets STALL_MS from its record).
  const isStallable = (t: StoredTicket) => (t.status === "in_progress" ? !t.isStatusManual : t.isStatusManual && (t.status === "new" || t.status === "accepted"));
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
  const stallsOf = (tickets: StoredTicket[], waiting: ReadonlyMap<number, unknown>, held: ReadonlyMap<number, TicketHold> = new Map()): Map<number, Stall> => {
    const stalls = new Map<number, Stall>();
    const handed = tickets.filter((t) => isStallable(t) && t.handedAt !== null && t.landed === null && t.history.some((h) => h.kind === "launched"));
    if (handed.length === 0) return stalls;
    const sessions = sessionsById();
    for (const t of handed) {
      if (waiting.has(t.id)) continue;
      const hold = t.sessionId === null ? held.get(t.id) : undefined;
      if (hold !== undefined) {
        stalls.set(t.id, hold);
        continue;
      }
      // BR-25: an orchestrator waiting on the person holds its ticket; one whose turn ended never stalls while a child runs.
      if (isOrchestratorWaiting(t, sessions)) {
        stalls.set(t.id, "orchestrator_waiting");
        continue;
      }
      if (isChildAtWork(t, sessions)) continue;
      const state = t.sessionId === null ? null : (sessions.get(t.sessionId)?.state ?? null);
      if (state === "live") continue;
      // BR-25: an orchestrator resumed through a reply reads ended until the export sees it again: STALL_MS of grace.
      if (state === "ended" && !(t.launchMode === "orchestrator" && clock.now().getTime() - Date.parse(t.handedAt ?? "") < STALL_MS)) {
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
  type Waiting = { worktree: string; projectId: string | null };
  const waitingOf = (projectId: string, tickets: StoredTicket[]): Map<number, Waiting> => {
    const sessions = sessionsById();
    const waiting = new Map<number, Waiting>();
    for (const e of [...projects.landings(projectId).entries.map((e) => ({ ...e, projectId: null })), ...elsewhereOf(projectId, tickets).flatMap(landingsOf)]) {
      const ticket = ticketOfWork(tickets, sessions, { sessionId: e.sessionId, worktree: pathKey(e.path), at: e.readyAt });
      if (ticket !== undefined && !waiting.has(ticket.id)) waiting.set(ticket.id, { worktree: e.worktree, projectId: e.projectId });
    }
    return waiting;
  };
  // BR-25: the orchestrators' tickets whose work may read as landed: none of it waiting, no child at work, the
  // orchestrator neither at work nor waiting on the person, nor holding its children's events unsent or works chained.
  const settledOf = async (projectId: string, tickets: StoredTicket[]): Promise<Set<number>> => {
    const open = tickets.filter((t) => t.launchMode === "orchestrator" && t.sessionId !== null && t.landed === null);
    const settled = new Set<number>();
    if (open.length === 0) return settled;
    const sessions = sessionsById();
    const waiting = waitingOf(projectId, tickets);
    for (const t of open) {
      const s = sessions.get(t.sessionId ?? "");
      const isAtWork = s?.state === "live" && (s.phase === "working" || s.phase === "awaiting-answer");
      if (!waiting.has(t.id) && !isChildAtWork(t, sessions) && !isAtWork && !(await orchestrators.isBusy(t.sessionId ?? ""))) settled.add(t.id);
    }
    return settled;
  };
  type Facts = Pick<TicketView, "stall" | "landingWorktree" | "landingProjectId">;
  const heldOf = (projectId: string) => devAgents.heldTickets(projectId).catch(() => new Map<number, TicketHold>());
  const factsOf = async (projectId: string, root: string, id: number): Promise<Facts> => {
    const held = await heldOf(projectId);
    const tickets = ticketsOf(readDoc(root));
    const waiting = waitingOf(projectId, tickets);
    return { stall: stallsOf(tickets, waiting, held).get(id) ?? null, landingWorktree: waiting.get(id)?.worktree ?? null, landingProjectId: waiting.get(id)?.projectId ?? null };
  };
  const view = (root: string, t: StoredTicket, facts: Facts = { stall: null, landingWorktree: null, landingProjectId: null }): TicketView => ({ ...t, isEstimating: estimating.has(keyOf(root, t.id)), ...facts });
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
      const estimated = parseEstimate(structuredOutput);
      if (estimated === null) return;
      update(root, (doc) => {
        const current = ticketsOf(doc).find((t) => t.id === ticket.id);
        return current === undefined || current.estimate?.isSizeChosen === true ? null : replace(doc, { ...current, estimate: { ...estimated, duration: null, isSizeChosen: false } });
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
          estimate: { size: item.size, weeklyPercent: item.weeklyPercent, fiveHourPercent: item.fiveHourPercent, duration: item.duration, isSizeChosen: item.isSizeChosen },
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

  // BR-14: the references of its files follow the request, room kept for them within the work's bound.
  const requestOf = (t: StoredTicket): string => {
    const references = attachments.referencesOf((t.attachments ?? []).map((a) => a.id)).join("\n");
    if (references === "") return textOf(t, 9_900);
    return `${textOf(t, 9_900 - references.length - 2)}\n\n${references}`;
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

  return {
    // `workbench` FR-42; `ticket` BR-26: `open` leaves the archived tickets out, `archived` returns them alone.
    async list(projectId: string, scope: "open" | "archived" | "all" = "all"): Promise<TicketsResponse> {
      const root = projects.rootOf(projectId);
      const before = readDoc(root);
      const bugList = await bugs.list().catch(() => null);
      const isSeloOps = bugList?.seloOpsProject?.id === projectId;
      const needsLinks = ticketsOf(before).some((t) => t.sessionId !== null && t.landed === null && t.status !== "archived");
      const sources: Sources = {
        ideas: projects.ideas(projectId),
        todos: itemsOf(readTodos(root)),
        bugs: isSeloOps ? (bugList?.bugs ?? []) : [],
        // BR-19: with the changelogs of the projects its tickets were handed on to, one that fails reading as none.
        links: needsLinks ? await links(projectId).then(async (own) => own && [...own, ...(await Promise.all(elsewhereOf(projectId, ticketsOf(before)).map((id) => links(id).catch(() => null)))).flatMap((l) => l ?? [])]).catch(() => null) : null,
        // Read before the write, which awaits nothing.
        settled: needsLinks ? await settledOf(projectId, ticketsOf(before)) : new Set(),
      };
      const doc = update(root, (d) => synced(d, sources));
      // A landing just made whose link failed to read would show its ticket ended with nothing to land: none this read.
      const all = ticketsOf(doc);
      const put = all.filter((t) => t.status === "archived");
      const tickets = scope === "all" ? all : scope === "archived" ? put : all.filter((t) => t.status !== "archived");
      // Read over every ticket, so that a work recorded by an archived one goes to no other (BR-18).
      const waiting = waitingOf(projectId, all);
      const stalls = needsLinks && sources.links === null ? new Map<number, Stall>() : stallsOf(all, waiting, await heldOf(projectId));
      return {
        tickets: tickets.map((t) => view(root, t, { stall: stalls.get(t.id) ?? null, landingWorktree: waiting.get(t.id)?.worktree ?? null, landingProjectId: waiting.get(t.id)?.projectId ?? null })),
        skippedCount: doc.entries.length - all.length,
        archivedCount: put.length,
        archivedLandedShas: put.flatMap((t) => (t.landed === null ? [] : [t.landed.sha])),
        archivedWaitingWorktrees: put.flatMap((t) => { const w = waiting.get(t.id); return w === undefined || w.projectId !== null ? [] : [w.worktree]; }),
      };
    },

    // `workbench` FR-73: every « Livré » ticket to « Archivé » in one write, set by hand (BR-07).
    archiveDelivered(projectId: string): { archivedCount: number } {
      const root = projects.rootOf(projectId);
      let archivedCount = 0;
      update(root, (doc) => {
        const delivered = ticketsOf(doc).filter((t) => t.status === "done");
        archivedCount = delivered.length;
        if (delivered.length === 0) return null;
        return delivered.reduce((d, t) => replace(d, { ...t, status: "archived", isStatusManual: true, history: [...t.history, event("status", "done", "archived")] }), doc);
      });
      return { archivedCount };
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
          ...(input.size === undefined ? {} : { estimate: { size: input.size, weeklyPercent: null, fiveHourPercent: null, duration: null, isSizeChosen: true } }),
          history: [event("created", null, status)],
        });
        return { ...doc, next: doc.next + 1, entries: [...doc.entries, ticket] };
      });
      const created = ticket as unknown as StoredTicket;
      if (created.type === "dev" && created.estimate === null) void estimate(root, created);
      return view(root, created);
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
      return created.map((t) => view(root, t));
    },

    // `workbench` FR-44, FR-45, `ticket` BR-07; BR-16: `researchSessionId`, the research that made the edit, kept on its
    // « edited » event; `guard`: the caller's own rules on the ticket as read in the write (`ticket` BR-23), throwing to refuse.
    // Not async: the write and its refusals happen before it returns (BR-16 catches them); only the facts read after it
    // (BR-15's holds) are awaited.
    update(projectId: string, id: number, patch: TicketPatch, researchSessionId?: string, guard?: (t: StoredTicket) => void): Promise<TicketView> {
      const root = projects.rootOf(projectId);
      const files = patch.attachments === undefined ? undefined : attachments.describe(patch.attachments);
      const changed = change(root, id, (t) => {
        guard?.(t);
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
          ...(patch.status === undefined ? {} : { status: patch.status, isStatusManual: true }),
          ...(files === undefined ? {} : { attachments: files }),
          ...(patch.dueDate === undefined ? {} : { dueDate: patch.dueDate }),
          ...(patch.size === undefined ? {} : { estimate: { size: patch.size, weeklyPercent: t.estimate?.weeklyPercent ?? null, fiveHourPercent: t.estimate?.fiveHourPercent ?? null, duration: t.estimate?.duration ?? null, isSizeChosen: true } }),
          history,
        };
        return isAccepted ? { ...edited, ...asDev(edited) } : edited;
      });
      if (changed.type === "dev" && changed.estimate === null && !estimating.has(keyOf(root, id))) void estimate(root, changed);
      return factsOf(projectId, root, id).then((facts) => view(root, changed, facts));
    },

    // `ticket` BR-06: a dev, idea or bug ticket handed to the dev agent once, with its number; BR-17: an idea not handed
    // before becomes a dev.
    // BR-15: once more while it stalls, its new session recorded in place of the old one, which its history keeps.
    // `handedToProjectId`: the other project whose dev agent got the work (a bug's fix, `bug-monitor` BR-17), else null.
    // BR-24: `mode` "orchestrator" hands it to an orchestrator Selo Ops starts, with or without a dev agent, on the model of
    // `launch` alone; BR-25: once more while it stalls, through a reply to the same orchestrator while it is not gone.
    async launch(projectId: string, id: number, launch?: DevLaunch, mode?: "orchestrator"): Promise<{ ticket: TicketView; handedToProjectId: string | null }> {
      const root = projects.rootOf(projectId);
      const ticket = find(root, id);
      const key = keyOf(root, id);
      // BR-25: an orchestrator waiting on the person is no stall: the person answers it; nor, for an orchestrator, a work its
      // dev agent holds (BR-15), which would later record its session over the orchestrator's.
      const stall = ticket.handedAt === null ? null : (await factsOf(projectId, root, id)).stall;
      const isHold = stall === "orchestrator_waiting" || (mode === "orchestrator" && (TICKET_HOLDS as readonly string[]).includes(stall ?? ""));
      if ((ticket.handedAt !== null && (stall === null || isHold)) || launching.has(key)) throw new ConflictError("already_launched", `Ticket ${String(id)} was already handed to the dev agent`);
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
        let handed: Pick<StoredTicket, "sessionId" | "workProjectId" | "launchMode"> = { sessionId: null, workProjectId: null };
        if (mode === "orchestrator") {
          const isResumed = ticket.launchMode === "orchestrator" && ticket.sessionId !== null && (await orchestrators.resume(ticket.sessionId, relaunchPromptOf(id, ticket.title)));
          // Its session recorded by the launch itself (`sessionLaunched`), kept here.
          const { sessionId } = isResumed
            ? { sessionId: ticket.sessionId }
            : await orchestrators.launch(target, {
                folder: projects.rootOf(target),
                command: `Ticket ${title}\n\n${requestOf(ticket)}`,
                title,
                name: title.slice(0, NAME_MAX),
                isAutoMode: true,
                isOrchestrator: true,
                ticketId: id,
                ...(target === projectId ? {} : { ticketProjectId: projectId }),
                ...("origin" in origin ? { bugId: origin.origin.key } : {}),
                ...(files.length === 0 ? {} : { attachments: files }),
                ...(launch?.model === undefined ? {} : { model: launch.model }),
              });
          handed = { sessionId, workProjectId: handedToProjectId, launchMode: "orchestrator" };
        } else {
          await devAgents.handOff(target, {
            title: title.slice(0, 80),
            request: requestOf(ticket),
            ticketId: id,
            ...origin,
            ...(files.length === 0 ? {} : { attachments: files }),
            ...(launch === undefined ? {} : { launch }),
            ...(target === projectId ? {} : { originProjectId: projectId }),
          });
        }
        // Handed before this launch, as read before it: an orchestrator's launch has recorded its session already.
        const becomesDev = (t: StoredTicket) => t.type === "idea" && ticket.handedAt === null;
        // An « Agent dev » launch clears the orchestrator's mode.
        const handedTicket = (t: StoredTicket): StoredTicket => {
          const rest = { ...t };
          delete rest.launchMode;
          return { ...rest, ...(becomesDev(t) ? asDev(t) : {}), handedAt: now(), ...handed, status: "in_progress", isStatusManual: false };
        };
        try {
          let isConverted = false;
          const changed = change(root, id, (t) => {
            isConverted = becomesDev(t);
            const launched = { ...event("launched", t.status, "in_progress"), ...(mode === undefined ? {} : { mode }) };
            return { ...handedTicket(t), history: [...t.history, ...(isConverted ? [event("type", t.type, "dev", "launched")] : []), launched] };
          });
          // BR-02: a ticket that becomes a dev gets its size.
          if (isConverted && changed.estimate === null && !estimating.has(key)) void estimate(root, changed);
          return { ticket: view(root, changed), handedToProjectId };
        } catch (error) {
          // The dev agent, or the orchestrator, has it already: a refusal now would invite a second hand-off.
          console.error(`ticket ${String(id)} launch not recorded:`, error instanceof Error ? error.message : error);
          return { ticket: view(root, handedTicket(ticket)), handedToProjectId };
        }
      } finally {
        launching.delete(key);
      }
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

    // `ticket` BR-24: a child an orchestrator of a ticket starts, recorded on that ticket, in whichever project holds it;
    // a ticket it had landed goes back to « En cours » (BR-25). False when the parent is no ticket's orchestrator.
    childLaunched(projectId: string, parentId: string, sessionId: string): boolean {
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
            history: [...t.history, ...(isReopened ? [event("status", t.status, "in_progress")] : []), event("session", parentId, sessionId)],
          };
        });
        return true;
      }
      return false;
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
      const flat = (text: string, max: number) => text.replace(/\s+/g, " ").trim().slice(0, max);
      const f = bug.fiche;
      update(root, (doc) => {
        if (doc.removed.includes(`report:${bug.researchId}`) || ticketsOf(doc).some((t) => t.source?.kind === "report" && t.source.key === bug.researchId)) return null;
        const ticket = blank(doc.next, {
          type: "bug",
          status: "accepted",
          title: f === null || flat(f.title, TITLE_MAX) === "" ? cutAtWord(bug.text) : flat(f.title, TITLE_MAX),
          fields: cleaned(
            f === null
              ? { observed: bug.text.slice(0, 2000) }
              : { steps: f.steps.trim().slice(0, 4000), expected: f.expected.trim().slice(0, 2000), observed: f.observed.trim().slice(0, 2000), where: f.where.trim().slice(0, 200), evidence: f.evidence.trim().slice(0, 8000) },
          ),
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
}

// `ticket` BR-25: « Relancer l'orchestrateur », sent to the same orchestrator as a reply (`session` BR-29's bound).
const relaunchPromptOf = (id: number, title: string) =>
  `Selo Ops: ticket #${String(id)} « ${title} » stalls, nothing of it at work nor waiting to land. Pick its orchestration up where it stopped: check your children, then start what is left.`;

// An emptied field goes.
function cleaned(fields: StoredTicket["fields"]): StoredTicket["fields"] {
  return Object.fromEntries(Object.entries(fields).filter(([, v]) => typeof v === "string" && v.trim() !== "")) as StoredTicket["fields"];
}

export type TicketService = ReturnType<typeof createTicketService>;
