import { describe, expect, it } from "vitest";
import type { SoundSettings } from "../../../shared/lib/sounds.ts";
import type { Session, SessionState } from "../../sessions/data/sessionView.ts";
import { soundEventOf, soundsOf, soundToPlay } from "./sessionSounds.ts";

// Only what these rules read; the rest of a session does not matter here. What it asks follows its state, as the API's
// `session` BR-61 gives it, unless `extra` says otherwise.
const ASKS: Partial<Record<SessionState, NonNullable<Session["attention"]>["kind"]>> = { "awaiting-answer": "question", "awaiting-permission": "permission", "awaiting-commit": "commit" };
const session = (id: string, state: SessionState, extra: Partial<Session> = {}) => {
  const kind = ASKS[state];
  return { id, state, isClosed: false, isArchived: false, isStopped: false, isBugMonitor: false, isDevAgent: false, isResearch: false, pendingProposals: 0, waits: [], review: null, attention: kind ? { kind, isRead: false } : null, ...extra } as Session;
};
const REVIEW: NonNullable<Session["review"]> = { kind: "functional", reason: "2 choix", points: [], isValidated: false, pass: 1, reviewedSha: null };
const reviewing = (id: string, extra: Partial<Session> = {}) => session(id, "job-done", { review: REVIEW, ...extra });
const sounds: SoundSettings = {
  waiting: { on: true, sound: "alert" },
  review: { on: true, sound: "pop" },
  failed: { on: true, sound: "low" },
  volume: 60,
  quiet: false,
};

describe("soundEventOf", () => {
  it("maps whatever asks for the person to waiting, a review waiting to review, a stop or a blocked start to failed", () => {
    expect(soundEventOf(session("a", "awaiting-answer"))).toBe("waiting");
    expect(soundEventOf(session("a", "awaiting-permission"))).toBe("waiting");
    expect(soundEventOf(session("a", "awaiting-commit"))).toBe("waiting");
    expect(soundEventOf(session("a", "turn-ended", { isResearch: true, pendingProposals: 1, attention: { kind: "proposals", isRead: false } }))).toBe("waiting");
    expect(soundEventOf(reviewing("a"))).toBe("review");
    expect(soundEventOf(session("a", "job-done"))).toBeNull();
    expect(soundEventOf(reviewing("a", { review: { ...REVIEW, isValidated: true } }))).toBeNull();
    expect(soundEventOf(reviewing("a", { review: { ...REVIEW, kind: "none" } }))).toBeNull();
    expect(soundEventOf(session("a", "stopped"))).toBe("failed");
    expect(soundEventOf(session("a", "start-blocked"))).toBe("failed");
    expect(soundEventOf(session("a", "turn-ended"))).toBeNull();
    expect(soundEventOf(session("a", "working"))).toBeNull();
  });

  it("rings nothing for what the person marked read, a research's replaced « Arrêtée » included", () => {
    expect(soundEventOf(session("a", "awaiting-commit", { attention: { kind: "commit", isRead: true } }))).toBeNull();
    expect(soundEventOf(session("a", "stopped", { isResearch: true, pendingProposals: 1, attention: { kind: "proposals", isRead: true } }))).toBeNull();
  });

  it("never rings for a stop Selo Ops made, nor for an agent other than waiting on the person", () => {
    expect(soundEventOf(session("a", "stopped", { isStopped: true }))).toBeNull();
    expect(soundEventOf(session("a", "job-done", { isDevAgent: true }))).toBeNull();
    expect(soundEventOf(session("a", "stopped", { isBugMonitor: true }))).toBeNull();
    expect(soundEventOf(session("a", "awaiting-answer", { isDevAgent: true }))).toBe("waiting");
  });
});

describe("soundsOf", () => {
  it("rings nothing again for a session a reply was resuming, back in its state (`session` BR-70)", () => {
    // Arrange
    const first = soundsOf(null, [reviewing("a")]);

    // Act
    const resuming = soundsOf(first.seen, [session("a", "working", { replyBlock: "replied" })]);
    const back = soundsOf(resuming.seen, [reviewing("a")]);

    // Assert
    expect([...resuming.raised, ...back.raised]).toEqual([]);
  });

  it("rings nothing on the first read, then once per change into an event", () => {
    // Arrange
    const first = soundsOf(null, [session("a", "awaiting-answer"), session("b", "working")]);

    // Act
    const second = soundsOf(first.seen, [session("a", "awaiting-answer"), reviewing("b")]);
    const third = soundsOf(second.seen, [session("a", "awaiting-answer"), reviewing("b")]);

    // Assert
    expect(first.raised).toEqual([]);
    expect(second.raised.map(({ session: s, event }) => [s.id, event])).toEqual([["b", "review"]]);
    expect(third.raised).toEqual([]);
  });

  it("rings no more for a move between two states of the same event", () => {
    // Arrange
    const first = soundsOf(null, [session("a", "working")]);
    const asked = soundsOf(first.seen, [session("a", "awaiting-answer")]);

    // Act
    const permission = soundsOf(asked.seen, [session("a", "awaiting-permission")]);

    // Assert
    expect(asked.raised.map(({ event }) => event)).toEqual(["waiting"]);
    expect(permission.raised).toEqual([]);
  });

  it("rings no more once marked read, and again for a later ask", () => {
    // Arrange
    const first = soundsOf(null, [session("a", "awaiting-answer")]);
    const read = soundsOf(first.seen, [session("a", "awaiting-answer", { attention: { kind: "question", isRead: true } })]);

    // Act
    const later = soundsOf(read.seen, [session("a", "awaiting-answer")]);

    // Assert
    expect(read.raised).toEqual([]);
    expect(later.raised.map(({ event }) => event)).toEqual(["waiting"]);
  });

  it("keeps a session missing from one read, and skips archived ones", () => {
    // Arrange
    const first = soundsOf(null, [session("a", "awaiting-answer")]);

    // Act
    const gone = soundsOf(first.seen, []);
    const back = soundsOf(gone.seen, [session("a", "awaiting-answer"), session("c", "stopped", { isArchived: true })]);

    // Assert
    expect(back.raised).toEqual([]);
  });
});

describe("soundToPlay", () => {
  const raised = (id: string, event: "waiting" | "review" | "failed") => ({ session: session(id, "working"), event });

  it("plays the most important event's sound once", () => {
    expect(soundToPlay([raised("a", "review"), raised("b", "waiting"), raised("c", "failed")], sounds, null)).toBe("alert");
    expect(soundToPlay([raised("a", "review"), raised("c", "failed")], sounds, null)).toBe("pop");
  });

  it("plays nothing under « Ne pas déranger », at volume 0, for an event off, or for the session looked at", () => {
    expect(soundToPlay([raised("a", "waiting")], { ...sounds, quiet: true }, null)).toBeNull();
    expect(soundToPlay([raised("a", "waiting")], { ...sounds, volume: 0 }, null)).toBeNull();
    expect(soundToPlay([raised("a", "waiting")], { ...sounds, waiting: { on: false, sound: "alert" } }, null)).toBeNull();
    expect(soundToPlay([raised("a", "waiting"), raised("b", "review")], sounds, "a")).toBe("pop");
  });
});
