import { describe, expect, it } from "vitest";
import { argLengthOf, DEV_AGENT_EVENTS_REMINDER, DEV_AGENT_REMINDER,devAgentInstructionsOf, exchangeOf, bugResearchInstructionsOf, fastlaneForcedOf, FIRST_PROMPT_MAX, landingCommandOf, optionsApart, orchestratorInstructionsOf, qaCommandOf, researcherInstructionsOf } from "../../src/features/launches/launches.prompt.js";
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

// `session` BR-37, BR-39, ticket #227: each child launched with a short name of its own, the title still its work.
describe("orchestratorInstructionsOf", () => {
  const place = { apiUrl: API, projectId: "c--code-ledger-api", folder: "C:/code/ledger-api" };

  it("names each child in the launch body: short, French, ticket first, no preamble, distinct from its siblings", () => {
    // Act
    const text = orchestratorInstructionsOf(place);

    // Assert
    expect(text).toContain('"title":"{work}","name":"{session name}"');
    expect(text).toContain("{session name}: a short French name of the subject, 80 characters at most");
    expect(text).toContain("without the technical preamble");
    expect(text).toContain("its ticket number first when it has one (« #227 Nom des sessions enfants »)");
    expect(text).toContain("distinct from the names of your other children");
  });

  // `session` BR-76: Selo Ops' tools in place of the curl recipes, every rule kept.
  it("drives the children through Selo Ops' tools, named once with their prefix, with no curl recipe nor address", () => {
    // Act
    const text = orchestratorInstructionsOf(place);

    // Assert
    expect(text).toContain("Selo Ops' tools, mcp__plugin_selo-flow_selo-ops__{tool}, named below by their short name: list_children, list_projects, launch_child, reply_child, answer_wait, chain_after, hand_off, ask_research");
    expect(text).toContain('launch_child, arguments {"projectId":"{project id}","folder":"{folder}","command":"/selo-flow:pilot {work} --worktree --questions none"');
    expect(text).toContain('reply_child, arguments {"childId":"{child id}","runId":"{run id}","prompt":"{the person\'s answer}"}, {run id} its `runId` as list_children just gave it');
    expect(text).toContain('answer_wait, once, on the wait the person answered, {stamp} its `stamp` as list_children just gave it; for a `question` wait, arguments {"childId":"{child id}","stamp":"{stamp}","answers":');
    expect(text).toContain('{"childId":"{child id}","stamp":"{stamp}","behavior":"deny","message":"{why}"}');
    expect(text).toContain("refused with wait_changed");
    expect(text).toContain("refused with run_changed");
    expect(text).toContain("read your children with list_children");
    expect(text).toContain("from list_projects (each project's `id`, its `root` and its `worktrees`");
    expect(text).toContain("a child list_children no longer lists (archived a while ago): its worktree found among list_projects' `worktrees`");
    for (const gone of ["curl", "/v1/", "$CLAUDE_CODE_SESSION_ID", "parentSessionId", API]) expect(text).not.toContain(gone);
    // The rules kept: relay only the person's answers, quota, follow-up on a child's worktree, the events prompt.
    expect(text).toContain("never an answer the person did not give");
    expect(text).toContain("never \"isQuotaOverride\" unless the person asks it");
    expect(text).toContain("--worktree {name} in place of --worktree");
    expect(text).toContain("goes through the AskUserQuestion tool");
  });

  // `session` BR-77: a session whose selo plugin gives it no tool does nothing.
  it("tells the person in one line that the tools are missing, launching and relaying nothing", () => {
    // Act
    const text = orchestratorInstructionsOf(place);

    // Assert
    expect(text).toContain("Without these tools (your selo plugin not updated yet), tell the person in one line that Selo Ops' tools are missing and the selo plugin needs updating, and launch and relay nothing.");
  });
});

// `dev-agent` BR-03, BR-04: the orchestrator instructions, then the dev agent's rules, restated in its events prompts.
describe("devAgentInstructionsOf", () => {
  const place = { apiUrl: API, projectId: "c--code-ledger-api", folder: "C:/code/ledger-api" };

  it("names each child it launches as step 1 says (`dev-agent` BR-03, ticket #227)", () => {
    // Act
    const text = devAgentInstructionsOf(place);

    // Assert
    expect(text).toContain("its launch named as step 1 says");
  });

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

  it("holds no curl recipe nor Selo Ops route, its rules naming the tools (`session` BR-76)", () => {
    // Act
    const text = devAgentInstructionsOf(place);

    // Assert
    for (const gone of ["curl", "/v1/", "$CLAUDE_CODE_SESSION_ID", "on Selo Ops,"]) expect(text).not.toContain(gone);
    expect(text).toContain("children still open (not archived, from list_children)");
    expect(text).toContain("(list_projects: the project whose `root` holds that code");
  });

  it("launches a review, an analysis, a question or a research without pilot, the research through Selo Ops' research (`dev-agent` BR-03)", () => {
    // Act
    const text = devAgentInstructionsOf(place);

    // Assert
    expect(text).toContain("A review, an analysis, a question or a research");
    expect(text).toContain("never goes to pilot, this rule coming before the first one: no /selo-flow:pilot, --fastlane, --worktree nor --questions on it");
    expect(text).toContain('Selo Ops\' research with ask_research, arguments {"projectId":"{project id}","text":');
    expect(text).toContain("its command the bare request with its context, {folder} the project's `root`, no option");
  });

  it("chains a work after an open child naming the same spec sheet or plugin (`dev-agent` BR-03)", () => {
    // Act
    const text = devAgentInstructionsOf(place);

    // Assert
    expect(text).toContain("compare the spec sheets (.planning/pages/ and .planning/domain/ files, with their ids) and the plugins (and plugin versions) it names");
    expect(text).toContain("chain it after that child with chain_after as step 1 says, launched once Selo Ops' events give it back with that child's end, and tell the person so in one line");
    // `session` BR-71: the chain is held by Selo Ops, not in the agent's context.
    expect(text).toContain('with chain_after, arguments {"afterSessionId":"{child id}","work":"{the piece, with its decisions}"}');
  });

  it("keeps the handed works' rules in the first prompt (`dev-agent` BR-03, BR-12, BR-14)", () => {
    // Act
    const text = devAgentInstructionsOf(place);

    // Assert
    expect(text).toContain("except when a handed work's launch choices give --questions business: it then replaces --questions none (never both)");
    expect(text).toContain("A work Selo Ops' events say the person handed you");
    expect(text).toContain('hand_off, arguments {"projectId":"{that project\'s id}","request":"{the work, with its decisions}","originProjectId":"{the project its event says it was handed on from, else your project\'s id}"}');
    expect(text).toContain("tell the person in one line which project's dev agent has the work");
  });

  it("names its four ticket tools and starts a ticket's work only through its launch (`dev-agent` BR-16)", () => {
    // Act
    const text = devAgentInstructionsOf(place);

    // Assert
    for (const name of ["list_tickets", "create_ticket", "update_ticket", "launch_ticket"]) expect(text).toContain(name);
    expect(text).toContain("A ticket not launched yet starts only through launch_ticket, never by a launch_child of your own before it; after that launch, start nothing for it until Selo Ops' events hand you its work");
    expect(text).toContain("A handed work event, whoever launched it, starts as the handed-work rule says, never through launch_ticket");
    expect(text).toContain('a handed work whose event names a "ticketProjectId" is that other project\'s ticket, never touched with update_ticket or launch_ticket');
    expect(text).toContain("When launch_ticket answers a handedToProjectId, that project's dev agent has the work and it never comes back to you: tell the person in one line which project's dev agent has it");
    expect(text).toContain("never deciding a business question in the person's place");
  });

  it("recalls only the hard rules in the reminder ending its resume prompt, pointing to the first prompt for the rest", () => {
    // Assert
    expect(DEV_AGENT_REMINDER.startsWith("\n\nReminder: you are this project's dev agent")).toBe(true);
    // `session` BR-69, ticket #189: the language recalled last, the launch prompt keeping its own rule.
    expect(DEV_AGENT_REMINDER.endsWith("\n\nAnswer the person in French.")).toBe(true);
    expect(devAgentInstructionsOf(place)).toContain("Talk to the person in French");
    expect(DEV_AGENT_REMINDER).toContain("never land and never start a landing session");
    expect(DEV_AGENT_REMINDER).toContain("you never do project work yourself");
    expect(DEV_AGENT_REMINDER).toContain("Every other rule of your first prompt's step 6 still holds");
    expect(DEV_AGENT_REMINDER).not.toContain("answer yes yourself");
    // Re-sent on every events prompt and resume: the full rules stay in the first prompt alone.
    expect(DEV_AGENT_REMINDER).not.toContain("/selo-flow:pilot");
    expect(DEV_AGENT_REMINDER).not.toContain("/dev-agent/work");
    expect(argLengthOf(DEV_AGENT_REMINDER)).toBeLessThan(1_200);
    // `dev-agent` BR-04, `session` BR-39: bug 20261121-084500-1, an unanswered question copied into each relay.
    expect(DEV_AGENT_REMINDER).toContain("you ask the person a question only through your question tool, never in your text");
    expect(DEV_AGENT_REMINDER).toContain("never repeat in a relay of Selo Ops' events a question you asked earlier and the person has not answered");
    expect(DEV_AGENT_REMINDER).toContain("a turn that asks the person a question never ends with the « ✅ JOB DONE » footer");
  });

  // Review 2026-12-10 S10: the events prompt's header already states the relay and question rules.
  it("leaves out of the events prompt's reminder the rules its header states, keeping the hard ones", () => {
    // Assert
    expect(DEV_AGENT_EVENTS_REMINDER.startsWith("\n\nReminder: you are this project's dev agent")).toBe(true);
    expect(DEV_AGENT_EVENTS_REMINDER.endsWith("\n\nAnswer the person in French.")).toBe(true);
    expect(DEV_AGENT_EVENTS_REMINDER).toContain("never land and never start a landing session");
    expect(DEV_AGENT_EVENTS_REMINDER).toContain("a turn that ends a job ends with the « ✅ JOB DONE » footer");
    expect(DEV_AGENT_EVENTS_REMINDER).toContain("you never do project work yourself");
    expect(DEV_AGENT_EVENTS_REMINDER).toContain("Every other rule of your first prompt's step 6 still holds");
    for (const rule of ["question tool", "never repeat", "relay to your children only", "asks the person a question"]) expect(DEV_AGENT_EVENTS_REMINDER).not.toContain(rule);
    expect(DEV_AGENT_EVENTS_REMINDER.length).toBeLessThan(DEV_AGENT_REMINDER.length);
    // No task queue: every child starts at once, so neither a 202 nor a queue is named.
    for (const text of [DEV_AGENT_REMINDER, DEV_AGENT_EVENTS_REMINDER, devAgentInstructionsOf(place)]) {
      expect(text).not.toContain("HTTP 202");
      expect(text).not.toMatch(/queue|En file/);
    }
  });
});

// `session` BR-57: the reply's length is selo-flow's end-report rule, no longer restated by Selo Ops; its own blocks stay short.
describe("reply length", () => {
  it("leaves the reply's length to selo-flow, keeping the research answer and the recette summary short", () => {
    // Arrange
    const place = { apiUrl: API, projectId: "c--code-ledger-api", folder: "C:/code/ledger-api" };
    const monitor = { apiUrl: API, bugsDir: "C:/code/selo-ops/.claude/local/bugs" };

    // Act
    const texts = [devAgentInstructionsOf(place), researcherInstructionsOf({ isSeloOps: false }), bugMonitorInstructionsOf(monitor), bugResearchInstructionsOf({ apiUrl: API })];

    // Assert
    for (const text of texts) expect(text).not.toContain("Keep every reply to the person short");
    expect(researcherInstructionsOf({ isSeloOps: false })).toContain(`The block's "answer" is short: the answer first`);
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
    ["/selo-flow:fastlane Fix it --mockup .planning/mockups/a.html --no-browser --worktree due-date", "/selo-flow:fastlane Fix it", "--mockup .planning/mockups/a.html --no-browser --worktree due-date"],
    ["/selo-flow:build .planning/blueprints/b.md --stage 2", "/selo-flow:build .planning/blueprints/b.md", "--stage 2"],
    ["/selo-flow:pilot A — B --blueprint --until-blueprint --single-commit --worktree", "/selo-flow:pilot A — B", "--blueprint --until-blueprint --single-commit --worktree"],
    ["/selo-flow:pilot Fix it --worktree --questions none", "/selo-flow:pilot Fix it", "--worktree --questions none"],
    ["/selo-flow:pilot Fix it --worktree --questions unforeseen", "/selo-flow:pilot Fix it", "--worktree --questions unforeseen"],
    // The model a launch's choices give stays with the options.
    ["/selo-flow:fastlane Fix it --single-commit --model opus --worktree --questions none", "/selo-flow:fastlane Fix it", "--single-commit --model opus --worktree --questions none"],
    // Forms the plugin no longer reads are the request's words.
    ["/selo-flow:pilot Fix it — fastlane — worktree — autonomous", "/selo-flow:pilot Fix it — fastlane — worktree — autonomous", null],
    ["/selo-flow:pilot Fix it --fastlane --autonomous", "/selo-flow:pilot Fix it --fastlane --autonomous", null],
    ["/selo-flow:pilot Fix it --no browser", "/selo-flow:pilot Fix it --no browser", null],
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
    ["/selo-flow:pilot Fix it --mockup .planning/mockups/a.html --worktree --questions none", "/selo-flow:pilot Fix it --mockup .planning/mockups/a.html --fastlane --worktree --questions none"],
    ["/selo-flow:pilot Fix it --mockup --worktree", "/selo-flow:pilot Fix it --mockup --fastlane --worktree"],
    ["/selo-flow:pilot Fix it --worktree --mockup .planning/mockups/a.html", "/selo-flow:pilot Fix it --worktree --mockup .planning/mockups/a.html --fastlane"],
    ["/selo-flow:pilot Fix it --until-blueprint --single-commit --worktree", "/selo-flow:pilot Fix it --fastlane --until-blueprint --single-commit --worktree"],
    ["/selo-flow:pilot Fix it --blueprint --model opus --worktree", "/selo-flow:pilot Fix it --fastlane --model opus --worktree"],
    ["/selo-flow:grill Fix it — once settled, run with its answers: /selo-flow:pilot Fix it --blueprint --questions none", "/selo-flow:grill Fix it — once settled, run with its answers: /selo-flow:pilot Fix it --fastlane --questions none"],
  ])("forces %s onto the fastlane", (command, forced) => {
    expect(fastlaneForcedOf(command)).toBe(forced);
  });

  it.each([
    "/selo-flow:pilot Fix it --fastlane --worktree --questions none",
    "/selo-flow:pilot .planning/blueprints/2026-10-21-due-date.md --questions none",
    // A landing is no request: its command never gets --fastlane.
    "/selo-flow:pilot land review-lot0-ops",
    "/selo-flow:pilot land a b c --yes",
    "/selo-flow:fastlane Fix it --blueprint",
    "/selo-flow:blueprint Fix it",
    "Pourquoi --blueprint ?",
    // `dev-agent` BR-03, ticket #224: a review the dev agent launches as its bare request is never forced.
    "Lancer une revue complète des skills du repo, ici et web factory",
    "/selo-flow:review",
  ])("leaves %s as it was", (command) => {
    expect(fastlaneForcedOf(command)).toBe(command);
  });
});

// `workbench` FR-11, `session` BR-47, BR-56: a worktree's landing request, a release train's: selo's pilot lands them.
describe("landingCommandOf", () => {
  it("opens with the worktree it lands, read for its title (session BR-53), a single name in a list alike", () => {
    // Act
    const text = landingCommandOf("due-date");

    // Assert
    expect(text.startsWith("Land the worktree due-date on the base branch: when the project has scripts/land.mjs, run node scripts/land.mjs before first. Then run /selo-flow:pilot land due-date --yes with the Skill tool.")).toBe(true);
    expect(landingCommandOf(["due-date"])).toBe(text);
  });

  it("opens a train with its first worktree and count, then lands them all in order through one pilot land", () => {
    // Act
    const text = landingCommandOf(["size-guide", "due-date", "tags"]);

    // Assert
    expect(text.startsWith("Land the release train size-guide +2: the worktrees size-guide, due-date, tags, in this order, on the base branch: when the project has scripts/land.mjs, run node scripts/land.mjs before first. Then run /selo-flow:pilot land size-guide due-date tags --yes with the Skill tool.")).toBe(true);
  });

  it("carries the landing's yes as selo's --yes alone, never selo's procedure, the project's steps inline nor the plugin cache's rules", () => {
    // Act
    const commands = [landingCommandOf("due-date"), landingCommandOf(["due-date", "tags"])];

    // Assert
    for (const command of commands) {
      expect(command).not.toMatch(/plugins\/cache|Who lands|git merge --squash|git worktree remove|rebuild-dist\.mjs|rebuild\.hold|bump-version|status landing|skip the question|run land again/);
    }
  });

  it("runs the project's land.mjs before the landing and after it whatever stopped it, a single landing and a train alike", () => {
    // Act
    const commands = [landingCommandOf("due-date"), landingCommandOf(["size-guide", "due-date"])];

    // Assert
    for (const text of commands) {
      expect(text).toContain("when the project has scripts/land.mjs, run node scripts/land.mjs before first. Then run /selo-flow:pilot land");
      expect(text.endsWith("--yes with the Skill tool. Once pilot land is over (never while it waits on the person's answer to a conflict), whatever stopped it, a failure included, run node scripts/land.mjs after where the project has it, its Changelog: lines giving the footer's.")).toBe(true);
    }
  });
});
