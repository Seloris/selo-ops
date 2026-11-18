import { describe, expect, it } from "vitest";
import { argLengthOf, DEV_AGENT_REMINDER, devAgentInstructionsOf, exchangeOf, optionsApart, orchestratorInstructionsOf } from "../../src/features/launches/launches.prompt.js";
import type { ConversationMessage } from "../../src/features/sessions/sessions.schema.js";

// `session` BR-43: the exchange handed to an orchestrator, its newest part within its budget.

const API = "http://127.0.0.1:3000";
const ID = "5a6e3d92-81bf-4c07-9e2a-d4f1b0c87e36";
const message = (offset: number, role: "person" | "claude", text: string): ConversationMessage => ({ offset, role, at: null, parts: [{ kind: "text", text }] });

describe("exchangeOf", () => {
  it("gives the whole exchange with no cut mark when it fits", () => {
    // Act
    const text = exchangeOf({ apiUrl: API, sessionId: ID, messages: [message(0, "person", "Pourquoi ?"), message(10, "claude", "Parce que.")], before: null, budget: 10_000 });

    // Assert
    expect(text).toContain("Person: Pourquoi ?\n\nClaude: Parce que.");
    expect(text).not.toContain("cut");
  });

  it("marks a cut when the page read is not the transcript's start", () => {
    // Act
    const text = exchangeOf({ apiUrl: API, sessionId: ID, messages: [message(500, "person", "Suite")], before: 500, budget: 10_000 });

    // Assert
    expect(text).toContain(`${API}/v1/sessions/${ID}/conversation?before=500`);
  });

  it("keeps the end of a newest message too long for the budget, marked « … »", () => {
    // Act
    const text = exchangeOf({ apiUrl: API, sessionId: ID, messages: [message(0, "claude", `${"a".repeat(5_000)}THE END`)], before: null, budget: 1_000 });

    // Assert
    expect(argLengthOf(text)).toBeLessThanOrEqual(1_000);
    expect(text.endsWith("THE END")).toBe(true);
    expect(text).toContain("…a");
    expect(text).toContain(`/v1/sessions/${ID}/conversation?from=0`);
  });

  it("counts quotes and backslashes twice, as Windows' command line escapes them", () => {
    // Act
    const text = exchangeOf({ apiUrl: API, sessionId: ID, messages: [message(0, "person", '"'.repeat(3_000))], before: null, budget: 2_000 });

    // Assert
    expect(argLengthOf(text)).toBeLessThanOrEqual(2_000);
  });
});

// `dev-agent` BR-03, BR-04: the orchestrator instructions, then the dev agent's rules, restated in its events prompts.
describe("devAgentInstructionsOf", () => {
  const place = { apiUrl: API, projectId: "c--code-ledger-api", folder: "C:/code/ledger-api" };

  it("starts with the orchestrator instructions, its rules after them", () => {
    // Act
    const text = devAgentInstructionsOf(place);

    // Assert
    expect(text.startsWith(orchestratorInstructionsOf(place))).toBe(true);
    expect(text).toContain("« dev »");
  });

  it("gives the child command with its lane options in selo's order, and when each applies", () => {
    // Act
    const text = devAgentInstructionsOf(place);

    // Assert
    expect(text).toContain("/selo-flow:pilot {work} [--fastlane|--blueprint] [--no-browser] --worktree --questions none");
    expect(text).toMatch(/--fastlane for a fix or a change on one page that adds no page, entity nor business rule/);
    expect(text).toMatch(/--blueprint for a new page, a new entity or a change across several pages/);
    expect(text).toMatch(/--no-browser when the work touches no front component/);
    expect(text).toMatch(/with its decisions/);
  });

  it("lands a child's unmerged branch through a landing child in the checkout, never answering its landing question, unless the person asked to see the work", () => {
    // Act
    const text = devAgentInstructionsOf(place);

    // Assert
    expect(text).toContain("committed on its worktree's branch and not merged (its JOB DONE footer says « not merged », or it stops on its landing question)");
    expect(text).toContain("never answer its landing question");
    expect(text).toContain("start one landing child through Selo Ops' launch as step 1 does, {folder} the project's checkout (its `root`), without --worktree, in auto mode");
    expect(text).toContain("one squashed commit");
    expect(text).toContain("this request being the landing's yes: land without asking");
    expect(text).toContain("refs/heads/{base branch}");
    expect(text).toContain("stop and report only on a conflict of another file or a dirty file, never forcing");
    expect(text).toContain("Then tell the person");
    expect(text).toContain("Unless the person asked to see that work before it lands: then ask them first");
    expect(text).not.toContain("answer yes yourself");
    expect(text).toMatch(/never do project work yourself/);
  });

  it("designates selo-flow's rules for the landing, its step 4 in full, never the old selo plugin", () => {
    // Act
    const command = /Land the branch[^\n]*?never forcing\./.exec(devAgentInstructionsOf(place))?.[0] ?? "";

    // Assert
    expect(command).toContain("« Where commits go » of selo-flow's reference/rules.md");
    expect(command).toContain("greatest version folder of ~/.claude/plugins/cache/selo/selo-flow/");
    expect(command).toContain("versions compared numerically, 3.10.0 above 3.9.0");
    expect(command).toContain("never an older version's rules, never the old selo plugin");
    expect(command).toContain("step 4 in full");
    expect(command).toContain("lift the stale lock of the worktree");
    expect(command).toContain("remove the worktree, delete the branch");
    expect(command).not.toMatch(/selo's rules/);
  });

  it("resolves a changelog-only conflict by keeping both entries and stops only for another conflict or a dirty file", () => {
    // Act
    const command = /Land the branch[^\n]*?never forcing\./.exec(devAgentInstructionsOf(place))?.[0] ?? "";

    // Assert
    expect(command).toContain("a conflict limited to .planning/changelog.md is resolved by keeping both entries, the branch's first, without asking");
    expect(command).toContain("stop and report only on a conflict of another file or a dirty file");
  });

  it("keeps quotes, backslashes, backticks and dollars out of the landing child's command, sent as JSON in a shell's double quotes", () => {
    // Act
    const command = /Land the branch[^\n]*?never forcing\./.exec(devAgentInstructionsOf(place))?.[0] ?? "";

    // Assert
    expect(command).not.toBe("");
    expect(command).not.toMatch(/["\\`$]/);
  });

  it("restates the same rules in the reminder ending its events prompts", () => {
    // Assert
    expect(DEV_AGENT_REMINDER.startsWith("\n\nReminder: you are this project's dev agent")).toBe(true);
    expect(DEV_AGENT_REMINDER).toContain("[--fastlane|--blueprint] [--no-browser] --worktree --questions none");
    expect(DEV_AGENT_REMINDER).toContain("start one landing child");
    expect(DEV_AGENT_REMINDER).not.toContain("answer yes yourself");
  });
});

describe("optionsApart", () => {
  it.each([
    ["/selo-flow:pilot Fix it — fastlane — worktree — autonomous", "/selo-flow:pilot Fix it", "— fastlane — worktree — autonomous"],
    ["/selo-flow:fastlane Fix it — mockup .planning/mockups/a.html — no browser — worktree due-date", "/selo-flow:fastlane Fix it", "— mockup .planning/mockups/a.html — no browser — worktree due-date"],
    ["/selo-flow:build .planning/blueprints/b.md — stage 2", "/selo-flow:build .planning/blueprints/b.md", "— stage 2"],
    ["/selo-flow:pilot A — B — blueprint — until blueprint — autonomous", "/selo-flow:pilot A — B", "— blueprint — until blueprint — autonomous"],
    ["/selo-flow:pilot Fix it --fastlane --worktree --autonomous", "/selo-flow:pilot Fix it", "--fastlane --worktree --autonomous"],
    ["/selo-flow:pilot Fix it --worktree --questions none", "/selo-flow:pilot Fix it", "--worktree --questions none"],
    ["/selo-flow:pilot Fix it — worktree — questions business", "/selo-flow:pilot Fix it", "— worktree — questions business"],
    ["/selo-flow:pilot Ask some questions", "/selo-flow:pilot Ask some questions", null],
    ["/selo-flow:grill Should we?", "/selo-flow:grill Should we?", null],
    ["Why — in short — autonomous", "Why — in short — autonomous", null],
  ])("splits %s", (command, request, options) => {
    expect(optionsApart(command)).toEqual({ request, options });
  });
});
