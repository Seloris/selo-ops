import { describe, expect, it, vi } from "vitest";
import { EMPTY_CHOICE, type NotifyChoice } from "../../../shared/lib/flags.ts";
import type { Session, SessionState } from "../../sessions/data/sessionView.ts";
import { DONE_MS, desktopInvoke, desktopMode, doneEndsAt, isWebPushUsed, isWorkUnderWay, lookOf, noticesOf, switchDesktopMode, todoCount } from "./desktop.ts";

const NOW = Date.parse("2026-12-23T10:00:00.000Z");
// Only what these rules read; the rest of a session does not matter here.
const session = (id: string, state: SessionState, extra: Partial<Session> = {}) => ({ id, state, isClosed: false, isArchived: false, waits: [], review: null, quotaWait: null, ...extra }) as Session;
const choice = (over: Partial<NotifyChoice>): NotifyChoice => ({ ...EMPTY_CHOICE, ...over });

describe("desktopInvoke", () => {
  it("is null outside the desktop app, so that nothing is sent", () => {
    expect(desktopInvoke()).toBeNull();
    expect(desktopMode()).toBeNull();
  });

  it("in the app's window, reads the mode from the dev front and sends the switch to the app", () => {
    // Arrange
    const invoke = vi.fn(() => Promise.resolve());
    vi.stubGlobal("window", { __TAURI__: { core: { invoke } } });
    try {
      // Act
      const mode = desktopMode();
      switchDesktopMode("build");
      // Assert: Vitest serves the code as Vite's dev server does.
      expect(mode).toBe("dev");
      expect(invoke).toHaveBeenCalledWith("set_mode", { mode: "build" });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("isWebPushUsed", () => {
  // WebView2 has the web push APIs but denies their permission: the window showed « Notifications bloquées par le navigateur ».
  const pushApis = { PushManager: class {}, Notification: class {} };

  it("is true in a browser with web push", () => {
    // Arrange
    vi.stubGlobal("window", { ...pushApis });
    vi.stubGlobal("navigator", { serviceWorker: {} });
    try {
      // Act, Assert
      expect(isWebPushUsed()).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("is false in the desktop app's window, which notifies through Windows", () => {
    // Arrange
    vi.stubGlobal("window", { ...pushApis, __TAURI__: { core: { invoke: vi.fn() } } });
    vi.stubGlobal("navigator", { serviceWorker: {} });
    try {
      // Act, Assert
      expect(isWebPushUsed()).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("todoCount", () => {
  it("counts the open sessions « à traiter » only", () => {
    // Arrange
    const sessions = [
      session("a", "awaiting-answer"),
      session("b", "stopped"),
      session("c", "working"),
      session("d", "awaiting-commit", { isArchived: true }),
      session("e", "awaiting-permission", { isClosed: true }),
      // `dev-agent` BR-09: an agent Selo Ops stopped is « En pause », never « à traiter ».
      session("f", "stopped", { isDevAgent: true, isStopped: true }),
    ];

    // Act / Assert
    expect(todoCount(sessions)).toBe(2);
  });
});

describe("isWorkUnderWay", () => {
  it("is true while an open session is « En cours » or starting, a project's agent included (`desktop` BR-07)", () => {
    expect(isWorkUnderWay([session("a", "job-done"), session("b", "working")], NOW)).toBe(true);
    expect(isWorkUnderWay([session("a", "starting")], NOW)).toBe(true);
    expect(isWorkUnderWay([session("d", "working", { isDevAgent: true })], NOW)).toBe(true);
  });

  it("is false when each session waits, is over, or is closed, archived or paused", () => {
    const over: SessionState[] = ["awaiting-answer", "awaiting-permission", "awaiting-commit", "start-blocked", "stopped", "turn-ended", "job-done"];
    expect(isWorkUnderWay([], NOW)).toBe(false);
    expect(isWorkUnderWay(over.map((state) => session(state, state)), NOW)).toBe(false);
    expect(isWorkUnderWay([session("a", "working", { isClosed: true }), session("b", "working", { isArchived: true }), session("d", "working", { isDevAgent: true, isStopped: true })], NOW)).toBe(false);
  });
});

describe("isWorkUnderWay, a session waiting for its quota's reset", () => {
  const waiting = (resetsAt: string | null) => [session("a", "working", { quotaWait: { resetsAt } })];

  it("counts while the reset is due within 5 hours, or not known yet, never beyond", () => {
    expect(isWorkUnderWay(waiting(new Date(NOW + 5 * 60 * 60_000).toISOString()), NOW)).toBe(true);
    expect(isWorkUnderWay(waiting(null), NOW)).toBe(true);
    expect(isWorkUnderWay(waiting(new Date(NOW + 5 * 60 * 60_000 + 1).toISOString()), NOW)).toBe(false);
  });

  it("counts no more once its reset is over 15 minutes past, its resume failing since", () => {
    expect(isWorkUnderWay(waiting(new Date(NOW - 15 * 60_000).toISOString()), NOW)).toBe(true);
    expect(isWorkUnderWay(waiting(new Date(NOW - 15 * 60_000 - 1).toISOString()), NOW)).toBe(false);
  });
});

describe("noticesOf", () => {
  it("raises nothing again for a session a reply was resuming, back in its state (`session` BR-70)", () => {
    // Arrange
    const choice = { states: ["job-done"], flagged: [], notify: [], projects: {} } as unknown as NotifyChoice;
    const session = (extra: Partial<Session>) => ({ id: "a", projectId: "p", state: "job-done", replyBlock: null, isClosed: false, isArchived: false, isStopped: false, isBugMonitor: false, isDevAgent: false, pendingProposals: 0, attention: null, review: null, ...extra }) as Session;
    const first = noticesOf(null, [session({})], choice);

    // Act
    const resuming = noticesOf(first.seen, [session({ state: "working", replyBlock: "replied" })], choice);
    const back = noticesOf(resuming.seen, [session({})], choice);

    // Assert
    expect([...resuming.raised, ...back.raised]).toEqual([]);
  });

  it("raises « Review attendue » where it is checked, a « Terminé » only where « Terminé » is (`session` BR-93)", () => {
    // Arrange
    const review: Session["review"] = { kind: "code", reason: "migration", points: [], isValidated: false, pass: 1, reviewedSha: null };
    const first = noticesOf(null, [session("a", "working"), session("b", "working")], choice({ states: ["awaiting-review"] }));

    // Act
    const next = noticesOf(first.seen, [session("a", "job-done", { review }), session("b", "job-done")], choice({ states: ["awaiting-review"] }));

    // Assert
    expect(next.raised.map((s) => s.id)).toEqual(["a"]);
    expect(next.seen.get("a")).toBe("awaiting-review");
  });

  it("raises a guided review waiting where « Attend ta réponse » is checked (`session` BR-97)", () => {
    const guidedReview: Session["guidedReview"] = { isWaiting: true, isResuming: false, lane: "fastlane", base: null, isLaunched: false, checks: { tests: null, browser: null }, files: [], at: "2026-12-19T10:00:00.000Z" };
    const first = noticesOf(null, [session("a", "working"), session("b", "working")], choice({ states: ["awaiting-answer"] }));
    const next = noticesOf(first.seen, [session("a", "turn-ended", { guidedReview }), session("b", "turn-ended")], choice({ states: ["awaiting-answer"] }));
    expect(next.raised.map((s) => s.id)).toEqual(["a"]);
    expect(next.seen.get("a")).toBe("awaiting-guided-review");
  });

  const checked = choice({ states: ["awaiting-answer"] });

  it("raises nothing on the first read, whatever the states", () => {
    // Act
    const { raised, seen } = noticesOf(null, [session("a", "awaiting-answer")], checked);

    // Assert
    expect(raised).toEqual([]);
    expect(seen.get("a")).toBe("awaiting-answer");
  });

  it("raises a session that enters a checked state, once", () => {
    // Arrange
    const first = noticesOf(null, [session("a", "working")], checked);

    // Act
    const second = noticesOf(first.seen, [session("a", "awaiting-answer")], checked);
    const third = noticesOf(second.seen, [session("a", "awaiting-answer")], checked);

    // Assert
    expect(second.raised.map((s) => s.id)).toEqual(["a"]);
    expect(third.raised).toEqual([]);
  });

  it("raises nothing for a state the bell does not check", () => {
    // Arrange
    const first = noticesOf(null, [session("a", "working")], checked);

    // Act
    const { raised } = noticesOf(first.seen, [session("a", "stopped")], checked);

    // Assert
    expect(raised).toEqual([]);
  });

  it("raises by the project's own choice, never for a project on « Aucune » (app FR-36)", () => {
    // Arrange
    const own = choice({ states: ["awaiting-answer"], projects: { p: { mode: "custom", states: ["stopped"] }, q: { mode: "none", states: [] } } });
    const sessions = (state: SessionState) => [session("a", state, { projectId: "p" }), session("b", state, { projectId: "q" }), session("c", state, { projectId: "r" })];
    const first = noticesOf(null, sessions("working"), own);

    // Act
    const stopped = noticesOf(first.seen, sessions("stopped"), own);
    const answer = noticesOf(stopped.seen, sessions("awaiting-answer"), own);

    // Assert
    expect(stopped.raised.map((s) => s.id)).toEqual(["a"]);
    expect(answer.raised.map((s) => s.id)).toEqual(["c"]);
  });

  it("raises a flagged session with its switch on at the end of its turn, whatever the bell checks", () => {
    // Arrange
    const flagged = choice({ flagged: ["a", "b"], notify: ["a"] });
    const first = noticesOf(null, [session("a", "working"), session("b", "working")], flagged);

    // Act
    const { raised } = noticesOf(first.seen, [session("a", "turn-ended"), session("b", "job-done")], flagged);

    // Assert
    expect(raised.map((s) => s.id)).toEqual(["a"]);
  });

  it("never raises the bug monitor by a switch stored before, only by a state the bell checks", () => {
    // Arrange
    const flagged = choice({ states: ["awaiting-answer"], flagged: ["m"], notify: ["m"] });
    const first = noticesOf(null, [session("m", "working", { isBugMonitor: true })], flagged);

    // Act
    const ended = noticesOf(first.seen, [session("m", "turn-ended", { isBugMonitor: true })], flagged);
    const asking = noticesOf(ended.seen, [session("m", "awaiting-answer", { isBugMonitor: true })], flagged);

    // Assert
    expect(ended.raised).toEqual([]);
    expect(asking.raised.map((s) => s.id)).toEqual(["m"]);
  });

  it("ignores closed and archived sessions, and keeps the last state of a session missing from a read", () => {
    // Arrange
    const first = noticesOf(null, [session("a", "working"), session("b", "working")], checked);
    const missing = noticesOf(first.seen, [session("b", "awaiting-answer", { isArchived: true })], checked);

    // Act
    const back = noticesOf(missing.seen, [session("a", "working")], checked);

    // Assert
    expect(missing.raised).toEqual([]);
    expect(back.raised).toEqual([]);
    expect(back.seen.get("a")).toBe("working");
  });

  it("never raises an agent going « En pause » by « Arrêtée », and raises a dev agent's switch at « En attente »", () => {
    // Arrange
    const bell = choice({ states: ["stopped", "turn-ended"], flagged: ["d"], notify: ["d"] });
    const agent = { isDevAgent: true };
    const first = noticesOf(null, [session("d", "working", agent), session("m", "working", { isBugMonitor: true })], bell);

    // Act
    const paused = noticesOf(first.seen, [session("d", "stopped", { ...agent, isStopped: true }), session("m", "turn-ended", { isBugMonitor: true })], bell);
    const waiting = noticesOf(paused.seen, [session("d", "turn-ended", agent), session("m", "turn-ended", { isBugMonitor: true })], bell);

    // Assert
    expect(paused.raised).toEqual([]);
    expect(waiting.raised.map((s) => s.id)).toEqual(["d"]);
  });
});

describe("lookOf", () => {
  const now = Date.parse("2026-11-20T12:00:00Z");
  const at = (msAgo: number) => ({ updatedAt: new Date(now - msAgo).toISOString() });

  it("takes the most urgent look: question, then au travail, then terminé, then au repos", () => {
    // Arrange
    const done = session("d", "job-done", at(0));
    const working = session("w", "working", at(0));
    const asking = session("q", "awaiting-commit", at(0));

    // Act / Assert
    expect(lookOf([done, working, asking], now)).toBe("question");
    expect(lookOf([done, working], now)).toBe("working");
    expect(lookOf([done, session("s", "starting", at(0))], now)).toBe("working");
    expect(lookOf([done, session("t", "turn-ended", at(DONE_MS + 1))], now)).toBe("done");
    expect(lookOf([], now)).toBe("idle");
  });

  it("shows terminé for 10 minutes after the session's own last update, for « Job done » and « Tour terminé »", () => {
    // Act / Assert
    expect(lookOf([session("t", "turn-ended", at(DONE_MS - 1))], now)).toBe("done");
    expect(lookOf([session("d", "job-done", at(DONE_MS))], now)).toBe("idle");
  });

  it("counts the bug monitor and the dev agents for question only", () => {
    // Arrange
    const monitor = { isBugMonitor: true };
    const agent = { isDevAgent: true };

    // Act / Assert
    expect(lookOf([session("m", "working", { ...monitor, ...at(0) }), session("a", "starting", { ...agent, ...at(0) })], now)).toBe("idle");
    expect(lookOf([session("a", "job-done", { ...agent, ...at(0) })], now)).toBe("idle");
    expect(lookOf([session("m", "awaiting-answer", { ...monitor, ...at(0) })], now)).toBe("question");
    // `dev-agent` BR-09: an agent « En pause » is never « à traiter ».
    expect(lookOf([session("a", "stopped", { ...agent, isStopped: true, ...at(0) })], now)).toBe("idle");
  });

  it("ignores closed and archived sessions", () => {
    // Act / Assert
    expect(lookOf([session("q", "awaiting-answer", { isClosed: true, ...at(0) }), session("w", "working", { isArchived: true, ...at(0) })], now)).toBe("idle");
  });
});

describe("doneEndsAt", () => {
  const now = Date.parse("2026-11-20T12:00:00Z");
  const at = (msAgo: number) => ({ updatedAt: new Date(now - msAgo).toISOString() });

  it("gives the instant terminé ends, the latest of its sessions, when au repos follows with no new read", () => {
    // Arrange
    const sessions = [session("d", "job-done", at(60_000)), session("t", "turn-ended", at(0))];

    // Act
    const end = doneEndsAt(sessions, now);

    // Assert
    expect(end).toBe(now + DONE_MS);
    expect(lookOf(sessions, end! - 1)).toBe("done");
    expect(lookOf(sessions, end!)).toBe("idle");
    expect(doneEndsAt(sessions, end!)).toBeNull();
  });

  it("ignores what never shows terminé: closed, archived, the bug monitor and the dev agents (« En attente », « En pause »)", () => {
    // Act / Assert
    expect(
      doneEndsAt(
        [
          session("w", "working", at(0)),
          session("c", "job-done", { isClosed: true, ...at(0) }),
          session("r", "job-done", { isArchived: true, ...at(0) }),
          session("m", "turn-ended", { isBugMonitor: true, ...at(0) }),
          session("a", "turn-ended", { isDevAgent: true, ...at(0) }),
          session("p", "job-done", { isDevAgent: true, isStopped: true, ...at(0) }),
        ],
        now,
      ),
    ).toBeNull();
  });
});
