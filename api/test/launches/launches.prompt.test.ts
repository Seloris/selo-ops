import { describe, expect, it } from "vitest";
import { argLengthOf, DEV_AGENT_REMINDER, devAgentInstructionsOf, exchangeOf, landingCommandOf, optionsApart, orchestratorInstructionsOf } from "../../src/features/launches/launches.prompt.js";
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

  it("lands a worktree its Land line gives, through one landing child at a time in the checkout, never landing itself nor answering a child's landing question", () => {
    // Act
    const text = devAgentInstructionsOf(place);

    // Assert
    expect(text).toContain("never answer a child's landing question and never land yourself");
    expect(text).toContain("start its landing child now, or ask the person first through your question tool and start it on their yes");
    expect(text).toContain("whichever comes first: one landing either way");
    expect(text).toContain("One landing child at a time for the project: the next only once the previous one ended");
    expect(text).toContain("{folder} the project's checkout (its `root`), without --worktree, in auto mode");
    expect(text).toContain(`"landing":"{worktree}" added to its body`);
    expect(text).toContain("this request being the landing's yes: land without asking");
    expect(text).toContain("Then tell the person");
    expect(text).toMatch(/never do project work yourself/);
  });

  it("restarts a train refused for one entry without it, whatever the code, and lands a last one alone", () => {
    // Act
    const text = devAgentInstructionsOf(place);

    // Assert
    expect(text).toContain("A train's launch refused with landing_launched, landing_not_ready, landing_orphan or a 404: its detail names the worktree; start the train again without it");
    expect(text).toContain("when one worktree is left, start its single landing instead, with the title, the body and the command above for one worktree");
  });

  it("designates selo-flow's rules for the landing, « Who lands » and its step 4 in full, never the old selo plugin", () => {
    // Act
    const command = /Land the worktree[^\n]*?never forcing;/.exec(devAgentInstructionsOf(place))?.[0] ?? "";

    // Assert
    expect(command).toContain("« Who lands » and « Where commits go » of selo-flow's reference/rules.md");
    expect(command).toContain("greatest version folder of ~/.claude/plugins/cache/selo/selo-flow/");
    expect(command).toContain("versions compared numerically, 3.10.0 above 3.9.0");
    expect(command).toContain("never an older version's rules, never the old selo plugin");
    expect(command).toContain("step 4 in full, the entry read with its landing.mjs list");
    expect(command).toContain("remove the worktree and its branch, and remove the entry");
  });

  it("resolves a conflict in the worktree as a developer would, asking the person only a business choice", () => {
    // Act
    const command = /Land the worktree[^\n]*?never forcing;/.exec(devAgentInstructionsOf(place))?.[0] ?? "";

    // Assert
    expect(command).toContain("resolve a conflict in the worktree as a developer would (read both intents, run the suites again, squash the branch again)");
    expect(command).toContain("take the technical choices alone and ask the person only a business choice");
    expect(command).not.toContain("stop and report");
  });

  it("keeps quotes, backslashes, backticks and dollars out of the landing child's command, sent as JSON in a shell's double quotes", () => {
    // Act
    const command = /Land the worktree[^\n]*?never forcing;/.exec(devAgentInstructionsOf(place))?.[0] ?? "";

    // Assert
    expect(command).not.toBe("");
    expect(command).not.toMatch(/["\\`$]/);
  });

  it("restates the same rules in the reminder ending its events prompts", () => {
    // Assert
    expect(DEV_AGENT_REMINDER.startsWith("\n\nReminder: you are this project's dev agent")).toBe(true);
    expect(DEV_AGENT_REMINDER).toContain("[--fastlane|--blueprint] [--no-browser] --worktree --questions none");
    expect(DEV_AGENT_REMINDER).toContain("One landing child at a time for the project");
    expect(DEV_AGENT_REMINDER).not.toContain("answer yes yourself");
    expect(DEV_AGENT_REMINDER).toContain("A work Selo Ops' events say the person handed you");
    // `dev-agent` BR-04, `session` BR-39: bug 20261121-084500-1, an unanswered question copied into each relay.
    expect(DEV_AGENT_REMINDER).toContain("you ask the person a question only through your question tool, never in your text");
    expect(DEV_AGENT_REMINDER).toContain("never repeat in a relay of Selo Ops' events a question you asked earlier and the person has not answered");
    expect(DEV_AGENT_REMINDER).toContain("a turn that asks the person a question never ends with the « ✅ JOB DONE » footer");
    // No task queue: every child starts at once, so neither a 202 nor a queue is named.
    for (const text of [DEV_AGENT_REMINDER, devAgentInstructionsOf(place)]) {
      expect(text).not.toContain("HTTP 202");
      expect(text).not.toMatch(/queue|En file/);
    }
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
    ["/selo-flow:pilot Fix it --worktree --questions unforeseen", "/selo-flow:pilot Fix it", "--worktree --questions unforeseen"],
    ["/selo-flow:pilot Ask some questions", "/selo-flow:pilot Ask some questions", null],
    ["/selo-flow:grill Should we?", "/selo-flow:grill Should we?", null],
    ["Why — in short — autonomous", "Why — in short — autonomous", null],
  ])("splits %s", (command, request, options) => {
    expect(optionsApart(command)).toEqual({ request, options });
  });
});

// `session` BR-56: a release train's request, the single landing's own unchanged.
describe("landingCommandOf", () => {
  it("keeps a single worktree's request as it was", () => {
    // Act
    const text = landingCommandOf("due-date");

    // Assert
    expect(text.startsWith("Land the worktree due-date on the base branch")).toBe(true);
    expect(landingCommandOf(["due-date"])).toBe(text);
  });

  it("asks a train to land each worktree in order with no bump, then one bump and one rebuild, the hold removed whatever stopped", () => {
    // Act
    const text = landingCommandOf(["size-guide", "due-date", "tags"]);

    // Assert
    expect(text.startsWith("Land the release train size-guide +2: the worktrees size-guide, due-date, tags, in this order")).toBe(true);
    expect(text).toContain("without its version bump and with no Version: line");
    expect(text).toContain(".claude/local/rebuild.hold");
    expect(text).toContain("chore(release): {next}");
    expect(text).toContain("node scripts/rebuild-dist.mjs when .claude/local/rebuild.pending exists");
    expect(text).toMatch(/conflict[^.]*stops the train on it/);
    expect(text).toContain("whatever stopped it");
  });
});
