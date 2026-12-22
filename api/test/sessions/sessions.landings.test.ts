import { describe, expect, it } from "vitest";
import type { LandingEntryFile } from "../../src/features/projects/projects.landings.js";
import { landingWorksOf } from "../../src/features/sessions/sessions.landings.js";
import type { SessionLanding } from "../../src/features/sessions/sessions.table.js";

const row = (worktree: string, over: Partial<SessionLanding> = {}): SessionLanding => ({
  sessionId: "train", worktree, worktreePath: `C:/code/app/.claude/worktrees/${worktree}`, sha: `${worktree.length}aaaaaa`, landedSessionId: `dev-${worktree}`,
  developingSessionId: null, changelog: null, subject: `feat(${worktree}): work`, linkedAt: new Date(0), ...over,
});
const entry = (r: SessionLanding, over: Partial<LandingEntryFile> = {}): LandingEntryFile => ({
  worktree: r.worktree, path: r.worktreePath, branch: r.worktree, baseBranch: "main", sha: r.sha, subject: r.subject ?? "", body: "", files: [], changelog: null,
  blueprint: null, readyAt: "2026-11-27T10:00:00Z", status: "ready", reason: null, review: null, isReviewUnreadable: false, freedAt: null, workSha: null, ...over,
});
const running = { isRunning: true, isAwaitingAnswer: false };
const noSubject = () => null;

// sessions-live FR-156, FR-158: a landing session's worktrees and their steps.
describe("landingWorksOf", () => {
  it("reads a running train as merged, merging and waiting, the merged one with its landing commit", () => {
    // Arrange
    const [a, b, c] = [row("a"), row("b"), row("c")];
    const commits = [{ sha: "1111111", subject: "feat(a): work", at: "2026-11-27T20:52:02+01:00" }];
    // Act
    const { works, release } = landingWorksOf([a, b, c], [entry(b, { status: "landing" }), entry(c)], commits, running, noSubject);
    // Assert
    expect(works.map((w) => w.step)).toEqual(["merged", "merging", "waiting"]);
    expect(works[0]).toEqual({ worktree: "a", sessionId: "dev-a", step: "merged", commit: { sha: "1111111", subject: "feat(a): work", at: "2026-11-27T19:52:02.000Z" }, reason: null });
    expect(release).toBeNull();
  });

  it("reads the current worktree as a conflict once re-squashed, or while the landing waits on the person", () => {
    // Arrange
    const [a, b] = [row("a"), row("b")];
    // Act
    const resquashed = landingWorksOf([a, b], [entry(a, { sha: "9999999", status: "landing" }), entry(b)], [], running, noSubject);
    const asking = landingWorksOf([a, b], [entry(a, { status: "landing" }), entry(b)], [], { isRunning: true, isAwaitingAnswer: true }, noSubject);
    // Assert
    expect(resquashed.works.map((w) => w.step)).toEqual(["conflict", "waiting"]);
    expect(asking.works.map((w) => w.step)).toEqual(["conflict", "waiting"]);
  });

  it("leaves for later what an ended train did not merge, with the entry's reason, and gives its release commit", () => {
    // Arrange
    const [a, b] = [row("a"), row("b")];
    const commits = [
      { sha: "1111111", subject: "feat(a): work", at: null },
      { sha: "2222222", subject: "chore(release): 0.111", at: "2026-11-27T20:00:00Z" },
    ];
    // Act
    const { works, release } = landingWorksOf([a, b], [entry(b, { status: "failed", reason: "suite still red" })], commits, { isRunning: false, isAwaitingAnswer: false }, noSubject);
    // Assert
    expect(works.map((w) => [w.step, w.reason])).toEqual([["merged", null], ["later", "suite still red"]]);
    expect(release).toEqual({ sha: "2222222", version: "0.111", at: "2026-11-27T20:00:00.000Z" });
  });

  it("reads an ended landing's worktree as merged when its commits hold the subject, an entry of the same name being a later work", () => {
    // Arrange
    const a = row("a");
    // Act
    const { works } = landingWorksOf([a], [entry(a, { sha: "5555555", subject: "feat(a): work" })], [{ sha: "1111111", subject: "feat(a): work" }], { isRunning: false, isAwaitingAnswer: false }, noSubject);
    // Assert
    expect(works[0]?.step).toBe("merged");
  });

  it("takes the subject of a row recorded before it kept one from the session landed, and no commit without it", () => {
    // Arrange
    const a = row("a", { subject: null });
    // Act
    const found = landingWorksOf([a], [], [{ sha: "1111111", subject: "feat(a): old" }], running, () => "feat(a): old");
    const none = landingWorksOf([a], [], [{ sha: "1111111", subject: "feat(a): old" }], running, noSubject);
    // Assert
    expect(found.works[0]?.commit?.sha).toBe("1111111");
    expect(none.works[0]).toMatchObject({ step: "merging", commit: null });
  });

  // `session` BR-63: merged only once its landing commit is on the base branch.
  it("reads an entry gone with no landing commit as merging while the landing runs, then « Retiré de la file », never merged", () => {
    // Arrange
    const a = row("a");
    const ended = { isRunning: false, isAwaitingAnswer: false };
    // Act
    const runningRead = landingWorksOf([a], [], [], running, noSubject);
    const endedRead = landingWorksOf([a], [], [], ended, noSubject);
    // Assert
    expect(runningRead.works[0]?.step).toBe("merging");
    expect(endedRead.works[0]).toMatchObject({ step: "later", reason: "Retiré de la file", commit: null });
  });

  it("reads an entry gone whose own commit is on the base branch as merged, and an entry still there as left for later", () => {
    // Arrange
    const a = row("a");
    const ended = { isRunning: false, isAwaitingAnswer: false, isOnBase: (sha: string) => sha === a.sha };
    // Act
    const gone = landingWorksOf([a], [], [], ended, noSubject);
    const kept = landingWorksOf([a], [entry(a)], [], ended, noSubject);
    // Assert
    expect(gone.works[0]).toMatchObject({ step: "merged", commit: null });
    expect(kept.works[0]).toMatchObject({ step: "later" });
  });

  it("keeps a worktree whose entry file is unreadable this poll in the landing, and names the developing session first", () => {
    // Arrange
    const [a, b] = [row("a", { developingSessionId: "devel-a" }), row("b")];
    // Act
    const { works } = landingWorksOf([a, b], [entry(b)], [], running, noSubject, ["a.json"]);
    // Assert
    expect(works.map((w) => [w.step, w.sessionId])).toEqual([["merging", "devel-a"], ["waiting", "dev-b"]]);
  });
});
