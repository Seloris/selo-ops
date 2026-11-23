import { describe, expect, it } from "vitest";
import { linksOf, ticketOfSession } from "./ticketSessions.ts";

type Event = { at: string; kind: "session" | "research" | "created"; from: null; to: string | null };
const ticket = (id: number, history: Event[], sessionId: string | null = null, researchSessionId: string | null = null, handedAt: string | null = null) => ({
  id,
  sessionId,
  researchSessionId,
  handedAt,
  createdAt: "2026-11-01T00:00:00Z",
  history,
});
const ev = (kind: Event["kind"], to: string, at: string): Event => ({ at, kind, from: null, to });

describe("linksOf (ticket BR-11)", () => {
  it("links the dev session", () => {
    expect(linksOf(ticket(1, [ev("session", "s1", "2026-11-02T00:00:00Z")], "s1"))).toEqual([{ sessionId: "s1", at: "2026-11-02T00:00:00Z", isResearch: false }]);
  });

  it("links the research session", () => {
    expect(linksOf(ticket(1, [ev("research", "r1", "2026-11-02T00:00:00Z")], null, "r1"))).toEqual([{ sessionId: "r1", at: "2026-11-02T00:00:00Z", isResearch: true }]);
  });

  it("links an earlier launch's session the history keeps", () => {
    const links = linksOf(ticket(1, [ev("session", "old", "2026-11-02T00:00:00Z"), ev("session", "new", "2026-11-03T00:00:00Z")], "new"));
    expect(links.map((l) => l.sessionId)).toEqual(["new", "old"]);
  });

  it("links nothing when the ticket recorded no session", () => {
    expect(linksOf(ticket(1, [ev("created", "new", "2026-11-01T00:00:00Z")]))).toEqual([]);
  });

  it("lists newest first, each session once", () => {
    const links = linksOf(
      ticket(1, [ev("session", "a", "2026-11-02T00:00:00Z"), ev("research", "r", "2026-11-03T00:00:00Z"), ev("session", "a", "2026-11-04T00:00:00Z")], "a", "r"),
    );
    expect(links).toEqual([
      { sessionId: "a", at: "2026-11-04T00:00:00Z", isResearch: false },
      { sessionId: "r", at: "2026-11-03T00:00:00Z", isResearch: true },
    ]);
  });

  it("keeps a recorded session no event dated, at its creation", () => {
    expect(linksOf(ticket(1, [], "s1"))).toEqual([{ sessionId: "s1", at: "2026-11-01T00:00:00Z", isResearch: false }]);
  });

  it("dates a dev session no event dated at its hand-over", () => {
    expect(linksOf(ticket(1, [], "s1", null, "2026-11-06T00:00:00Z"))).toEqual([{ sessionId: "s1", at: "2026-11-06T00:00:00Z", isResearch: false }]);
  });
});

describe("ticketOfSession (ticket BR-11)", () => {
  it("gives the ticket that recorded the session last", () => {
    const first = ticket(1, [ev("session", "s", "2026-11-02T00:00:00Z")]);
    const last = ticket(2, [ev("session", "s", "2026-11-05T00:00:00Z")]);
    expect(ticketOfSession([first, last], "s")?.id).toBe(2);
    expect(ticketOfSession([last, first], "s")?.id).toBe(2);
  });

  it("gives null for a session no ticket recorded", () => {
    expect(ticketOfSession([ticket(1, [ev("session", "s", "2026-11-02T00:00:00Z")])], "other")).toBeNull();
  });
});
