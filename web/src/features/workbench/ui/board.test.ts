import { describe, expect, it } from "vitest";
import { actionsOf, boardTemplate, cardsOf, columnOf, isLaunchedFromCard, deliveredCount, dueOf, filterCards, parseFoldedColumns, queuedReasonOf, selectedKeyOf, toggleColumn, typeCounts, type Ticket } from "./board.ts";
import type { LandingEntry } from "./workbenchView.ts";
import type { components } from "../../../api/schema.d.ts";

const ticket = (overrides: Partial<Ticket> = {}): Ticket => ({
  id: 1,
  type: "dev",
  status: "new",
  isStatusManual: false,
  passage: 1,
  title: "Export Markdown",
  fields: {},
  estimate: null,
  intake: "manual",
  rawText: null,
  // The generated type drops the null of a referenced schema; the API sends null.
  suggestedType: null as unknown as Ticket["suggestedType"],
  source: null,
  createdAt: "2026-11-20T10:00:00.000Z",
  handedAt: null,
  sessionId: null,
  landed: null,
  researchSessionId: null,
  history: [],
  isEstimating: false,
  stall: null,
  queuedBehind: null,
  landingWorktree: null,
  landingProjectId: null,
  review: null,
  isHeld: false,
  testChoice: null,
  ...overrides,
});
const entry = (worktree: string, sessionId: string | null, readyAt = "2026-11-22T10:00:00.000Z") => ({ worktree, sessionId, subject: `feat: ${worktree}`, readyAt }) as unknown as LandingEntry;
const pr = (sha: string, date: string) => ({ sha, subject: `feat: ${sha}`, version: "0.80", date }) as unknown as components["schemas"]["LandedPr"];

describe("cardsOf (workbench FR-42, `ticket` BR-07, BR-08)", () => {
  it("puts a ticket in the column the api computed, with the entry holding its work and its landed work", () => {
    const cards = cardsOf(
      [ticket({ id: 1, status: "review", sessionId: "s1", landingWorktree: "wt1" }), ticket({ id: 2, status: "done", sessionId: "s2", landed: { sha: "abc1234", at: "2026-11-21T00:00:00.000Z" } })],
      [entry("wt1", "s9")],
      [pr("abc1234ffff", "2026-11-21T09:00:00.000Z")],
    );
    expect(cards.find((c) => c.key === "1")).toMatchObject({ status: "review", entry: { worktree: "wt1" } });
    expect(cards.find((c) => c.key === "2")).toMatchObject({ status: "done", landed: { sha: "abc1234", version: "0.80" } });
    expect(cards).toHaveLength(2);
  });

  // `ticket` BR-19: its work waits in the queue of the project it was handed on to.
  it("reads « Prêt à merger » on an entry of another project, never taking this board's entry of the same worktree name", () => {
    const cards = cardsOf([ticket({ id: 1, status: "review", sessionId: "s1", landingWorktree: "wt1", landingProjectId: "C--WS-webapp-factory" })], [entry("wt1", "s9")], []);
    expect(cards.find((c) => c.key === "1")).toMatchObject({ status: "review", entry: null });
    expect(cards.find((c) => c.key === "e:wt1")).toMatchObject({ status: "review" });
  });

  // BR-07: an old status set by hand never overrides the computed one.
  it("never derives a column of its own from an old status set by hand", () => {
    const [card] = cardsOf([ticket({ status: "accepted", isStatusManual: true, sessionId: "s1" })], [], []);
    expect(card?.status).toBe("accepted");
  });

  it("makes an unclaimed entry or landed work a Dev card of its own, newest first", () => {
    const cards = cardsOf([], [entry("wt9", "sx", "2026-11-22T00:00:00.000Z")], [pr("def5678", "2026-11-23T00:00:00.000Z")]);
    expect(cards.map((c) => [c.key, c.type, c.status, c.number])).toEqual([
      ["pr:def5678", "dev", "done", null],
      ["e:wt9", "dev", "review", null],
    ]);
  });

  it("gives no card of its own to the landed work or waiting entry of an archived ticket not read (FR-73, BR-26)", () => {
    const cards = cardsOf([], [entry("wt1", "s1"), entry("wt2", "s2")], [pr("def5678ffff", "2026-11-23T00:00:00.000Z"), pr("abc1234", "2026-11-22T00:00:00.000Z")], { archivedLandedShas: ["def5678"], archivedWaitingWorktrees: ["wt1"] });
    expect(cards.map((c) => c.key)).toEqual(["e:wt2", "pr:abc1234"]);
  });

  it("keeps an archived ticket « Archivé » whatever its work, set by hand or not (BR-26)", () => {
    const landed = { sha: "abc1234", at: "2026-11-21T00:00:00.000Z" };
    const cards = cardsOf([ticket({ id: 1, status: "archived", landed }), ticket({ id: 2, status: "archived", sessionId: "s1", landingWorktree: "wt1" })], [entry("wt1", "s1")], [pr("abc1234", "2026-11-21T00:00:00.000Z")]);
    expect(cards.map((c) => [c.key, c.status])).toEqual([
      ["1", "archived"],
      ["2", "archived"],
    ]);
    expect(deliveredCount(cards)).toBe(0);
  });
});

describe("deliveredCount (workbench FR-73)", () => {
  it("counts the « Mergé » tickets alone, neither a work of its own nor another column", () => {
    const landed = { sha: "abc1234", at: "2026-11-21T00:00:00.000Z" };
    const cards = cardsOf([ticket({ id: 1, status: "done", landed }), ticket({ id: 2, status: "done", isStatusManual: true }), ticket({ id: 3, status: "accepted" })], [], [pr("abc1234", "2026-11-21T00:00:00.000Z"), pr("fff0000", "2026-11-22T00:00:00.000Z")]);
    expect([deliveredCount(cards), deliveredCount([])]).toEqual([2, 0]);
  });
});

describe("filters and counts (workbench FR-43)", () => {
  const cards = cardsOf([ticket({ id: 58, title: "Export" }), ticket({ id: 2, type: "bug", title: "Crash" }), ticket({ id: 3, type: "idea", status: "archived", title: "Thème" })], [], []);

  const today = "2026-12-07";

  it("filters by type and by title or number", () => {
    expect(filterCards(cards, "bug", "", today).map((c) => c.number)).toEqual([2]);
    expect(filterCards(cards, "all", "#58", today).map((c) => c.number)).toEqual([58]);
    expect(filterCards(cards, "all", "crash", today).map((c) => c.number)).toEqual([2]);
  });

  it("counts the open cards only", () => {
    expect(typeCounts(cards, today)).toEqual({ all: 2, dev: 1, idea: 0, bug: 1, overdue: 0 });
    expect(columnOf(cards, "archived")).toHaveLength(1);
  });

  it("keeps the overdue tickets of every column under « En retard », with their count, never a delivered or archived one (`ticket` BR-21)", () => {
    const dated = cardsOf(
      [
        ticket({ id: 1, dueDate: "2026-12-06" }),
        ticket({ id: 2, status: "building", dueDate: "2026-11-30" }),
        ticket({ id: 3, dueDate: "2026-12-07" }),
        ticket({ id: 4, status: "archived", dueDate: "2026-12-01" }),
        ticket({ id: 5, status: "done", landed: { sha: "abc", at: null }, dueDate: "2026-12-01" }),
        ticket({ id: 6 }),
      ],
      [],
      [],
    );

    expect(filterCards(dated, "overdue", "", today).map((c) => c.number).sort()).toEqual([1, 2]);
    expect(typeCounts(dated, today).overdue).toBe(2);
  });
});

describe("dueOf (workbench FR-62, `ticket` BR-21)", () => {
  const today = "2026-12-07";
  const card = (dueDate: string | null | undefined, status: Ticket["status"] = "accepted") => cardsOf([ticket({ status, isStatusManual: true, dueDate })], [], [])[0]!;

  it("reads a past day as overdue, today and tomorrow by name, a later day as its date, none without one", () => {
    expect(dueOf(card("2026-12-06"), today)).toEqual({ kind: "overdue", date: "2026-12-06" });
    expect(dueOf(card("2026-12-07"), today)).toEqual({ kind: "today", date: "2026-12-07" });
    expect(dueOf(card("2026-12-08"), today)).toEqual({ kind: "tomorrow", date: "2026-12-08" });
    expect(dueOf(card("2026-12-12"), today)).toEqual({ kind: "date", date: "2026-12-12" });
    expect(dueOf(card(null), today)).toBeNull();
    expect(dueOf(card(undefined), today)).toBeNull();
  });

  it("gives a delivered or archived ticket its plain date, never late nor today", () => {
    expect(dueOf(card("2026-12-01", "done"), today)?.kind).toBe("date");
    expect(dueOf(card("2026-12-07", "archived"), today)?.kind).toBe("date");
  });

  it("finds tomorrow across a month's end and a year's", () => {
    expect(dueOf(card("2027-01-01"), "2026-12-31")?.kind).toBe("tomorrow");
  });
});

describe("selectedKeyOf (workbench FR-01)", () => {
  it("maps a PR's links onto its card", () => {
    const cards = cardsOf([ticket({ id: 4, sessionId: "s1", landingWorktree: "wt1" })], [entry("wt1", "s1")], []);
    expect(selectedKeyOf({ ticket: "7", entry: null, pr: null }, cards)).toBe("7");
    expect(selectedKeyOf({ ticket: null, entry: "wt1", pr: null }, cards)).toBe("4");
    expect(selectedKeyOf({ ticket: null, entry: null, pr: "abc" }, cards)).toBe("pr:abc");
    expect(selectedKeyOf({ ticket: null, entry: null, pr: null }, cards)).toBeNull();
  });
});

describe("actionsOf (workbench FR-48)", () => {
  const of = (t: Partial<Ticket>, status = t.status ?? "new") => actionsOf({ type: t.type ?? "dev", status, ticket: ticket(t) });

  it("gives each type and status its actions", () => {
    expect(of({ type: "dev" })).toEqual(["accept", "launchDev", "archive"]);
    expect(of({ type: "bug", status: "accepted" })).toEqual(["launchFix", "archive"]);
    expect(of({ type: "idea" })).toEqual(["acceptDev", "research", "launchDev", "archive"]);
    expect(of({ type: "idea", status: "accepted", handedAt: "2026-11-22T00:00:00.000Z" })).toEqual(["acceptDev", "research", "archive"]);
    expect(of({ type: "dev", status: "archived" })).toEqual(["restore"]);
    expect(of({ type: "dev", status: "accepted", handedAt: "2026-11-22T00:00:00.000Z" })).toEqual(["archive"]);
    expect(of({ type: "dev", status: "building" })).toEqual([]);
    expect(actionsOf({ type: "dev", status: "review", ticket: null })).toEqual([]);
  });

  it("launches a stalled ticket again while in « Cadrage » or « Construction », a landing entry of its session moving it out (ticket BR-15)", () => {
    const handed = { status: "building" as const, handedAt: "2026-11-22T00:00:00.000Z", sessionId: "s-1", stall: "session_ended" as const };
    expect(of({ type: "dev", ...handed })).toEqual(["launchDev", "openAgent", "archive"]);
    expect(of({ type: "bug", ...handed })).toEqual(["launchFix", "openAgent", "archive"]);
    expect(of({ type: "idea", ...handed })).toEqual(["launchDev", "openAgent", "archive"]);
    expect(of({ type: "dev", ...handed, status: "framing" })).toEqual(["launchDev", "openAgent", "archive"]);
    const [card] = cardsOf([ticket({ type: "dev", ...handed, status: "review", landingWorktree: "w" })], [entry("w", "s-1")], []);
    expect(card?.status).toBe("review");
    expect(card === undefined ? null : actionsOf(card)).toEqual([]);
  });

  it("launches again a handed ticket set back by hand to « À lancer » with no session (ticket BR-15)", () => {
    const setBack = { status: "accepted" as const, isStatusManual: true, handedAt: "2026-11-22T00:00:00.000Z", stall: "no_session" as const };
    expect(of({ type: "dev", ...setBack })).toEqual(["launchDev", "openAgent", "archive"]);
    expect(of({ type: "dev", ...setBack, status: "new" })).toEqual(["launchDev", "openAgent", "archive"]);
  });

  it("opens the dev agent, never a relaunch, while its question or its pause holds the ticket's work (ticket BR-15)", () => {
    const held = { handedAt: "2026-11-22T00:00:00.000Z", stall: "agent_question" as const };
    expect(of({ type: "dev", status: "building", ...held })).toEqual(["openAgent", "archive"]);
    expect(of({ type: "bug", status: "accepted", ...held, stall: "agent_paused" })).toEqual(["openAgent", "archive"]);
    expect(of({ type: "dev", status: "framing", ...held, stall: "queued" })).toEqual(["openAgent", "archive"]);
    expect(of({ type: "dev", status: "accepted", handedAt: null, stall: "queued" })).toEqual(["openAgent", "archive"]);
  });

  it("follows an orchestrator's ticket: opened while at work or waiting, relaunched while it stalls (workbench FR-68, ticket BR-25)", () => {
    const orchestrated = { launchMode: "orchestrator" as const, handedAt: "2026-11-22T00:00:00.000Z", sessionId: "o-1", status: "building" as const };
    expect(of({ type: "dev", ...orchestrated })).toEqual(["openOrchestrator", "archive"]);
    expect(of({ type: "dev", ...orchestrated, status: "framing" })).toEqual(["openOrchestrator", "archive"]);
    expect(of({ type: "dev", ...orchestrated, stall: "orchestrator_waiting" })).toEqual(["openOrchestrator", "archive"]);
    expect(of({ type: "bug", ...orchestrated, stall: "session_ended" })).toEqual(["relaunchOrchestrator", "openOrchestrator", "archive"]);
    expect(of({ type: "dev", ...orchestrated, status: "review" })).toEqual([]);
  });
});

describe("isLaunchedFromCard (FR-44)", () => {
  const of = (t: Partial<Ticket>) => isLaunchedFromCard({ type: t.type ?? "dev", status: t.status ?? "new", ticket: ticket(t) });

  it("launches an accepted dev or bug not handed yet, and a stalled ticket again", () => {
    expect(of({ type: "dev", status: "accepted" })).toBe(true);
    expect(of({ type: "bug", status: "accepted" })).toBe(true);
    expect(of({ type: "idea", status: "accepted" })).toBe(false);
    expect(of({ type: "dev", status: "new" })).toBe(false);
    expect(of({ type: "dev", status: "building", handedAt: "2026-11-22T00:00:00.000Z", stall: "session_ended" })).toBe(true);
  });

  it("never launches a held ticket, handed from the board or not (ticket BR-15), nor an orchestrator's", () => {
    expect(of({ type: "dev", status: "framing", handedAt: "2026-11-22T00:00:00.000Z", stall: "queued" })).toBe(false);
    expect(of({ type: "dev", status: "accepted", handedAt: null, stall: "queued" })).toBe(false);
    expect(of({ type: "dev", status: "accepted", handedAt: null, stall: "agent_question" })).toBe(false);
    expect(of({ type: "dev", status: "building", handedAt: "2026-11-22T00:00:00.000Z", launchMode: "orchestrator", stall: "session_ended" })).toBe(false);
  });
});

describe("queuedReasonOf (FR-42, ticket BR-15)", () => {
  it("names the ticket the launch waits behind, else its session, else that it goes next", () => {
    const behind = { sessionId: "s-1", name: "Verbosité", ticketId: 296 };
    expect(queuedReasonOf({ queuedBehind: behind })).toEqual({ kind: "ticket", id: 296 });
    expect(queuedReasonOf({ queuedBehind: { ...behind, ticketId: null } })).toEqual({ kind: "session", name: "Verbosité" });
    expect(queuedReasonOf({ queuedBehind: { ...behind, ticketId: null, name: null } })).toEqual({ kind: "unnamed" });
    expect(queuedReasonOf({ queuedBehind: null })).toEqual({ kind: "released" });
  });
});

describe("folded columns (FR-56)", () => {
  it("keeps only « À trier » and « Mergé » from what the browser stored", () => {
    expect(parseFoldedColumns(["new", "done", "archived", 3, "new"])).toEqual(["new", "done"]);
    expect(parseFoldedColumns(null)).toEqual([]);
    expect(parseFoldedColumns("new")).toEqual([]);
  });

  it("toggles one column, leaving the other", () => {
    expect(toggleColumn(["done"], "new")).toEqual(["done", "new"]);
    expect(toggleColumn(["done", "new"], "done")).toEqual(["new"]);
  });

  it("gives a folded column a narrow strip in the grid", () => {
    const wide = "minmax(180px, 1fr)";
    expect(boardTemplate(new Set(["new", "archived"]))).toBe(["40px", wide, wide, wide, wide, wide, "40px"].join(" "));
    expect(boardTemplate(new Set())).toBe(Array(7).fill(wide).join(" "));
  });
});
