import { describe, expect, it } from "vitest";
import { type SetupFacts, setupSessionOf, setupStepsOf } from "../../src/features/projects/projects.setups.js";
import type { Session } from "../../src/features/sessions/sessions.schema.js";

// `project` BR-76: the guide's steps from the facts of the moment.

const session = (state: Session["state"], more: Partial<NonNullable<SetupFacts["session"]>> = {}): SetupFacts["session"] => ({ state, isClosed: false, isArchived: false, hasProcess: true, ...more });
const facts = (more: Partial<SetupFacts> = {}): SetupFacts => ({
  kind: "setup", isFolder: true, isManifest: false, isCommitted: false, isLaunching: false, isStarted: true, isJustStarted: false, session: session("working"), isListed: false, hasDevAgent: false, ...more,
});
// folder, trust, setup, commit, listed, devAgent.
const statesOf = (more: Partial<SetupFacts>) => setupStepsOf(facts(more)).map((s) => s.state);

describe("the steps of an add followed", () => {
  it("gives the six steps in the guide's order", () => {
    expect(setupStepsOf(facts()).map((s) => s.step)).toEqual(["folder", "trust", "setup", "commit", "listed", "devAgent"]);
  });

  const works: [string, Partial<SetupFacts>, string][] = [
    ["at work", { session: session("working") }, "working"],
    ["starting", { session: session("starting") }, "working"],
    ["stuck at its start", { session: session("start-blocked") }, "waiting"],
    ["on a question", { session: session("awaiting-answer") }, "waiting"],
    ["on a permission", { session: session("awaiting-permission") }, "waiting"],
    ["on a commit to validate", { session: session("awaiting-commit") }, "waiting"],
    ["at the end of a turn, its process alive", { session: session("turn-ended") }, "waiting"],
    ["at the end of a turn, its process gone", { session: session("turn-ended", { hasProcess: false }) }, "stopped"],
    ["job done", { session: session("job-done") }, "stopped"],
    ["stopped", { session: session("stopped") }, "stopped"],
    ["closed on a question", { session: session("awaiting-answer", { isClosed: true }) }, "stopped"],
    ["archived", { session: session("working", { isArchived: true }) }, "stopped"],
    ["gone", { session: null }, "stopped"],
    ["just started, not listed yet", { session: null, isJustStarted: true }, "working"],
    ["being resumed", { session: session("stopped"), isLaunching: true }, "working"],
  ];
  it.each(works)("reads « Setup » from its session %s", (_, more, state) => {
    expect(statesOf(more)).toEqual(["done", "done", state, "todo", "todo", "todo"]);
  });
  it.each(works)("reads « Commit » from its session %s, the manifest written", (_, more, state) => {
    expect(statesOf({ ...more, isManifest: true })).toEqual(["done", "done", "done", state, "todo", "todo"]);
  });

  it.each<[string, Partial<SetupFacts>, string[]]>([
    ["an add launching", { isStarted: false, session: null, isLaunching: true }, ["done", "working", "todo", "todo", "todo", "todo"]],
    ["an add its launch left untrusted", { isStarted: false, session: null }, ["done", "waiting", "todo", "todo", "todo", "todo"]],
    ["a session found though its start was not recorded", { isStarted: false }, ["done", "done", "working", "todo", "todo", "todo"]],
    ["a manifest written with no session known", { isStarted: false, session: null, isManifest: true }, ["done", "done", "done", "stopped", "todo", "todo"]],
    ["a setup committed", { isManifest: true, isCommitted: true, session: session("job-done") }, ["done", "done", "done", "done", "todo", "todo"]],
    ["a project listed before its commit", { isManifest: true, isListed: true, session: session("awaiting-commit") }, ["done", "done", "done", "waiting", "done", "todo"]],
    ["a project with its dev agent", { isManifest: true, isCommitted: true, isListed: true, hasDevAgent: true, session: null }, ["done", "done", "done", "done", "done", "done"]],
    ["a project rescanned", { kind: "rescanned", isStarted: false, session: null, isManifest: true, isCommitted: true, isListed: true }, ["done", "deferred", "done", "done", "done", "todo"]],
    ["a project rescanned, then its dev agent started", { kind: "rescanned", isStarted: false, session: null, isManifest: true, isCommitted: true, isListed: true, hasDevAgent: true }, ["done", "done", "done", "done", "done", "done"]],
    ["a folder gone", { isFolder: false, isListed: true, hasDevAgent: true }, ["stopped", "todo", "todo", "todo", "todo", "todo"]],
  ])("reads %s", (_, more, states) => {
    expect(statesOf(more)).toEqual(states);
  });
});

describe("the session of an add followed", () => {
  const follow = { folder: "C:\\code\\app", sessionId: "own", startedAt: "2026-01-01T10:00:00.000Z" };
  const listed = (id: string, createdAt: string, more: Partial<Session> = {}) =>
    ({ id, folder: "C:/code/app", createdAt: `2026-01-01T${createdAt}:00.000Z`, isClosed: false, isArchived: false, isInBackground: true, isBugMonitor: false, isDevAgent: false, isOrchestrator: false, isResearch: false, isRecette: false, isLanding: false, ...more }) as Session;

  it.each<[string, Session[], string | null]>([
    ["the setup's own while it is open", [listed("own", "10:01"), listed("other", "10:30")], "own"],
    ["the newest open one once its own is closed", [listed("own", "10:01", { isClosed: true }), listed("a", "10:20"), listed("b", "10:30")], "b"],
    ["the newest open one once its own is archived", [listed("own", "10:01", { isArchived: true }), listed("a", "10:20")], "a"],
    ["the newest open one once its own is gone", [listed("a", "10:20")], "a"],
    ["the later one after a /clear left its own with no process", [listed("own", "10:01", { isInBackground: false }), listed("a", "10:20")], "a"],
    ["its own, closed, when no other is open", [listed("own", "10:01", { isClosed: true }), listed("a", "10:20", { isClosed: true })], "own"],
    ["none started before the setup", [listed("a", "09:59")], null],
    ["none of another folder", [listed("a", "10:20", { folder: "C:/code/app/web" })], null],
    ["never the dev agent nor a research", [listed("a", "10:20", { isDevAgent: true }), listed("b", "10:21", { isResearch: true })], null],
  ])("is %s", (_, sessions, id) => {
    expect(setupSessionOf(follow, sessions)?.id ?? null).toBe(id);
  });

  it("is the newest open one when Claude Code did not name its own", () => {
    expect(setupSessionOf({ ...follow, sessionId: null }, [listed("a", "10:20")])?.id).toBe("a");
  });
});
