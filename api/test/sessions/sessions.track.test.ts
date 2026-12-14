import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Session } from "../../src/features/sessions/sessions.schema.js";
import { readBranchTargets, trackOf } from "../../src/features/sessions/sessions.track.js";

// `session` BR-89: a work's track from its run's steps and marks, its review and its landing; BR-90: the targets selo
// records on the worktrees' branches.

type Facts = Parameters<typeof trackOf>[0];
const work = (over: Partial<Facts> = {}): Facts => ({
  isOutsideSelo: false, isLanding: false, isOrchestrator: false, isDevAgent: false, isBugMonitor: false, isResearch: false, isRecette: false,
  flow: "pilot", skill: null, blueprint: null, trail: [], step: null, substep: null, commits: [], review: null, landingEntry: null, ...over,
});
const mark = (skill: string | null, substep: string | null): Session["trail"][number] => ({ at: "2026-12-14T10:00:00.000Z", skill, step: null, substep, phase: "working" });
const review = (kind: NonNullable<Session["review"]>["kind"], isValidated = false): Session["review"] => ({ kind, reason: "2 choix pris sans toi", points: [], isValidated, pass: 1, reviewedSha: null });
const MERGED = { branch: "feat/user/daniel", sha: "a1b2c3d", at: "2026-12-14T11:00:00.000Z" };

describe("trackOf", () => {
  it.each<[string, Partial<Facts>, string]>([
    ["a work just launched", { skill: "pilot" }, "asked"],
    ["a blueprint committed, its build started", { trail: [mark("blueprint", "commit"), mark("build", null)], blueprint: "2026-12-14-x" }, "framed"],
    ["a blueprint alone, its own commit made", { flow: "blueprint", skill: "blueprint", substep: "commit", commits: [{ sha: "a1b2c3d", subject: "docs(x): blueprint" }] }, "framed"],
    ["a blueprint committed, its build started, its only commit the blueprint's", { trail: [mark("blueprint", "commit")], skill: "build", blueprint: "2026-12-14-x", commits: [{ sha: "a1b2c3d", subject: "docs(x): blueprint — y" }] }, "framed"],
    ["a mockup committed, its fastlane started, its only commit the mockup's", { trail: [mark("mockup", "commit")], flow: "fastlane", skill: "fastlane", commits: [{ sha: "a1b2c3d", subject: "docs(home): mockup — x" }] }, "asked"],
    ["its code marked",{ trail: [mark("build", "tests"), mark("build", "code")] }, "built"],
    ["a fastlane with no blueprint, its first commit made", { flow: "fastlane", skill: "fastlane", commits: [{ sha: "a1b2c3d", subject: "fix(home): x" }] }, "built"],
    ["its suites run", { trail: [mark("build", "code"), mark("build", "suites")] }, "verified"],
    ["its browser test run", { skill: "build", substep: "try" }, "verified"],
    ["a review waiting", { review: review("code") }, "verified"],
    ["a review validated", { review: review("functional", true) }, "review"],
    ["no review asked, « Sans review »", { review: review("none") }, "review"],
  ])("reads %s", (_, over, reached) => {
    expect(trackOf(work(over), null)).toEqual({ reached, merged: null });
  });

  it("reads a held entry as the review waiting, and its validation as done, whatever the run says", () => {
    const entry = (isHeld: boolean): Session["landingEntry"] => ({ worktree: "menu", status: "ready", isHeld, sha: "a1b2c3d", review: { kind: "code", reason: "migration", points: [] } });
    expect(trackOf(work({ landingEntry: entry(true) }), null)?.reached).toBe("verified");
    expect(trackOf(work({ landingEntry: entry(false) }), null)?.reached).toBe("review");
  });

  it("reads an entry with no review, written before reviews, as verified", () => {
    const entry: Session["landingEntry"] = { worktree: "menu", status: "ready", isHeld: false, sha: "a1b2c3d", review: null };
    expect(trackOf(work({ landingEntry: entry }), null)?.reached).toBe("verified");
  });

  it("gives a track to a free session once it has a blueprint", () => {
    expect(trackOf(work({ flow: "free", blueprint: "2026-12-14-x" }), null)?.reached).toBe("asked");
  });

  it("reads a work merged into its branch as merged, with that branch", () => {
    expect(trackOf(work({ review: review("none") }), MERGED)).toEqual({ reached: "merged", merged: MERGED });
  });

  it.each<[string, Partial<Facts>]>([
    ["outside selo", { isOutsideSelo: true }],
    ["a landing", { isLanding: true }],
    ["an orchestrator", { isOrchestrator: true }],
    ["a dev agent", { isDevAgent: true }],
    ["a research", { isResearch: true }],
    ["a free session with nothing of a work", { flow: "free" }],
  ])("gives no track to %s", (_, over) => {
    expect(trackOf(work(over), null)).toBeNull();
  });
});

describe("readBranchTargets", () => {
  const config = (text: string) => {
    const dir = mkdtempSync(join(tmpdir(), "selo-ops-config-"));
    writeFileSync(join(dir, "config"), text);
    return dir;
  };

  it("reads each branch's seloTarget, its key in any case, a quoted value, and no other section's", () => {
    const dir = config(['[core]', '\tseloTarget = nope', '[branch "fix/menu"]', '\tremote = origin', '\tseloTarget = feat/user/daniel', '[branch "tab-color"]', '\tselotarget = "develop"', '[remote "origin"]', '\tseloTarget = other'].join("\n"));
    expect([...readBranchTargets(dir)]).toEqual([["fix/menu", "feat/user/daniel"], ["tab-color", "develop"]]);
  });

  it("drops a target git would not take as a branch, and reads no file as none", () => {
    const dir = config('[branch "x"]\n\tseloTarget = --upload-pack=evil\n[branch "y"]\n\tseloTarget = a..b\n');
    expect(readBranchTargets(dir).size).toBe(0);
    expect(readBranchTargets(join(dir, "missing")).size).toBe(0);
  });
});
