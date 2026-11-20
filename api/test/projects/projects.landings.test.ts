import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createLandingReader, developingSessionOf, landingVersionOf, parseIdeas } from "../../src/features/projects/projects.landings.js";
import { buildRun, buildSessionFile } from "../factories.js";

// `project` BR-08: the ideas of `.planning/ideas.md`, read in the file's order.

describe("parseIdeas", () => {
  it("reads one scope per section and one idea per dated line, its bold title apart", () => {
    // Arrange
    const text = ["# Ideas", "", "The person's ideas.", "", "## catalog", "", "- 2026-10-20 — **Wishlist:** keep products for later.", "", "## app", "", "- 2026-10-21 — **Dark theme**: a dark theme."].join("\n");

    // Act
    const ideas = parseIdeas(text);

    // Assert
    expect(ideas).toEqual([
      { scope: "catalog", date: "2026-10-20", title: "Wishlist", text: "keep products for later." },
      { scope: "app", date: "2026-10-21", title: "Dark theme", text: "a dark theme." },
    ]);
  });

  it("reads a line with - in place of — and no bold, its title the words before the first colon, else none", () => {
    // Arrange
    const text = ["## app", "- 2026-10-22 - Terminal mode: drive sessions from a terminal.", "- 2026-10-23 — just a thought with no title", "- not dated — ignored", "  - 2026-10-24 — nested, ignored"].join("\r\n");

    // Act
    const ideas = parseIdeas(text);

    // Assert
    expect(ideas).toEqual([
      { scope: "app", date: "2026-10-22", title: "Terminal mode", text: "drive sessions from a terminal." },
      { scope: "app", date: "2026-10-23", title: null, text: "just a thought with no title" },
    ]);
  });
});

// sessions-live FR-105: the version a landing gives.
describe("landingVersionOf", () => {
  const line = "Added — Tag filter.";
  const base = (lines: string[]) => ({ lines, version: "0.10" });
  const intro = ["# Changelog", `Example: - ${line}`, ""];

  it("reads the heading that holds the whole line, with or without its dash", () => {
    expect(landingVersionOf(base([...intro, "## 1.0 — 2026-11-18", "", `- ${line}`]), line, false)).toEqual({ version: "1.0", isPlanned: false });
    expect(landingVersionOf(base([...intro, "## 1.0 — 2026-11-18", "", line]), `- ${line}`, false)).toEqual({ version: "1.0", isPlanned: false });
  });

  it("gives the planned version while the line is under Unreleased or not on the base yet, for a live landing", () => {
    expect(landingVersionOf(base([...intro, "## Unreleased", "", `- ${line}`]), line, true)).toEqual({ version: "0.10", isPlanned: true });
    expect(landingVersionOf(base([...intro, "## 0.9 — 2026-11-01"]), line, true)).toEqual({ version: "0.10", isPlanned: true });
  });

  it("gives none for a failed or dropped landing whose line never reached the base", () => {
    expect(landingVersionOf(base([...intro, "## 0.9 — 2026-11-01"]), line, false)).toBeNull();
  });

  it("gives none without a changelog line, and ignores a line that only contains it or sits above the first heading", () => {
    expect(landingVersionOf(base(["## 1.0 — 2026-11-18", `- ${line}`]), null, true)).toBeNull();
    expect(landingVersionOf(base([...intro, "## 1.0 — 2026-11-18", `- ${line} More.`]), line, false)).toBeNull();
    expect(landingVersionOf(base([`- ${line}`, "## 1.0 — 2026-11-18"]), line, false)).toBeNull();
  });
});

// `session` BR-47: the session that developed a landing's work, found at its launch.
describe("developingSessionOf", () => {
  const worktree = "C:/code/ledger-api/.claude/worktrees/tag-filter";
  const committed = (sha: string) => buildRun({ commits: [{ sha, subject: "feat(home): tag filter" }] });

  it("takes the session whose folder is the entry's worktree or lies in it, however spelled, the most recently written of several", () => {
    // Arrange
    const older = buildSessionFile({ root: `${worktree}/api`, writtenAt: "2026-01-01T10:00:00.000Z" });
    const newer = buildSessionFile({ root: "C:\\code\\ledger-api\\.claude\\worktrees\\tag-filter\\", writtenAt: "2026-01-01T11:00:00.000Z" });
    const elsewhere = buildSessionFile({ root: "C:/code/ledger-api", current: committed("a1b2c3d"), writtenAt: "2026-01-01T12:00:00.000Z" });

    // Act
    const found = developingSessionOf([older, newer, elsewhere], worktree, "a1b2c3d");
    const inSubfolder = developingSessionOf([older, elsewhere], worktree, "a1b2c3d");

    // Assert
    expect(found).toBe(newer.sessionId);
    expect(inSubfolder).toBe(older.sessionId);
  });

  it("else takes the session whose commits, any run's, hold the entry's commit, a prefix either way, the most recently written", () => {
    // Arrange
    const longer = buildSessionFile({ root: "C:/code/ledger-api", current: null, runs: [committed("a1b2c3d4e5f6")], writtenAt: "2026-01-01T10:00:00.000Z" });
    const shorter = buildSessionFile({ root: "C:/code/other", current: committed("a1b2c3d"), writtenAt: "2026-01-01T11:00:00.000Z" });
    const unrelated = buildSessionFile({ root: "C:/code/ledger-api", current: committed("e5f6a7b"), writtenAt: "2026-01-01T12:00:00.000Z" });

    // Act
    const byShortSha = developingSessionOf([longer, unrelated], worktree, "a1b2c3d");
    const byLongSha = developingSessionOf([shorter, longer, unrelated], worktree, "a1b2c3d4e5f6a7b8");

    // Assert
    expect(byShortSha).toBe(longer.sessionId);
    expect(byLongSha).toBe(shorter.sessionId);
  });

  it("finds none when no session is in the worktree nor holds the commit", () => {
    // Arrange
    const other = buildSessionFile({ root: "C:/code/ledger-api/.claude/worktrees/tag-filter-2", current: committed("e5f6a7b") });

    // Act
    const found = developingSessionOf([other], worktree, "a1b2c3d");

    // Assert
    expect(found).toBeNull();
  });
});

// `project` BR-07: a landing entry with no changelog line reads its worktree's changelog fragment.
describe("createLandingReader", () => {
  const setUp = (entry: Record<string, unknown>, fragment?: string) => {
    const root = mkdtempSync(join(tmpdir(), "landings-"));
    const gitDir = join(root, "repo.git");
    const worktreeDir = join(root, "wt");
    mkdirSync(join(gitDir, "selo", "landings"), { recursive: true });
    mkdirSync(join(worktreeDir, ".planning", "changelog.d"), { recursive: true });
    const base = { worktree: "wt", path: worktreeDir, branch: "wt", baseBranch: "main", sha: "abc1234", subject: "feat: x", readyAt: "2026-11-20T10:00:00Z", status: "ready" };
    writeFileSync(join(gitDir, "selo", "landings", "wt.json"), JSON.stringify({ ...base, ...entry }));
    if (fragment !== undefined) writeFileSync(join(worktreeDir, ".planning", "changelog.d", "wt.md"), fragment);
    return gitDir;
  };
  const changelogOf = (gitDir: string) => createLandingReader().read(gitDir).entries[0]?.changelog;

  it("reads the first entry line of the fragment when the entry names no changelog", () => {
    // Arrange
    const gitDir = setUp({}, "\n- Added — Fragments.\r\n\n- Fixed — Second.\n");

    // Act
    const changelog = changelogOf(gitDir);

    // Assert
    expect(changelog).toBe("- Added — Fragments.");
  });

  // `project` BR-12: French kinds read like the English ones.
  it("reads a French entry line of the fragment, past a line of another kind", () => {
    // Arrange
    const gitDir = setUp({}, "- Updated — Not a kind.\n- Corrigé — Les fragments.\n");

    // Act
    const changelog = changelogOf(gitDir);

    // Assert
    expect(changelog).toBe("- Corrigé — Les fragments.");
  });

  it("reads a French kind written with a decomposed accent", () => {
    // Arrange
    const line = "- Modifié — Les fragments.".normalize("NFD");
    const gitDir = setUp({}, `${line}\n`);

    // Act
    const changelog = changelogOf(gitDir);

    // Assert
    expect(changelog).toBe(line);
  });

  it("keeps the entry's own changelog over the fragment", () => {
    // Arrange
    const gitDir = setUp({ changelog: "- Fixed — Own." }, "- Added — Fragments.\n");

    // Act
    const changelog = changelogOf(gitDir);

    // Assert
    expect(changelog).toBe("- Fixed — Own.");
  });

  it("gives no changelog without a fragment, or with one holding no entry line", () => {
    // Arrange
    const absent = setUp({});
    const empty = setUp({}, "# not an entry\n");

    // Act
    const found = [changelogOf(absent), changelogOf(empty)];

    // Assert
    expect(found).toEqual([null, null]);
  });
});
