import type { components } from "../../../api/schema.d.ts";
import type { LandingEntry } from "./workbenchView.ts";

// `workbench` FR-42 to FR-45, `ticket` BR-07, BR-08: the board's cards, from the tickets, the landing entries and the
// landed works. Pure: no React.

export type Ticket = components["schemas"]["Ticket"];
export type TicketType = Ticket["type"];
export type TicketStatus = Ticket["status"];
export type TicketFields = Ticket["fields"];
export type TicketTokens = NonNullable<Ticket["intakeTokens"]>;
type LandedPr = components["schemas"]["LandedPr"];

export const TICKET_TYPES: readonly TicketType[] = ["dev", "idea", "bug"];
// FR-42: the columns in order, « Archivé » folded at the right.
export const COLUMNS: readonly TicketStatus[] = ["new", "accepted", "in_progress", "ready", "done", "archived"];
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

// The board's grid: a folded column takes a narrow strip, the others share the width.
export const boardTemplate = (folded: ReadonlySet<TicketStatus>): string =>
  COLUMNS.map((status) => (folded.has(status) ? "40px" : "minmax(180px, 1fr)")).join(" ");

export interface Card {
  // The address's key: the ticket's number, `e:{worktree}` or `pr:{sha}` for a card of its own (BR-08).
  key: string;
  ticket: Ticket | null;
  type: TicketType;
  number: number | null;
  title: string;
  status: TicketStatus;
  entry: LandingEntry | null;
  landed: { sha: string; version: string | null; date: string | null } | null;
  // Its age's start, the newest first in a column.
  at: string;
}

const sameSha = (a: string, b: string) => a.startsWith(b) || b.startsWith(a);

// BR-07: the person's status wins; else a landing recorded, else the entry holding its work (BR-18) waiting, else its own.
export function cardsOf(tickets: readonly Ticket[], entries: readonly LandingEntry[], landedPrs: readonly LandedPr[]): Card[] {
  const claimed = new Set<string>();
  const cards: Card[] = tickets.map((t) => {
    // `ticket` BR-19: an entry of the project it was handed on to waits in that project's queue, never one of this board.
    const isWaitingElsewhere = t.landingWorktree !== null && t.landingProjectId !== null;
    const entry = t.landingWorktree === null || isWaitingElsewhere ? undefined : entries.find((e) => e.worktree === t.landingWorktree);
    if (entry !== undefined) claimed.add(entry.worktree);
    // shortcut: a ticket landed in another project finds no PR here, so its card shows no version; upgrade if asked.
    const pr = t.landed === null ? undefined : landedPrs.find((p) => sameSha(p.sha, t.landed?.sha ?? ""));
    const status: TicketStatus = t.isStatusManual ? t.status : t.landed !== null ? "done" : entry !== undefined || isWaitingElsewhere ? "ready" : t.status;
    return {
      key: String(t.id),
      ticket: t,
      type: t.type,
      number: t.id,
      title: t.title,
      status,
      entry: entry ?? null,
      landed: t.landed === null ? null : { sha: t.landed.sha, version: pr?.version ?? null, date: pr?.date ?? t.landed.at },
      at: status === "done" ? (pr?.date ?? t.landed?.at ?? t.createdAt) : t.createdAt,
    };
  });
  // BR-08: an entry or a landed work no ticket claims is a Dev card of its own.
  for (const e of entries) {
    if (!claimed.has(e.worktree)) cards.push({ key: `e:${e.worktree}`, ticket: null, type: "dev", number: null, title: e.subject, status: "ready", entry: e, landed: null, at: e.readyAt });
  }
  for (const p of landedPrs) {
    if (!tickets.some((t) => t.landed !== null && sameSha(t.landed.sha, p.sha)))
      cards.push({ key: `pr:${p.sha}`, ticket: null, type: "dev", number: null, title: p.subject, status: "done", entry: null, landed: { sha: p.sha, version: p.version, date: p.date }, at: p.date });
  }
  return cards.sort((a, b) => b.at.localeCompare(a.at));
}

// FR-43: a type filter and a search on the title or the number (« 58 », « #58 »).
export function filterCards(cards: readonly Card[], type: TicketType | "all", search: string): Card[] {
  const q = search.trim().toLowerCase().replace(/^#/, "");
  return cards.filter((c) => (type === "all" || c.type === type) && (q === "" || c.title.toLowerCase().includes(q) || String(c.number ?? "") === q));
}

// FR-43: the counts of the filters, the cards still to do (neither « Livré » nor « Archivé »).
export function typeCounts(cards: readonly Card[]): Record<TicketType | "all", number> {
  const open = cards.filter((c) => c.status !== "done" && c.status !== "archived");
  return { all: open.length, dev: open.filter((c) => c.type === "dev").length, idea: open.filter((c) => c.type === "idea").length, bug: open.filter((c) => c.type === "bug").length };
}

export const columnOf = (cards: readonly Card[], status: TicketStatus) => cards.filter((c) => c.status === status);

// FR-01: a card picked in the address, `entry=` and `pr=` of the PR's links kept.
export function selectedKeyOf(params: { ticket: string | null; entry: string | null; pr: string | null }, cards: readonly Card[]): string | null {
  if (params.ticket !== null) return params.ticket;
  if (params.entry !== null) return cards.find((c) => c.entry?.worktree === params.entry)?.key ?? `e:${params.entry}`;
  if (params.pr !== null) return cards.find((c) => c.landed !== null && sameSha(c.landed.sha, params.pr ?? ""))?.key ?? `pr:${params.pr}`;
  return null;
}

// `ticket` BR-15: a ticket « En cours » whose session runs nowhere, shown stalled and launched again.
export const isStalled = (card: Pick<Card, "status" | "ticket">) => card.status === "in_progress" && card.ticket !== null && card.ticket.stall !== null;

// FR-48: the actions of a ticket by its type and status.
export type TicketAction = "accept" | "acceptDev" | "launchDev" | "launchFix" | "research" | "archive" | "restore";
export function actionsOf(card: Pick<Card, "type" | "status" | "ticket">): TicketAction[] {
  if (card.ticket === null) return [];
  const { type, status } = card;
  if (status === "archived") return ["restore"];
  if (isStalled(card)) return [type === "bug" ? "launchFix" : "launchDev", "archive"];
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

