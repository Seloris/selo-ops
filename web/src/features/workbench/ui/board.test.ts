import { describe, expect, it } from "vitest";
import { actionsOf, boardTemplate, cardsOf, columnOf, COLUMNS, dueOf, filterCards, parseFoldedColumns, selectedKeyOf, SETTABLE_COLUMNS, toggleColumn, typeCounts, type Ticket } from "./board.ts";
import type { LandingEntry } from "./workbenchView.ts";
import type { Session } from "../../sessions/data/sessionView.ts";
import type { components } from "../../../api/schema.d.ts";

const ticket = (overrides: Partial<Ticket> = {}): Ticket => ({
  id: 1,
  type: "dev",
  status: "new",
  isStatusManual: false,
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
  landingWorktree: null,
  landingProjectId: null,
  ...overrides,
});
const entry = (worktree: string, sessionId: string | null, readyAt = "2026-11-22T10:00:00.000Z") => ({ worktree, sessionId, subject: `feat: ${worktree}`, readyAt }) as unknown as LandingEntry;
const pr = (sha: string, date: string) => ({ sha, subject: `feat: ${sha}`, version: "0.80", date }) as unknown as components["schemas"]["LandedPr"];

describe("cardsOf (workbench FR-42, `ticket` BR-07, BR-08)", () => {
  it("moves a ticket to « Prêt à merger » on the entry holding its work, whatever its session, to « Livré » once landed", () => {
    const cards = cardsOf(
      [ticket({ id: 1, status: "in_progress", sessionId: "s1", landingWorktree: "wt1" }), ticket({ id: 2, status: "in_progress", sessionId: "s2", landed: { sha: "abc1234", at: "2026-11-21T00:00:00.000Z" } })],
      [entry("wt1", "s9")],
      [pr("abc1234ffff", "2026-11-21T09:00:00.000Z")],
    );
    expect(cards.find((c) => c.key === "1")).toMatchObject({ status: "ready", entry: { worktree: "wt1" } });
    expect(cards.find((c) => c.key === "2")).toMatchObject({ status: "done", landed: { sha: "abc1234", version: "0.80" } });
    expect(cards).toHaveLength(2);
  });

  // `ticket` BR-19: its work waits in the queue of the project it was handed on to.
  it("reads « Prêt à merger » on an entry of another project, never taking this board's entry of the same worktree name", () => {
    const cards = cardsOf([ticket({ id: 1, status: "in_progress", sessionId: "s1", landingWorktree: "wt1", landingProjectId: "C--WS-webapp-factory" })], [entry("wt1", "s9")], []);
    expect(cards.find((c) => c.key === "1")).toMatchObject({ status: "ready", entry: null });
    expect(cards.find((c) => c.key === "e:wt1")).toMatchObject({ status: "ready" });
  });

  it("keeps the person's status over the derived one", () => {
    const [card] = cardsOf([ticket({ status: "archived", isStatusManual: true, sessionId: "s1", landingWorktree: "wt1" })], [entry("wt1", "s1")], []);
    expect(card?.status).toBe("archived");
  });

  it("reads « En review » while its session's review waits or its entry is held, with the review's kind and reason, and lets it go once validated", () => {
    const waiting = { id: "s1", state: "job-done", review: { kind: "code", reason: "migration", points: [], isValidated: false, pass: 1, reviewedSha: null } } as unknown as Session;
    const [bySession] = cardsOf([ticket({ status: "in_progress", sessionId: "s1" })], [], [], [waiting]);
    expect(bySession).toMatchObject({ status: "in_review", review: { kind: "code", reason: "migration" } });
    const validated = { ...waiting, review: { ...waiting.review, isValidated: true } } as Session;
    expect(cardsOf([ticket({ status: "in_progress", sessionId: "s1" })], [], [], [validated])[0]?.status).toBe("in_progress");
    // A review of kind « none » never waits.
    const none = { ...waiting, review: { ...waiting.review, kind: "none" } } as Session;
    expect(cardsOf([ticket({ status: "in_progress", sessionId: "s1" })], [], [], [none])[0]?.status).toBe("in_progress");
    const held = { ...entry("wt1", "s1"), isHeld: true, review: { kind: "functional", reason: "2 choix", points: [] } } as LandingEntry;
    const [byEntry] = cardsOf([ticket({ status: "in_progress", sessionId: "s1", landingWorktree: "wt1" })], [held], []);
    expect(byEntry).toMatchObject({ status: "in_review", review: { kind: "functional", reason: "2 choix" } });
    expect(cardsOf([], [held], [])[0]).toMatchObject({ key: "e:wt1", status: "in_review" });
    // The person's status and a landing win.
    expect(cardsOf([ticket({ status: "archived", isStatusManual: true, sessionId: "s1" })], [], [], [waiting])[0]?.status).toBe("archived");
    expect(cardsOf([ticket({ sessionId: "s1", landed: { sha: "abc", at: null, branch: "feat/x" } })], [], [], [waiting])[0]).toMatchObject({ status: "done", review: null, landed: { branch: "feat/x" } });
  });

  it("reads the held entry's review before its session's, as the work's track does", () => {
    const waiting = { id: "s1", state: "job-done", review: { kind: "code", reason: "migration", points: [], isValidated: false, pass: 1, reviewedSha: null } } as unknown as Session;
    const held = { ...entry("wt1", "s1"), isHeld: true, review: { kind: "functional", reason: "2 choix", points: [] } } as LandingEntry;
    expect(cardsOf([ticket({ status: "in_progress", sessionId: "s1", landingWorktree: "wt1" })], [held], [], [waiting])[0]?.review).toEqual({ kind: "functional", reason: "2 choix" });
  });

  it("lifts an orchestrator's ticket to « En review » while one of its children waits on its review, and lets it go after (BR-24)", () => {
    const child = { id: "c1", parentId: "o1", state: "job-done", review: { kind: "code", reason: "migration", points: [], isValidated: false, pass: 1, reviewedSha: null } } as unknown as Session;
    const orchestrated = ticket({ status: "in_progress", sessionId: "o1", launchMode: "orchestrator" });
    expect(cardsOf([orchestrated], [], [], [child])[0]).toMatchObject({ status: "in_review", review: { kind: "code", reason: "migration" }, reviewSessionId: "c1" });
    const validated = { ...child, review: { ...child.review, isValidated: true } } as Session;
    expect(cardsOf([orchestrated], [], [], [validated])[0]?.status).toBe("in_progress");
    // A plain ticket never reads another session's child.
    expect(cardsOf([ticket({ status: "in_progress", sessionId: "o1" })], [], [], [child])[0]?.status).toBe("in_progress");
  });

  it("puts « En review » between « En cours » and « Prêt à merger », never in the status menu (FR-42, BR-07)", () => {
    expect(COLUMNS).toEqual(["new", "accepted", "in_progress", "in_review", "ready", "done", "archived"]);
    expect(SETTABLE_COLUMNS).not.toContain("in_review");
    expect(SETTABLE_COLUMNS).toHaveLength(6);
  });

  it("makes an unclaimed entry or landed work a Dev card of its own, newest first", () => {
    const cards = cardsOf([], [entry("wt9", "sx", "2026-11-22T00:00:00.000Z")], [pr("def5678", "2026-11-23T00:00:00.000Z")]);
    expect(cards.map((c) => [c.key, c.type, c.status, c.number])).toEqual([
      ["pr:def5678", "dev", "done", null],
      ["e:wt9", "dev", "ready", null],
    ]);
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
        ticket({ id: 2, status: "in_progress", dueDate: "2026-11-30" }),
        ticket({ id: 3, dueDate: "2026-12-07" }),
        ticket({ id: 4, status: "archived", dueDate: "2026-12-01" }),
        ticket({ id: 5, landed: { sha: "abc", at: null }, dueDate: "2026-12-01" }),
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
    expect(of({ type: "dev", status: "in_progress" })).toEqual([]);
    expect(actionsOf({ type: "dev", status: "ready", ticket: null })).toEqual([]);
  });

  it("launches a stalled ticket again while « En cours », a landing entry of its session moving it out (ticket BR-15)", () => {
    const handed = { status: "in_progress" as const, handedAt: "2026-11-22T00:00:00.000Z", sessionId: "s-1", stall: "session_ended" as const };
    expect(of({ type: "dev", ...handed })).toEqual(["launchDev", "openAgent", "archive"]);
    expect(of({ type: "bug", ...handed })).toEqual(["launchFix", "openAgent", "archive"]);
    expect(of({ type: "idea", ...handed })).toEqual(["launchDev", "openAgent", "archive"]);
    const [card] = cardsOf([ticket({ type: "dev", ...handed, landingWorktree: "w" })], [entry("w", "s-1")], []);
    expect(card?.status).toBe("ready");
    expect(card === undefined ? null : actionsOf(card)).toEqual([]);
  });

  it("launches again a handed ticket set back by hand to « Accepté » with no session (ticket BR-15)", () => {
    const setBack = { status: "accepted" as const, isStatusManual: true, handedAt: "2026-11-22T00:00:00.000Z", stall: "no_session" as const };
    expect(of({ type: "dev", ...setBack })).toEqual(["launchDev", "openAgent", "archive"]);
    expect(of({ type: "dev", ...setBack, status: "new" })).toEqual(["launchDev", "openAgent", "archive"]);
  });

  it("opens the dev agent, never a relaunch, while its question or its pause holds the ticket's work (ticket BR-15)", () => {
    const held = { handedAt: "2026-11-22T00:00:00.000Z", stall: "agent_question" as const };
    expect(of({ type: "dev", status: "in_progress", ...held })).toEqual(["openAgent", "archive"]);
    expect(of({ type: "bug", status: "accepted", ...held, stall: "agent_paused" })).toEqual(["openAgent", "archive"]);
  });

  it("follows an orchestrator's ticket: opened while at work or waiting, relaunched while it stalls (workbench FR-68, ticket BR-25)", () => {
    const orchestrated = { launchMode: "orchestrator" as const, handedAt: "2026-11-22T00:00:00.000Z", sessionId: "o-1", status: "in_progress" as const };
    expect(of({ type: "dev", ...orchestrated })).toEqual(["openOrchestrator", "archive"]);
    expect(of({ type: "dev", ...orchestrated, stall: "orchestrator_waiting" })).toEqual(["openOrchestrator", "archive"]);
    expect(of({ type: "bug", ...orchestrated, stall: "session_ended" })).toEqual(["relaunchOrchestrator", "openOrchestrator", "archive"]);
    expect(of({ type: "dev", ...orchestrated, status: "ready" })).toEqual([]);
  });
});

describe("folded columns (FR-56)", () => {
  it("keeps only « À trier » and « Livré » from what the browser stored", () => {
    expect(parseFoldedColumns(["new", "done", "archived", 3, "new"])).toEqual(["new", "done"]);
    expect(parseFoldedColumns(null)).toEqual([]);
    expect(parseFoldedColumns("new")).toEqual([]);
  });

  it("toggles one column, leaving the other", () => {
    expect(toggleColumn(["done"], "new")).toEqual(["done", "new"]);
    expect(toggleColumn(["done", "new"], "done")).toEqual(["new"]);
  });

  it("gives a folded column a narrow strip and an empty one a small share, so that the seven columns fit", () => {
    const wide = "minmax(0, 1fr)";
    const small = "minmax(40px, 0.35fr)";
    expect(boardTemplate(new Set(["new", "archived"]))).toBe(["40px", wide, wide, wide, wide, wide, "40px"].join(" "));
    expect(boardTemplate(new Set())).toBe(Array(7).fill(wide).join(" "));
    expect(boardTemplate(new Set(["new"]), new Set(["new", "accepted"]))).toBe(["40px", small, wide, wide, wide, wide, wide].join(" "));
  });
});
