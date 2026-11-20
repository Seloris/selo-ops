import { describe, expect, it } from "vitest";
import { explorerDiff, explorerSummary, startsFolded } from "./prFiles.ts";

const file = (name: string, added: number | null, removed: number | null) => ({ file: name, added, removed });

describe("startsFolded (workbench FR-28)", () => {
  it("unfolds a small text file", () => {
    expect(startsFolded(file("web/src/App.tsx", 300, 200))).toBe(false);
  });
  it("folds a file beyond 500 lines changed, added plus removed", () => {
    expect(startsFolded(file("api/src/big.ts", 400, 101))).toBe(true);
  });
  it("folds a binary file", () => {
    expect(startsFolded(file("web/public/logo.png", null, null))).toBe(true);
  });
  it("folds a lockfile, wherever it sits", () => {
    for (const name of ["package-lock.json", "web/package-lock.json", "pnpm-lock.yaml", "yarn.lock", "desktop/Cargo.lock", "Gemfile.lock"]) expect(startsFolded(file(name, 1, 0))).toBe(true);
  });
  it("does not take a name merely holding « lock » for a lockfile", () => {
    expect(startsFolded(file("src/lockScreen.ts", 1, 0))).toBe(false);
  });
});

describe("explorerSummary and explorerDiff (workbench FR-33)", () => {
  const files = [
    { file: "web/a.ts", status: "M" as const, added: 3, removed: 1, diff: "@@ -1 +1 @@\n-a\n+b", isCut: false },
    { file: "web/logo.png", status: "A" as const, added: null, removed: null, diff: "", isCut: false },
    { file: "api/old.ts", status: "D" as const, added: 0, removed: 9, diff: "@@ -1,9 +0,0 @@", isCut: true },
  ];
  it("gives the explorer every file with its counts and status, nothing uncommitted", () => {
    expect(explorerSummary(files)).toEqual({
      isAvailable: true,
      files: [
        { file: "web/a.ts", status: "modified", added: 3, removed: 1, isUncommitted: false },
        { file: "web/logo.png", status: "added", added: null, removed: null, isUncommitted: false },
        { file: "api/old.ts", status: "deleted", added: 0, removed: 9, isUncommitted: false },
      ],
    });
  });
  it("gives a file's diff as one part, the PR's commit", () => {
    expect(explorerDiff(files, "api/old.ts", { sha: "abc1234", subject: "feat(x): y" })).toEqual({
      file: "api/old.ts",
      isAvailable: true,
      commits: [{ sha: "abc1234", subject: "feat(x): y", diff: "@@ -1,9 +0,0 @@", isCut: true }],
      uncommitted: null,
    });
  });
  it("gives no part for a file the PR does not change", () => {
    expect(explorerDiff(files, "nope.ts", { sha: "abc1234", subject: "s" }).commits).toEqual([]);
  });
});
