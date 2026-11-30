import { describe, expect, it } from "vitest";
import type { SoundSettings } from "../../../shared/lib/sounds.ts";
import type { Session, SessionState } from "../../sessions/data/sessionView.ts";
import { soundEventOf, soundsOf, soundToPlay } from "./sessionSounds.ts";

// Only what these rules read; the rest of a session does not matter here.
const session = (id: string, state: SessionState, extra: Partial<Session> = {}) =>
  ({ id, state, isClosed: false, isArchived: false, isStopped: false, isBugMonitor: false, isDevAgent: false, isResearch: false, pendingProposals: 0, waits: [], ...extra }) as Session;
const sounds: SoundSettings = {
  waiting: { on: true, sound: "alert" },
  done: { on: true, sound: "pop" },
  failed: { on: true, sound: "low" },
  volume: 60,
  quiet: false,
};

describe("soundEventOf", () => {
  it("maps a question or a permission to waiting, a job done to done, a stop or a blocked start to failed", () => {
    expect(soundEventOf(session("a", "awaiting-answer"))).toBe("waiting");
    expect(soundEventOf(session("a", "awaiting-permission"))).toBe("waiting");
    expect(soundEventOf(session("a", "job-done"))).toBe("done");
    expect(soundEventOf(session("a", "stopped"))).toBe("failed");
    expect(soundEventOf(session("a", "start-blocked"))).toBe("failed");
    expect(soundEventOf(session("a", "turn-ended"))).toBeNull();
    expect(soundEventOf(session("a", "awaiting-commit"))).toBeNull();
    expect(soundEventOf(session("a", "working"))).toBeNull();
  });

  it("never rings for a stop Selo Ops made, nor for an agent other than waiting on the person", () => {
    expect(soundEventOf(session("a", "stopped", { isStopped: true }))).toBeNull();
    expect(soundEventOf(session("a", "job-done", { isDevAgent: true }))).toBeNull();
    expect(soundEventOf(session("a", "stopped", { isBugMonitor: true }))).toBeNull();
    expect(soundEventOf(session("a", "awaiting-answer", { isDevAgent: true }))).toBe("waiting");
  });
});

describe("soundsOf", () => {
  it("rings nothing on the first read, then once per change into an event", () => {
    // Arrange
    const first = soundsOf(null, [session("a", "awaiting-answer"), session("b", "working")]);

    // Act
    const second = soundsOf(first.seen, [session("a", "awaiting-answer"), session("b", "job-done")]);
    const third = soundsOf(second.seen, [session("a", "awaiting-answer"), session("b", "job-done")]);

    // Assert
    expect(first.raised).toEqual([]);
    expect(second.raised.map(({ session: s, event }) => [s.id, event])).toEqual([["b", "done"]]);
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
  const raised = (id: string, event: "waiting" | "done" | "failed") => ({ session: session(id, "working"), event });

  it("plays the most important event's sound once", () => {
    expect(soundToPlay([raised("a", "done"), raised("b", "waiting"), raised("c", "failed")], sounds, null)).toBe("alert");
    expect(soundToPlay([raised("a", "done"), raised("c", "failed")], sounds, null)).toBe("low");
  });

  it("plays nothing under « Ne pas déranger », at volume 0, for an event off, or for the session looked at", () => {
    expect(soundToPlay([raised("a", "waiting")], { ...sounds, quiet: true }, null)).toBeNull();
    expect(soundToPlay([raised("a", "waiting")], { ...sounds, volume: 0 }, null)).toBeNull();
    expect(soundToPlay([raised("a", "waiting")], { ...sounds, waiting: { on: false, sound: "alert" } }, null)).toBeNull();
    expect(soundToPlay([raised("a", "waiting"), raised("b", "done")], sounds, "a")).toBe("pop");
  });
});
