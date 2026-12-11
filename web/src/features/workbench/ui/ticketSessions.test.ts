import { describe, expect, it } from "vitest";
import { childLane, childSessionsOf, groupedLinks, linksOf, stateCounts, ticketOfSession } from "./ticketSessions.ts";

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

describe("an orchestrator's children (workbench FR-52, FR-68)", () => {
  const child = (to: string, at: string) => ({ at, kind: "session" as const, from: "orch", to });
  const orchestrated = { launchMode: "orchestrator" as const, sessionId: "orch", history: [ev("session", "old", "2026-11-01T00:00:00Z"), child("c1", "2026-11-03T00:00:00Z"), child("c2", "2026-11-04T00:00:00Z")] };
  const links = [
    { sessionId: "c2", at: "2026-11-04T00:00:00Z", isResearch: false },
    { sessionId: "c1", at: "2026-11-03T00:00:00Z", isResearch: false },
    { sessionId: "orch", at: "2026-11-02T00:00:00Z", isResearch: false },
    { sessionId: "old", at: "2026-11-01T00:00:00Z", isResearch: false },
  ];

  it("lists each child under its orchestrator, newest first, the orchestrator marked", () => {
    expect(groupedLinks(orchestrated, links).map((l) => [l.sessionId, l.isChild, l.isOrchestrator])).toEqual([
      ["orch", false, true],
      ["c2", true, false],
      ["c1", true, false],
      ["old", false, false],
    ]);
  });

  it("keeps a replaced orchestrator's children under it, the new one's under the new one", () => {
    // Arrange: `old` started c1, then `orch` replaced it and started c2.
    const replaced = { ...orchestrated, history: [ev("session", "old", "2026-11-01T00:00:00Z"), { ...child("c1", "2026-11-03T00:00:00Z"), from: "old" }, child("c2", "2026-11-04T00:00:00Z")] };

    // Act, Assert
    expect(groupedLinks(replaced, links).map((l) => [l.sessionId, l.isChild, l.isOrchestrator])).toEqual([
      ["orch", false, true],
      ["c2", true, false],
      ["old", false, true],
      ["c1", true, false],
    ]);
  });

  it("groups nothing on a dev agent's ticket", () => {
    expect(groupedLinks({ ...orchestrated, launchMode: undefined }, links).every((l) => !l.isChild && !l.isOrchestrator)).toBe(true);
  });

  it("takes the children the ticket recorded, a replaced orchestrator's too, none on a dev agent's ticket", () => {
    const replaced = { ...orchestrated, history: [...orchestrated.history, { ...child("c3", "2026-11-05T00:00:00Z"), from: "old" }] };
    const sessions = [{ id: "c1" }, { id: "x" }, { id: "orch" }, { id: "c3" }];
    expect(childSessionsOf(replaced, sessions).map((s) => s.id)).toEqual(["c1", "c3"]);
    expect(childSessionsOf({ ...orchestrated, launchMode: undefined }, sessions)).toEqual([]);
  });

  it("counts the children by tone: done, waiting, at work, then the rest", () => {
    expect(stateCounts(["pulse", "turn", "warn", "done", "pulse"])).toEqual([
      { tone: "done", count: 1 },
      { tone: "warn", count: 1 },
      { tone: "pulse", count: 2 },
      { tone: "turn", count: 1 },
    ]);
    expect(stateCounts([])).toEqual([]);
  });

  it("reads a child's bare lane, a build its blueprint, any other none", () => {
    expect(childLane({ flow: "pilot", skill: "fastlane" })).toBe("fastlane");
    expect(childLane({ flow: "pilot", skill: "build" })).toBe("blueprint");
    expect(childLane({ flow: "blueprint", skill: "review" })).toBe("blueprint");
    expect(childLane({ flow: "fastlane", skill: null })).toBe("fastlane");
    expect(childLane({ flow: "pilot", skill: "pilot" })).toBeNull();
    expect(childLane({ flow: "free", skill: null })).toBeNull();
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
