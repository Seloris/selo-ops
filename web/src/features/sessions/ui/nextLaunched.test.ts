import { describe, expect, it } from "vitest";
import type { Session } from "../data/sessionView.ts";
import { launchedNextOf, launchedTitle, relaunchConfirmOf, withLocalNextLaunches, type LocalNextLaunch } from "./nextLaunched.ts";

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
