import { describe, expect, it } from "vitest";
import type { ConversationMessage } from "../../sessions/data/conversation.ts";
import { bugsNotedIn, fixBlockOf, fixProjectOf, fixRequestOf, fixTextOf, monitorCount, openCount, type Bug } from "./bugView.ts";

const bug = (overrides: Partial<Bug> = {}): Bug => ({
  id: "20261117-101500-1",
  status: "open",
  project: { name: "ledger-api", folder: "C:/code/ledger-api" },
  sessionId: "5e1b9d70-2c4a-4f83-8d6e-a9f0c3b7e214",
  title: "Le solde ignore les avoirs",
  description: "",
  evidence: "",
  fixPrompt: "",
  createdAt: "2026-11-17T10:15:00.000Z",
  updatedAt: "2026-11-17T10:15:00.000Z",
  fixSession: null,
  ...overrides,
});
describe("fixBlockOf", () => {
  const project = { id: "C--code-selo-ops", folder: "C:/code/selo-ops", devAgentId: "3c1d2e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f" };

  it("is null while new sessions can start and Selo Ops' project has a dev agent", () => {
    expect(fixBlockOf(project, null, {})).toBeNull();
  });

  it("gives the new session's block first, then the missing project, then the missing dev agent", () => {
    expect(fixBlockOf(null, "cliOff", {})).toBe("cliOff");
    expect(fixBlockOf(null, "apiDown", {})).toBe("apiDown");
    expect(fixBlockOf(null, null, {})).toBe("noProject");
    expect(fixBlockOf({ ...project, devAgentId: null }, null, {})).toBe("noDevAgent");
  });

  // `dev-agent` BR-14: another project's dev agent is started by the hand-off itself.
  it("never blocks a bug of another project on Selo Ops' missing dev agent, its fix going to that project", () => {
    expect(fixBlockOf({ ...project, devAgentId: null }, null, { fixProjectId: "C--WS-webapp-factory" })).toBeNull();
    expect(fixBlockOf({ ...project, devAgentId: null }, null, { fixProjectId: project.id })).toBe("noDevAgent");
    expect(fixProjectOf({ fixProjectId: "C--WS-webapp-factory" }, project.id)).toBe("C--WS-webapp-factory");
    expect(fixProjectOf({}, project.id)).toBe(project.id);
  });
});

describe("fixRequestOf", () => {
  it("drops the fix prompt's leading pilot command, the window adding it", () => {
    expect(fixRequestOf("/selo-flow:pilot  Garde le filtre au retour")).toBe("Garde le filtre au retour");
    expect(fixRequestOf("Garde le filtre au retour")).toBe("Garde le filtre au retour");
    expect(fixRequestOf("  /selo-flow:pilot\nGarde le filtre")).toBe("Garde le filtre");
  });
});

describe("openCount and monitorCount", () => {
  const data = { bugs: [bug(), bug({ status: "launched" }), bug({ status: "open" })] };

  it("counts the open bugs", () => {
    expect(openCount(data.bugs)).toBe(2);
  });

  it("gives the monitor's session its count of open bugs and of all, none at 0 or before the list is read", () => {
    expect(monitorCount(data)).toEqual({ open: 2, total: 3 });
    expect(monitorCount({ bugs: [bug({ status: "fixed" })] })).toBeNull();
    expect(monitorCount(undefined)).toBeNull();
  });
});

describe("bugsNotedIn", () => {
  const message = (offset: number, role: "person" | "claude", text: string): ConversationMessage => ({ offset, role, at: null, parts: [{ kind: "text", text }], received: null });
  const open = bug({ id: "20261117-101500-1" });
  const launched = bug({ id: "20261117-101500-2", status: "launched" });
  const fixed = bug({ id: "20261117-101500-3", status: "fixed" });

  it("puts each open or launched bug under the first reply of Claude that names its id (sessions-live FR-107)", () => {
    const messages = [
      message(1, "person", "Retour bug : 20261117-101500-1"),
      message(2, "claude", "J'ai créé `20261117-101500-1.json` et noté 20261117-101500-2."),
      message(3, "claude", "Le bug 20261117-101500-1 est déjà noté."),
    ];
    expect(bugsNotedIn(messages, [open, launched])).toEqual(new Map([[2, [open, launched]]]));
  });

  it("leaves out a fixed or dismissed bug, an id the list does not hold and tool calls", () => {
    const call: ConversationMessage = { offset: 2, role: "claude", at: null, parts: [{ kind: "tool", name: "Bash", target: "cat 20261117-101500-1.json" }], received: null };
    expect(bugsNotedIn([message(1, "claude", "20261117-101500-3 et 20261117-101500-9"), call], [open, fixed])).toEqual(new Map());
  });
});

describe("fixTextOf", () => {
  it("asks the fix with the session it was found in to read first, without the pilot command", () => {
    expect(fixTextOf(bug({ fixPrompt: "/selo-flow:pilot Le solde ignore les avoirs" }))).toBe(
      "Le solde ignore les avoirs Read the session 5e1b9d70-2c4a-4f83-8d6e-a9f0c3b7e214 it was found in through Selo Ops (its entry and its conversation), reproduce the bug first, then fix it.",
    );
  });
});
