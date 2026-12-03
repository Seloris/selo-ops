import { describe, expect, it } from "vitest";
import type { Session } from "../data/sessionView.ts";
import { isDevCommand, isGrillable, launchedNextOf, launchedTitle, nextWithOptions, relaunchConfirmOf, withLocalNextLaunches, type LocalNextLaunch } from "./nextLaunched.ts";

const NOW = Date.parse("2026-11-17T10:00:00Z");
const twoMinAgo = new Date(NOW - 120_000).toISOString();

const session = (overrides: Partial<Session> = {}) => ({ id: "s1", runId: "run-1", canReply: true, replyBlock: null, nextLaunches: [], ...overrides }) as unknown as Session;
// The one session given back.
const merged = (s: Session, launches: LocalNextLaunch[]): Session => {
  const [only] = withLocalNextLaunches([s], launches);
  if (only === undefined) throw new Error("no session");
  return only;
};
const local = (overrides: Partial<LocalNextLaunch> = {}): LocalNextLaunch => ({
  sessionId: "s1",
  runId: "run-1",
  command: "/selo-flow:review",
  place: "new",
  launchedAt: twoMinAgo,
  ...overrides,
});

describe("launchedNextOf", () => {
  it("finds an already launched command, so its launch asks first", () => {
    const s = session({ nextLaunches: [{ command: "/selo-flow:review", place: "new", launchedAt: twoMinAgo }] });
    expect(launchedNextOf(s, "/selo-flow:review")).toEqual({ command: "/selo-flow:review", place: "new", launchedAt: twoMinAgo });
  });

  it("finds none for a command not launched yet, so it launches at once", () => {
    expect(launchedNextOf(session(), "/selo-flow:review")).toBeNull();
  });

  it("marks each command on its own when several are listed", () => {
    const s = session({ nextLaunches: [{ command: "/selo-flow:review", place: "here", launchedAt: twoMinAgo }] });
    expect(launchedNextOf(s, "/selo-flow:review")).not.toBeNull();
    expect(launchedNextOf(s, "/selo-flow:pilot .planning/blueprints/x.md")).toBeNull();
  });
});

describe("launchedNextOf with launch options (sessions-live FR-149)", () => {
  it("keys on the command as listed, the options it was launched with aside", () => {
    const launched = { command: "/selo-flow:pilot x --single-commit --no-browser --worktree", place: "here" as const, launchedAt: twoMinAgo };
    expect(launchedNextOf(session({ nextLaunches: [launched] }), "/selo-flow:pilot x --worktree")).toEqual(launched);
    expect(launchedNextOf(session({ nextLaunches: [launched] }), "/selo-flow:pilot y --worktree")).toBeNull();
  });

  it("stays the same command once its `--questions` was replaced", () => {
    const launched = { command: "/selo-flow:pilot x --worktree --questions business", place: "new" as const, launchedAt: twoMinAgo };
    expect(launchedNextOf(session({ nextLaunches: [launched] }), "/selo-flow:pilot x --worktree --questions none")).toEqual(launched);
    expect(launchedNextOf(session({ nextLaunches: [launched] }), "/selo-flow:pilot x --worktree")).toEqual(launched);
  });
});

describe("withLocalNextLaunches with launch options (sessions-live FR-149)", () => {
  it("merges a local launch with the listed one of the same command, options aside", () => {
    const listed = { command: "/selo-flow:build b.md --no-browser", place: "new" as const, launchedAt: new Date(NOW - 600_000).toISOString() };
    const s = merged(session({ nextLaunches: [listed] }), [local({ command: "/selo-flow:build b.md", place: "new" })]);
    expect(s.nextLaunches).toEqual([{ command: "/selo-flow:build b.md", place: "new", launchedAt: twoMinAgo }]);
  });
});

describe("isDevCommand (sessions-live FR-149)", () => {
  it("is a pilot, fastlane or build command, not a review nor a try", () => {
    expect(isDevCommand("/selo-flow:pilot do it --worktree")).toBe(true);
    expect(isDevCommand(" /selo-flow:fastlane fix")).toBe(true);
    expect(isDevCommand("/selo-flow:build .planning/blueprints/x.md")).toBe(true);
    expect(isDevCommand("/selo-flow:review x")).toBe(false);
    expect(isDevCommand("/selo-flow:try")).toBe(false);
    expect(isDevCommand("/selo-flow:pilotage")).toBe(false);
  });
});

describe("nextWithOptions (sessions-live FR-149)", () => {
  it("adds the options in pilot's order before --worktree", () => {
    expect(nextWithOptions("/selo-flow:pilot x --worktree --questions none", { noBrowser: true, singleCommit: true })).toBe("/selo-flow:pilot x --single-commit --no-browser --worktree --questions none");
  });

  it("appends them when the command has no --worktree, and never repeats one it holds", () => {
    expect(nextWithOptions("/selo-flow:build b.md --single-commit", { singleCommit: true, noBrowser: true })).toBe("/selo-flow:build b.md --single-commit --no-browser");
  });

  it("puts `--questions business` last, in place of the value the command holds", () => {
    const grilled = (command: string) => nextWithOptions(command, { grill: true });
    expect(grilled("/selo-flow:pilot x --worktree")).toBe("/selo-flow:pilot x --worktree --questions business");
    expect(grilled("/selo-flow:pilot x --worktree due --questions none")).toBe("/selo-flow:pilot x --worktree due --questions business");
    expect(grilled("/selo-flow:pilot x --questions none --worktree due")).toBe("/selo-flow:pilot x --worktree due --questions business");
    expect(grilled("/selo-flow:pilot x --questions business")).toBe("/selo-flow:pilot x --questions business");
    expect(grilled("/selo-flow:pilot x — worktree — autonomous")).toBe("/selo-flow:pilot x — worktree --questions business");
    expect(nextWithOptions("/selo-flow:pilot x --questions unforeseen", { grill: true, noBrowser: true })).toBe("/selo-flow:pilot x --no-browser --questions business");
  });

  it("keeps a `--questions` the request itself names", () => {
    expect(nextWithOptions("/selo-flow:pilot Explain --questions none in the help page --questions none", { grill: true })).toBe("/selo-flow:pilot Explain --questions none in the help page --questions business");
  });

  it("adds no grill to a command that runs none", () => {
    for (const command of ["/selo-flow:fastlane fix", "/selo-flow:build b.md --worktree", "/selo-flow:pilot .planning/blueprints/b.md --questions none"]) {
      expect(isGrillable(command)).toBe(false);
      expect(nextWithOptions(command, { grill: true })).toBe(command);
    }
    expect(isGrillable("/selo-flow:pilot x")).toBe(true);
  });

  it("leaves the command as it is without options", () => {
    expect(nextWithOptions("/selo-flow:build b.md", undefined)).toBe("/selo-flow:build b.md");
    expect(nextWithOptions("/selo-flow:build b.md", { model: "opus" })).toBe("/selo-flow:build b.md");
  });
});

describe("withLocalNextLaunches", () => {
  it("marks a command launched on this page before the list carries it", () => {
    const s = merged(session(), [local()]);
    expect(launchedNextOf(s, "/selo-flow:review")).toEqual({ command: "/selo-flow:review", place: "new", launchedAt: twoMinAgo });
  });

  it("ignores a local launch of another run or another session", () => {
    const s = merged(session(), [local({ runId: "run-0" }), local({ sessionId: "s2" })]);
    expect(s.nextLaunches).toEqual([]);
  });

  it("keeps the latest launch of a command, the list's or the page's", () => {
    const listed = { command: "/selo-flow:review", place: "new", launchedAt: new Date(NOW - 60_000).toISOString() } as const;
    const older = merged(session({ nextLaunches: [listed] }), [local({ place: "here" })]);
    expect(older.nextLaunches).toEqual([listed]);
    const newer = merged(session({ nextLaunches: [listed] }), [local({ place: "here", launchedAt: new Date(NOW).toISOString() })]);
    expect(newer.nextLaunches).toEqual([{ command: "/selo-flow:review", place: "here", launchedAt: new Date(NOW).toISOString() }]);
  });

  it("turns the default to a new session once a reply went to the run", () => {
    expect(merged(session(), [local({ place: "here" })])).toMatchObject({ canReply: false, replyBlock: "replied" });
    expect(merged(session(), [local({ place: "new" })])).toMatchObject({ canReply: true, replyBlock: null });
  });

  it("keeps an earlier reason a session takes no reply (session BR-54)", () => {
    expect(merged(session({ canReply: false, replyBlock: "working" }), [local({ place: "here" })]).replyBlock).toBe("working");
  });
});

describe("the words", () => {
  it("says where and how long ago in the mark's title", () => {
    expect(launchedTitle({ command: "c", place: "here", launchedAt: twoMinAgo }, NOW)).toBe("Lancée dans cette session il y a 2 min");
    expect(launchedTitle({ command: "c", place: "new", launchedAt: twoMinAgo }, NOW)).toBe("Lancée dans une nouvelle session il y a 2 min");
  });

  it("asks « Êtes-vous sûr ? » before launching it again", () => {
    expect(relaunchConfirmOf({ command: "c", place: "new", launchedAt: twoMinAgo }, NOW)).toEqual({
      title: "Êtes-vous sûr ?",
      message: "Cette action suivante a déjà été lancée dans une nouvelle session il y a 2 min.",
      confirmLabel: "Lancer quand même",
    });
  });
});
