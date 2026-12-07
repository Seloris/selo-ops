import { describe, expect, it } from "vitest";
import { argLengthOf, BRIEF_REPLIES, DEV_AGENT_REMINDER, devAgentInstructionsOf, exchangeOf, bugResearchInstructionsOf, fastlaneForcedOf, FIRST_PROMPT_MAX, landingCommandOf, optionsApart, orchestratorInstructionsOf, qaCommandOf, researcherInstructionsOf } from "../../src/features/launches/launches.prompt.js";
import { bugReportPromptOf } from "../../src/features/questions/questions.prompt.js";
import { bugMonitorInstructionsOf } from "../../src/features/sessions/sessions.bugmonitor.js";
import type { ConversationMessage } from "../../src/features/sessions/sessions.schema.js";

// `session` BR-43: the exchange handed to an orchestrator, its newest part within its budget.

const API = "http://127.0.0.1:3000";
const ID = "5a6e3d92-81bf-4c07-9e2a-d4f1b0c87e36";
const message = (offset: number, role: "person" | "claude", text: string): ConversationMessage => ({ offset, role, at: null, parts: [{ kind: "text", text }], received: null });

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
    expect(text).toContain("/selo-flow:pilot {work} [--mockup] [--fastlane|--blueprint] [--single-commit] [--no-browser] --worktree --questions none");
    expect(text).toMatch(/--fastlane for a fix or a change on one page that adds no page, entity nor business rule/);
    expect(text).toMatch(/--blueprint for a new page, a new entity or a change across several pages/);
    expect(text).toMatch(/--no-browser when the work touches no front component/);
    expect(text).toMatch(/with its decisions/);
  });

  it("never lands nor starts a landing, whatever the mode or the person asks, and points the person to « Tout merger »", () => {
    // Act
    const text = devAgentInstructionsOf(place);

    // Assert
    expect(text).toContain("never answer a child's landing question, never land yourself and never start a landing session, whatever the project's mode and whatever the person asks you");
    expect(text).toContain("a work lands only from Selo Ops' Dashboard Projet");
    expect(text).toContain("tell the person that it waits in « File de merge » for « Tout merger »");
    expect(text).not.toMatch(/Land the worktree|"landing":|Release train/);
    expect(text).toMatch(/never do project work yourself/);
  });

  it("restates the same rules in the reminder ending its events prompts", () => {
    // Assert
    expect(DEV_AGENT_REMINDER.startsWith("\n\nReminder: you are this project's dev agent")).toBe(true);
    // `session` BR-69, ticket #189: the language recalled last, the launch prompt keeping its own rule.
    expect(DEV_AGENT_REMINDER.endsWith("\n\nAnswer the person in French.")).toBe(true);
    expect(devAgentInstructionsOf(place)).toContain("Talk to the person in French");
    expect(DEV_AGENT_REMINDER).toContain("[--mockup] [--fastlane|--blueprint] [--single-commit] [--no-browser] --worktree --questions none");
    // `dev-agent` BR-03, BR-12: « Me griller avant ».
    expect(DEV_AGENT_REMINDER).toContain("except when a handed work's launch choices give --questions business: it then replaces --questions none (never both)");
    expect(DEV_AGENT_REMINDER).toContain("never start a landing session");
    expect(DEV_AGENT_REMINDER).not.toContain("answer yes yourself");
    expect(DEV_AGENT_REMINDER).toContain("A work Selo Ops' events say the person handed you");
    // `dev-agent` BR-14: a work of another project goes to that project's dev agent.
    expect(DEV_AGENT_REMINDER).toContain('POST /v1/projects/{that project\'s id}/dev-agent/work on Selo Ops, body {"request":"{the work, with its decisions}","originProjectId":"{the project its event says it was handed on from, else your project\'s id}"}');
    expect(DEV_AGENT_REMINDER).toContain("tell the person in one line which project's dev agent has the work");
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

// `session` BR-57: every agent Selo Ops launches with instructions keeps its replies to the person short.
describe("BRIEF_REPLIES", () => {
  it("is in the instructions of the dev agent, the researcher and the bug monitor, the parts Selo Ops reads kept whole", () => {
    // Arrange
    const place = { apiUrl: API, projectId: "c--code-ledger-api", folder: "C:/code/ledger-api" };
    const monitor = { apiUrl: API, bugsDir: "C:/code/selo-ops/.claude/local/bugs" };

    // Act
    const texts = [devAgentInstructionsOf(place), researcherInstructionsOf({ isSeloOps: false }), bugMonitorInstructionsOf(monitor), bugResearchInstructionsOf({ apiUrl: API })];

    // Assert
    for (const text of texts) expect(text).toContain(BRIEF_REPLIES);
    expect(BRIEF_REPLIES).toContain("The fenced blocks Selo Ops reads, the done footer, the Status: and Next: lines and a commit message's code block stay whole and exact");
    expect(researcherInstructionsOf({ isSeloOps: false })).toContain(`The block's "answer" is short too`);
    expect(DEV_AGENT_REMINDER).toContain("your replies to the person stay short");
    expect(qaCommandOf({ mode: "free", request: null, worktree: "qa" })).toContain("a summary in French of three lines at most");
    expect(qaCommandOf({ mode: "free", request: null, worktree: "qa" })).toContain(`"summary" holds that same summary, three lines at most`);
  });
});

// `researcher` BR-07, BR-08: a bug research's first prompt, its instructions then the report.
describe("bugReportPromptOf", () => {
  it("stays within the first prompt's size whatever the session's fields", () => {
    // Arrange
    const huge = (c: string) => c.repeat(50_000);

    // Act
    const prompt = `${bugResearchInstructionsOf({ apiUrl: API })}\n\n${bugReportPromptOf({ id: ID, text: "x".repeat(2000), session: { id: huge("i"), name: huge("n"), request: huge("r"), folder: huge("f"), recap: huge("c") }, project: { name: huge("p"), root: huge("o") } })}`;

    // Assert
    expect(argLengthOf(prompt)).toBeLessThanOrEqual(FIRST_PROMPT_MAX);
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

// `settings` BR-15: « Forcer pilot en fastlane » on, the pilot command Selo Ops launches.
describe("fastlaneForcedOf", () => {
  it.each([
    ["/selo-flow:pilot Fix it", "/selo-flow:pilot Fix it --fastlane"],
    ["/selo-flow:pilot Fix it --worktree --questions none", "/selo-flow:pilot Fix it --fastlane --worktree --questions none"],
    ["/selo-flow:pilot Fix it --blueprint --no-browser --worktree --questions none", "/selo-flow:pilot Fix it --fastlane --no-browser --worktree --questions none"],
    ["/selo-flow:pilot Fix it — blueprint — worktree — autonomous", "/selo-flow:pilot Fix it --fastlane — worktree — autonomous"],
    ["/selo-flow:pilot Fix it — mockup .planning/mockups/a.html — worktree — questions none", "/selo-flow:pilot Fix it — mockup .planning/mockups/a.html --fastlane — worktree — questions none"],
    ["/selo-flow:pilot Fix it --mockup --worktree", "/selo-flow:pilot Fix it --mockup --fastlane --worktree"],
    ["/selo-flow:pilot Fix it --worktree --mockup .planning/mockups/a.html", "/selo-flow:pilot Fix it --worktree --mockup .planning/mockups/a.html --fastlane"],
    ["/selo-flow:pilot Fix it --until-blueprint --single-commit --worktree", "/selo-flow:pilot Fix it --fastlane --until-blueprint --single-commit --worktree"],
    ["/selo-flow:grill Fix it — once settled, run with its answers: /selo-flow:pilot Fix it — blueprint --questions none", "/selo-flow:grill Fix it — once settled, run with its answers: /selo-flow:pilot Fix it --fastlane --questions none"],
  ])("forces %s onto the fastlane", (command, forced) => {
    expect(fastlaneForcedOf(command)).toBe(forced);
  });

  it.each([
    "/selo-flow:pilot Fix it --fastlane --worktree --questions none",
    "/selo-flow:pilot Fix it — fastlane — autonomous",
    "/selo-flow:pilot .planning/blueprints/2026-10-21-due-date.md --questions none",
    "/selo-flow:fastlane Fix it --blueprint",
    "/selo-flow:blueprint Fix it",
    "Pourquoi --blueprint ?",
  ])("leaves %s as it was", (command) => {
    expect(fastlaneForcedOf(command)).toBe(command);
  });
});

// `workbench` FR-11, `session` BR-56: a worktree's landing request, a release train's.
describe("landingCommandOf", () => {
  it("keeps a single worktree's request as it was", () => {
    // Act
    const text = landingCommandOf("due-date");

    // Assert
    expect(text.startsWith("Land the worktree due-date on the base branch")).toBe(true);
    expect(landingCommandOf(["due-date"])).toBe(text);
  });

  it("designates selo-flow's rules for the landing, « Who lands » and its step 4 in full, never the old selo plugin", () => {
    // Act
    const command = landingCommandOf("due-date");

    // Assert
    expect(command).toContain("« Who lands » and « Where commits go » of selo-flow's reference/rules.md");
    expect(command).toContain("greatest version folder of ~/.claude/plugins/cache/selo/selo-flow/");
    expect(command).toContain("versions compared numerically, 3.10.0 above 3.9.0");
    expect(command).toContain("never an older version's rules, never the old selo plugin");
    expect(command).toContain("step 4 in full, the entry read with its landing.mjs list");
    expect(command).toContain("remove the worktree and its branch, and remove the entry");
  });

  it("reports a refused worktree removal with its reason and leaves it for « Nettoyer », a single landing and a train alike (session BR-67)", () => {
    // Act
    const commands = [landingCommandOf("due-date"), landingCommandOf(["due-date", "tags"])];

    // Assert
    for (const command of commands) {
      expect(command).toContain("once its squash commit is on the base branch");
      expect(command).toContain("never forced: say it in your report with its reason");
      expect(command).toContain("left for « Nettoyer » of Selo Ops' Dashboard Projet");
    }
  });

  it("resolves a conflict in the worktree as a developer would, asking the person only a business choice", () => {
    // Act
    const command = landingCommandOf("due-date");

    // Assert
    expect(command).toContain("resolve a conflict in the worktree as a developer would (read both intents, run the suites again, squash the branch again)");
    expect(command).toContain("take the technical choices alone and ask the person only a business choice");
    expect(command).toContain("this request being the landing's yes: land without asking");
    expect(command).not.toContain("stop and report");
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
    // ticket #116: a conflict resolved lands its branch and the train goes on, never left for a later merge.
    expect(text).toContain("register its entry again with landing.mjs add), then land it as above and go on with the worktrees after it, in this same run");
    expect(text).toContain("only a conflict you cannot resolve (a suite still red after fixing) stops the train on it");
    expect(text).toContain("whatever stopped it");
  });

  // ticket #193: the landing session never takes an interrupted entry for a landing at work.
  it("lands an entry left at status landing as a ready one, a single landing and a train alike", () => {
    // Act
    const commands = [landingCommandOf("due-date"), landingCommandOf(["due-date", "tags"])];

    // Assert
    for (const command of commands) expect(command).toMatch(/An entry already at status landing was left by an interrupted landing.*git diff --quiet \{branch\} -- \{files\}/);
  });

  // ticket #183: a landing that breaks the build does not land, a single one as a train's.
  it("typechecks the squashed result before the commit and treats a failure as a conflict fixed in the worktree", () => {
    // Act
    const single = landingCommandOf("due-date");
    const train = landingCommandOf(["size-guide", "due-date"]);

    // Assert
    for (const text of [single, train]) {
      expect(text).toContain("Between git merge --squash and git commit, before the version bump, when the project has scripts/rebuild-dist.mjs, run node scripts/rebuild-dist.mjs --check");
      expect(text).toContain("an error only in files outside the entry's files is another session's uncommitted change");
      expect(text).toContain("git restore --source=HEAD --staged --worktree -- {files}, clean before it, once git diff --quiet -- {files} shows no one wrote them since");
      expect(text).toContain("squash the branch again, register its entry again with landing.mjs add), then land it");
      expect(text).not.toContain("npm run build");
    }
    expect(single).toContain('landing.mjs fail {worktree} "build failed: {first error}", the worktree left for a later merge');
    expect(train).toContain("a failure you cannot fix stops the train on that worktree as a conflict you cannot resolve does");
  });
});
