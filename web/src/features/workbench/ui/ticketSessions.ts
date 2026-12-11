import type { Ticket } from "./board.ts";

// `ticket` BR-11: the sessions a ticket recorded, each with when it recorded it and whether it is a research.
export type TicketSessionLink = { sessionId: string; at: string; isResearch: boolean };

type Linked = Pick<Ticket, "sessionId" | "researchSessionId" | "history" | "handedAt" | "createdAt">;

// Newest first, each session once: the history's `session` and `research` events (BR-09), plus the dev session (BR-06)
// and the research (BR-10) the ticket holds, at its hand-over or creation when no event recorded them.
export function linksOf(ticket: Linked): TicketSessionLink[] {
  const all: TicketSessionLink[] = ticket.history.flatMap((h) => ((h.kind === "session" || h.kind === "research") && h.to !== null ? [{ sessionId: h.to, at: h.at, isResearch: h.kind === "research" }] : []));
  if (ticket.sessionId !== null) all.push({ sessionId: ticket.sessionId, at: ticket.handedAt ?? ticket.createdAt, isResearch: false });
  if (ticket.researchSessionId !== null) all.push({ sessionId: ticket.researchSessionId, at: ticket.createdAt, isResearch: true });
  const newest = new Map<string, TicketSessionLink>();
  for (const link of all) {
    const known = newest.get(link.sessionId);
    if (known === undefined || link.at > known.at) newest.set(link.sessionId, link);
  }
  return [...newest.values()].sort((a, b) => b.at.localeCompare(a.at));
}

// `ticket` BR-24: an orchestrator's ticket and the children it recorded, each mapped to the orchestrator that started it
// (`session` events whose `from` is not null), any orchestrator the ticket recorded, so that a replaced one's keep theirs.
type Orchestrated = Pick<Ticket, "launchMode" | "sessionId" | "history">;
const parentsOf = (ticket: Orchestrated): Map<string, string> =>
  new Map(ticket.launchMode === "orchestrator" ? ticket.history.flatMap((h) => (h.kind === "session" && h.from !== null && h.to !== null ? [[h.to, h.from] as const] : [])) : []);

// `workbench` FR-52: the links in order, each child under its own orchestrator's link (`isChild`), newest first there too, a
// child whose orchestrator is not linked in place; `isOrchestrator` on the ticket's orchestrator and on any that started one.
export function groupedLinks(ticket: Orchestrated, links: readonly TicketSessionLink[]): (TicketSessionLink & { isChild: boolean; isOrchestrator: boolean })[] {
  const parents = parentsOf(ticket);
  const orchestrators = new Set([...parents.values(), ...(ticket.launchMode === "orchestrator" && ticket.sessionId !== null ? [ticket.sessionId] : [])]);
  const linked = new Set(links.map((l) => l.sessionId));
  const isNested = (l: TicketSessionLink) => linked.has(parents.get(l.sessionId) ?? "");
  const row = (l: TicketSessionLink) => ({ ...l, isChild: parents.has(l.sessionId), isOrchestrator: orchestrators.has(l.sessionId) });
  return links.filter((l) => !isNested(l)).flatMap((l) => [row(l), ...links.filter((c) => isNested(c) && parents.get(c.sessionId) === l.sessionId).map(row)]);
}

// FR-68: the children the ticket recorded that the export lists.
export const childSessionsOf = <S extends { id: string }>(ticket: Orchestrated, sessions: readonly S[]): S[] => {
  const parents = parentsOf(ticket);
  return sessions.filter((s) => parents.has(s.id));
};

// FR-52: a child's bare lane, « fastlane » or « blueprint », its running skill (a build reads its blueprint) else its flow,
// so that an autonomous pilot's child reads its lane alone; null for any other, which keeps its type of work.
const CHILD_LANES: Readonly<Record<string, "fastlane" | "blueprint">> = { fastlane: "fastlane", blueprint: "blueprint", build: "blueprint" };
export const childLane = (s: { flow: string; skill: string | null }): "fastlane" | "blueprint" | null => CHILD_LANES[s.skill ?? ""] ?? CHILD_LANES[s.flow] ?? null;

// FR-68: the children counted by tone (`sessions-live` FR-10), in the card's order: done, waiting, at work, then the rest.
const TONE_ORDER = ["done", "warn", "danger", "pulse", "turn", "idle", "off"];
export function stateCounts<T extends string>(tones: readonly T[]): { tone: T; count: number }[] {
  const counts = new Map<T, number>();
  for (const tone of tones) counts.set(tone, (counts.get(tone) ?? 0) + 1);
  return [...counts].map(([tone, count]) => ({ tone, count })).sort((a, b) => TONE_ORDER.indexOf(a.tone) - TONE_ORDER.indexOf(b.tone));
}

// The ticket a session is linked to: the one that recorded it last; null when none did.
export function ticketOfSession<T extends Linked>(tickets: readonly T[], sessionId: string): T | null {
  let found: { ticket: T; at: string } | null = null;
  for (const ticket of tickets) {
    const link = linksOf(ticket).find((l) => l.sessionId === sessionId);
    if (link !== undefined && (found === null || link.at > found.at)) found = { ticket, at: link.at };
  }
  return found?.ticket ?? null;
}
