import type { components } from "../../../api/schema.d.ts";
import { localDay } from "../../projects/ui/changelog.ts";
import { isReviewWaiting, type Session } from "../../sessions/data/sessionView.ts";
import type { LandingEntry } from "./workbenchView.ts";

// `workbench` FR-42 to FR-45, `ticket` BR-07, BR-08: the board's cards, from the tickets, the landing entries and the
// landed works. Pure: no React.

export type Ticket = components["schemas"]["Ticket"];
export type TicketType = Ticket["type"];
export type TicketStatus = Ticket["status"];
export type TicketFields = Ticket["fields"];
export type TicketTokens = NonNullable<Ticket["intakeTokens"]>;
type LandedPr = components["schemas"]["LandedPr"];
type ReviewKind = NonNullable<LandingEntry["review"]>["kind"];

export const TICKET_TYPES: readonly TicketType[] = ["dev", "idea", "bug"];
// FR-42: the columns in order, « Archivé » folded at the right.
export const COLUMNS: readonly TicketStatus[] = ["new", "accepted", "in_progress", "in_review", "ready", "done", "archived"];
// BR-07: « En review » is read from the ticket's work, never set by hand.
export type SettableStatus = Exclude<TicketStatus, "in_review">;
export const SETTABLE_COLUMNS = COLUMNS.filter((s): s is SettableStatus => s !== "in_review");
// FR-44: the only columns a card is dragged between.
export const DRAG_COLUMNS: ReadonlySet<TicketStatus> = new Set(["new", "accepted", "archived"]);
// FR-42: « Livré » shows its newest three first.
export const DONE_SHOWN = 3;

// FR-56: « À trier » and « Livré » fold on the person's toggle, remembered in this browser.
export const FOLDED_COLUMNS_KEY = "selo-ops/workbench/columns-folded";
const FOLDABLE: readonly TicketStatus[] = ["new", "done"];

export const parseFoldedColumns = (value: unknown): TicketStatus[] =>
  Array.isArray(value) ? FOLDABLE.filter((status) => value.includes(status)) : [];

export const toggleColumn = (folded: readonly TicketStatus[], status: TicketStatus): TicketStatus[] =>
  folded.includes(status) ? folded.filter((s) => s !== status) : [...folded, status];

// The board's grid: a folded column takes a narrow strip, an empty one a third of a share, the others share the width,
// so that the seven columns fit the board's area without scrolling sideways (the mockup's board).
export const boardTemplate = (folded: ReadonlySet<TicketStatus>, empty: ReadonlySet<TicketStatus> = new Set()): string =>
  COLUMNS.map((status) => (folded.has(status) ? "40px" : empty.has(status) ? "minmax(40px, 0.35fr)" : "minmax(0, 1fr)")).join(" ");

export interface Card {
  // The address's key: the ticket's number, `e:{worktree}` or `pr:{sha}` for a card of its own (BR-08).
  key: string;
  ticket: Ticket | null;
  type: TicketType;
  number: number | null;
  title: string;
  status: TicketStatus;
  entry: LandingEntry | null;
  // FR-72: while « En review », its review's kind and reason (`session` BR-87, `project` BR-19).
  review: { kind: ReviewKind; reason: string | null } | null;
  // The session whose review it waits on, when not its own (an orchestrator's child, BR-24); its detail opens it.
  reviewSessionId: string | null;
  // `branch`: the target it landed on, absent for the base (`session` BR-90).
  landed: { sha: string; version: string | null; date: string | null; branch?: string | null } | null;
  // Its age's start, the newest first in a column.
  at: string;
}

const sameSha = (a: string, b: string) => a.startsWith(b) || b.startsWith(a);

// BR-07: the person's status wins; else a landing recorded, else « En review » while its work's session waits on its review
// or its entry is held, else the entry holding its work (BR-18) waiting, else its own. `sessions`: the export's.
export function cardsOf(tickets: readonly Ticket[], entries: readonly LandingEntry[], landedPrs: readonly LandedPr[], sessions: readonly Session[] = []): Card[] {
  const claimed = new Set<string>();
  const cards: Card[] = tickets.map((t) => {
    // `ticket` BR-19: an entry of the project it was handed on to waits in that project's queue, never one of this board.
    const isWaitingElsewhere = t.landingWorktree !== null && t.landingProjectId !== null;
    const entry = t.landingWorktree === null || isWaitingElsewhere ? undefined : entries.find((e) => e.worktree === t.landingWorktree);
    if (entry !== undefined) claimed.add(entry.worktree);
    // shortcut: a ticket landed in another project finds no PR here, so its card shows no version; upgrade if asked.
    const pr = t.landed === null ? undefined : landedPrs.find((p) => sameSha(p.sha, t.landed?.sha ?? ""));
    const session = t.sessionId === null ? undefined : sessions.find((s) => s.id === t.sessionId);
    // BR-24: an orchestrator's ticket waits on the review of any of its children.
    const reviewing = session !== undefined && isReviewWaiting(session) ? session : isOrchestrated(t) ? sessions.find((s) => s.parentId === t.sessionId && isReviewWaiting(s)) : undefined;
    const isInReview = reviewing !== undefined || entry?.isHeld === true;
    const status: TicketStatus = t.isStatusManual ? t.status : t.landed !== null ? "done" : isInReview ? "in_review" : entry !== undefined || isWaitingElsewhere ? "ready" : t.status;
    // The entry's review first, as the session's track reads it (`session` BR-89).
    const review = status === "in_review" ? (entry?.review ?? reviewing?.review ?? null) : null;
    return {
      key: String(t.id),
      ticket: t,
      type: t.type,
      number: t.id,
      title: t.title,
      status,
      entry: entry ?? null,
      review: review === null ? null : { kind: review.kind, reason: review.reason },
      reviewSessionId: status === "in_review" && reviewing !== undefined && reviewing.id !== t.sessionId ? reviewing.id : null,
      landed: t.landed === null ? null : { sha: t.landed.sha, version: pr?.version ?? null, date: pr?.date ?? t.landed.at, branch: t.landed.branch ?? null },
      at: status === "done" ? (pr?.date ?? t.landed?.at ?? t.createdAt) : t.createdAt,
    };
  });
  // BR-08: an entry or a landed work no ticket claims is a Dev card of its own.
  for (const e of entries) {
    if (!claimed.has(e.worktree)) cards.push({ key: `e:${e.worktree}`, ticket: null, type: "dev", number: null, title: e.subject, status: e.isHeld ? "in_review" : "ready", entry: e, review: e.isHeld ? e.review : null, reviewSessionId: null, landed: null, at: e.readyAt });
  }
  for (const p of landedPrs) {
    if (!tickets.some((t) => t.landed !== null && sameSha(t.landed.sha, p.sha)))
      cards.push({ key: `pr:${p.sha}`, ticket: null, type: "dev", number: null, title: p.subject, status: "done", entry: null, review: null, reviewSessionId: null, landed: { sha: p.sha, version: p.version, date: p.date }, at: p.date });
  }
  return cards.sort((a, b) => b.at.localeCompare(a.at));
}

// `ticket` BR-21: days as a due date is written, `YYYY-MM-DD`, in the person's local time.
const nextDay = (day: string): string => {
  const [y, m, d] = day.split("-").map(Number);
  return localDay(new Date(y ?? 0, (m ?? 1) - 1, (d ?? 1) + 1).getTime());
};

// FR-62, `ticket` BR-21: a card's due date, overdue or today only while neither « Livré » nor « Archivé ».
export interface Due {
  kind: "overdue" | "today" | "tomorrow" | "date";
  date: string;
}
export function dueOf(card: Pick<Card, "status" | "ticket">, today: string): Due | null {
  const date = card.ticket?.dueDate;
  if (date == null) return null;
  const isOpen = card.status !== "done" && card.status !== "archived";
  if (isOpen && date < today) return { kind: "overdue", date };
  if (isOpen && date === today) return { kind: "today", date };
  return { kind: date === nextDay(today) ? "tomorrow" : "date", date };
}
const isOverdue = (card: Card, today: string) => dueOf(card, today)?.kind === "overdue";

// FR-43: a type filter, or « En retard » (FR-62), and a search on the title or the number (« 58 », « #58 »).
export type BoardFilter = TicketType | "all" | "overdue";
export function filterCards(cards: readonly Card[], filter: BoardFilter, search: string, today: string): Card[] {
  const q = search.trim().toLowerCase().replace(/^#/, "");
  const isKept = (c: Card) => (filter === "all" ? true : filter === "overdue" ? isOverdue(c, today) : c.type === filter);
  return cards.filter((c) => isKept(c) && (q === "" || c.title.toLowerCase().includes(q) || String(c.number ?? "") === q));
}

// FR-43: the counts of the filters, the cards still to do (neither « Livré » nor « Archivé »); FR-62: the overdue ones.
export function typeCounts(cards: readonly Card[], today: string): Record<BoardFilter, number> {
  const open = cards.filter((c) => c.status !== "done" && c.status !== "archived");
  return {
    all: open.length,
    dev: open.filter((c) => c.type === "dev").length,
    idea: open.filter((c) => c.type === "idea").length,
    bug: open.filter((c) => c.type === "bug").length,
    overdue: open.filter((c) => isOverdue(c, today)).length,
  };
}

export const columnOf = (cards: readonly Card[], status: TicketStatus) => cards.filter((c) => c.status === status);

// FR-01: a card picked in the address, `entry=` and `pr=` of the PR's links kept.
export function selectedKeyOf(params: { ticket: string | null; entry: string | null; pr: string | null }, cards: readonly Card[]): string | null {
  if (params.ticket !== null) return params.ticket;
  if (params.entry !== null) return cards.find((c) => c.entry?.worktree === params.entry)?.key ?? `e:${params.entry}`;
  if (params.pr !== null) return cards.find((c) => c.landed !== null && sameSha(c.landed.sha, params.pr ?? ""))?.key ?? `pr:${params.pr}`;
  return null;
}

// `ticket` BR-15: a handed ticket « En cours », or set back by hand to « À trier » or « Accepté », whose session runs
// nowhere, shown stalled and launched again; held, its work waits unsent behind its dev agent's question or pause, which
// the person opens instead, a relaunch waiting there the same.
const STALL_COLUMNS: ReadonlySet<TicketStatus> = new Set(["new", "accepted", "in_progress"]);
export const isStalled = (card: Pick<Card, "status" | "ticket">) => STALL_COLUMNS.has(card.status) && card.ticket !== null && card.ticket.stall !== null;
// BR-25: an orchestrator waiting on the person holds its ticket the same.
const HOLDS: ReadonlySet<Ticket["stall"]> = new Set(["agent_question", "agent_paused", "orchestrator_waiting"]);
export const isHeld = (card: Pick<Card, "status" | "ticket">) => isStalled(card) && HOLDS.has(card.ticket?.stall ?? null);
// BR-24: a ticket an orchestrator carries.
export const isOrchestrated = (ticket: Pick<Ticket, "launchMode"> | null) => ticket?.launchMode === "orchestrator";

// FR-48: the actions of a ticket by its type and status.
export type TicketAction = "accept" | "acceptDev" | "launchDev" | "launchFix" | "openAgent" | "openOrchestrator" | "relaunchOrchestrator" | "research" | "archive" | "restore";
export function actionsOf(card: Pick<Card, "type" | "status" | "ticket">): TicketAction[] {
  if (card.ticket === null) return [];
  const { type, status } = card;
  if (status === "archived") return ["restore"];
  // FR-68: an orchestrator's ticket opens it while at work or waiting, and relaunches it while it stalls (BR-25).
  if (isOrchestrated(card.ticket) && isStalled(card) && !isHeld(card)) return ["relaunchOrchestrator", "openOrchestrator", "archive"];
  if (isOrchestrated(card.ticket) && (isHeld(card) || status === "in_progress")) return ["openOrchestrator", "archive"];
  if (isHeld(card)) return ["openAgent", "archive"];
  if (isStalled(card)) return [type === "bug" ? "launchFix" : "launchDev", "openAgent", "archive"];
  const launch: TicketAction[] = card.ticket.handedAt !== null ? [] : type === "dev" || type === "idea" ? ["launchDev"] : type === "bug" ? ["launchFix"] : [];
  if (type === "idea") return status === "new" || status === "accepted" ? ["acceptDev", "research", ...launch, "archive"] : ["archive"];
  if (status === "new") return ["accept", ...launch, "archive"];
  if (status === "accepted") return [...launch, "archive"];
  return [];
}

// FR-46: the fiche's fields of each type, in order.
export const FIELDS_OF: Record<TicketType, readonly (keyof TicketFields)[]> = {
  dev: ["description"],
  idea: ["text", "scope"],
  bug: ["steps", "expected", "observed", "where", "evidence"],
};
// The long ones on several lines.
export const MULTILINE: ReadonlySet<keyof TicketFields> = new Set(["description", "text", "steps", "expected", "observed", "evidence"]);

