import { describe, expect, it } from "vitest";
import { EMPTY_CHOICE, type NotifyChoice } from "../../../shared/lib/flags.ts";
import type { Session, SessionState } from "../../sessions/data/sessionView.ts";
import { desktopInvoke, noticesOf, todoCount } from "./desktop.ts";

// Only what these rules read; the rest of a session does not matter here.
const session = (id: string, state: SessionState, extra: Partial<Session> = {}) => ({ id, state, isClosed: false, isArchived: false, ...extra }) as Session;
const choice = (over: Partial<NotifyChoice>): NotifyChoice => ({ ...EMPTY_CHOICE, ...over });

describe("desktopInvoke", () => {
  it("is null outside the desktop app, so that nothing is sent", () => {
    expect(desktopInvoke()).toBeNull();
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

describe("noticesOf", () => {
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
