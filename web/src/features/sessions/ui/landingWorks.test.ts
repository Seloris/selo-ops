import { describe, expect, it } from "vitest";
import type { FullSession as Session } from "../data/sessionView.ts";
import { landingTimelineOf, mergeHintOf, workViewsOf, type LandingWork } from "./landingWorks.ts";

const T0 = "2026-11-27T19:51:00.000Z";
const at = (minutes: number) => new Date(Date.parse(T0) + minutes * 60_000).toISOString();

// Only the fields these helpers read.
const session = (overrides: Partial<Session>): Session =>
  ({
    id: "s", name: null, request: "Work", isRequestCut: false, isRequestImage: false, isLanding: false, isClosed: false, isArchived: false, state: "working",
    error: null, trail: [], landingWorks: [], landingRelease: null, landingVersion: null, createdAt: T0, updatedAt: at(1), ...overrides,
  }) as Session;
const work = (worktree: string, step: LandingWork["step"], over: Partial<LandingWork> = {}): LandingWork => ({ worktree, sessionId: `dev-${worktree}`, step, commit: null, reason: null, ...over });
const merged = (worktree: string, minutes: number) => work(worktree, "merged", { commit: { sha: `${worktree}1234`, subject: `feat(${worktree}): x`, at: at(minutes) } });

describe("workViewsOf", () => {
  it("titles each work by its ticket, else its session, else its worktree, and starts each one at the merge before it", () => {
    // Arrange
    const landing = session({ id: "train", isLanding: true, landingWorks: [merged("a", 2), work("b", "conflict"), work("c", "waiting", { sessionId: null })] });
    const devB = session({ id: "dev-b", request: "Launch the dev on the base checkout" });
    // Act
    const views = workViewsOf(landing, [landing, devB], (id) => (id === "dev-a" ? { id: 159, title: "Envoyer maintenant" } : null));
    // Assert
    expect(views.map((v) => [v.title, v.ticket, v.session?.id ?? null, v.startedAt])).toEqual([
      ["Envoyer maintenant", 159, null, T0],
      ["Launch the dev on the base checkout", null, "dev-b", at(2)],
      ["c", null, null, null],
    ]);
  });
});

describe("mergeHintOf", () => {
  it("points a work's row to its running landing until its work is merged", () => {
    // Arrange
    const landing = session({ id: "train", isLanding: true, landingWorks: [merged("a", 2), work("b", "merging")] });
    // Act
    const forB = mergeHintOf(session({ id: "dev-b" }), [landing]);
    const forA = mergeHintOf(session({ id: "dev-a" }), [landing]);
    const ended = mergeHintOf(session({ id: "dev-b" }), [{ ...landing, state: "job-done" }]);
    // Assert
    expect(forB).toMatchObject({ merged: 1, total: 2 });
    expect(forB?.landing.id).toBe("train");
    expect(forA).toBeNull();
    expect(ended).toBeNull();
  });
});

describe("landingTimelineOf", () => {
  it("reads a running train oldest first: start, merged, the current one's start and conflict from the trail, then what is to come", () => {
    // Arrange
    const landing = session({
      id: "train", isLanding: true, state: "awaiting-answer", landingVersion: { version: "0.113", isPlanned: true },
      trail: [{ at: T0, skill: null, step: null, substep: null, phase: "working" }, { at: at(3), skill: null, step: null, substep: null, phase: "awaiting-answer" }],
      landingWorks: [merged("a", 2), work("b", "conflict"), work("c", "waiting")],
    });
    // Act
    const events = landingTimelineOf(landing, workViewsOf(landing, [], () => null));
    // Assert
    expect(events.map((e) => [e.kind, "at" in e ? e.at : null])).toEqual([
      ["start", T0], ["begin", T0], ["merged", at(2)], ["begin", at(2)], ["conflict", at(3)], ["upcoming", null], ["upcomingRelease", null],
    ]);
    expect(events.at(-1)).toEqual({ kind: "upcomingRelease", version: "0.113" });
  });

  it("ends a stopped train with its release, its worktree left for later and how many it merged", () => {
    // Arrange
    const landing = session({
      id: "train", isLanding: true, state: "job-done", landingRelease: { sha: "ffe8eb3", version: "0.111", at: at(6) },
      trail: [{ at: at(7), skill: null, step: null, substep: null, phase: "job-done" }],
      landingWorks: [merged("a", 2), work("b", "later", { reason: "suite still red" })],
    });
    // Act
    const events = landingTimelineOf(landing, workViewsOf(landing, [], () => null));
    // Assert
    expect(events.map((e) => e.kind)).toEqual(["start", "begin", "merged", "begin", "later", "release", "end"]);
    expect(events.at(-1)).toMatchObject({ outcome: "stopped", merged: 1, later: 1, durationMs: 7 * 60_000 });
  });

  it("leaves a conflict out when the worktree's window is unknown, never shown under the next worktree", () => {
    // Arrange
    const noAt = work("a", "merged", { commit: { sha: "a1234", subject: "feat(a): x", at: null } });
    const landing = session({
      id: "train", isLanding: true, landingWorks: [noAt, work("b", "conflict")],
      trail: [{ at: T0, skill: null, step: null, substep: null, phase: "working" }, { at: at(3), skill: null, step: null, substep: null, phase: "awaiting-answer" }],
    });
    // Act
    const events = landingTimelineOf(landing, workViewsOf(landing, [landing], () => null));
    // Assert
    expect(events.filter((e) => e.kind === "conflict")).toEqual([]);
  });
});
