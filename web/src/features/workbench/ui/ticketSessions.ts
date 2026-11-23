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

// The ticket a session is linked to: the one that recorded it last; null when none did.
export function ticketOfSession<T extends Linked>(tickets: readonly T[], sessionId: string): T | null {
  let found: { ticket: T; at: string } | null = null;
  for (const ticket of tickets) {
    const link = linksOf(ticket).find((l) => l.sessionId === sessionId);
    if (link !== undefined && (found === null || link.at > found.at)) found = { ticket, at: link.at };
  }
  return found?.ticket ?? null;
}
