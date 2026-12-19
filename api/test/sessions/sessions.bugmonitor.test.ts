import { describe, expect, it } from "vitest";
import { BUG_EVENTS_TITLE, bugEventsPromptOf, bugMonitorInstructionsOf, FRESH_START_HOUR, FRESH_START_TOKENS, isBugEventSession, isFreshStartDue, type BugEvent } from "../../src/features/sessions/sessions.bugmonitor.js";
import { apiUrlLineOf, EVENTS_PROMPT_MAX } from "../../src/features/sessions/sessions.orchestrators.js";

// `bug-monitor` BR-01, BR-04 to BR-06: the monitor's first prompt and the prompt of its events while its context may not
// hold them, both restating the bug list's folder, an entry's keys, the rules and where to read a session.

const place = { bugsDir: "C:/code/selo-ops/.claude/local/bugs", apiUrl: "http://127.0.0.1:3000" };
const SESSION_ID = "5e1b9d70-2c4a-4f83-8d6e-a9f0c3b7e214";
const event = (overrides: Partial<BugEvent> = {}): BugEvent => ({
  sessionId: SESSION_ID,
  project: "ledger-api",
  folder: "C:/code/ledger-api",
  request: "Ajoute un tag",
  recap: "Tag ajouté",
  ...overrides,
});
const huge = (char: string) => char.repeat(50_000);
const restatesTheRules = (prompt: string) => {
  expect(prompt).toContain(place.bugsDir);
  expect(prompt).toContain(`GET ${place.apiUrl}/v1/sessions`);
  expect(prompt).toContain(`GET ${place.apiUrl}/v1/sessions/{id}/conversation`);
  for (const key of ["`id`", "`status`", "`project`", "`sessionId`", "`title`", "`description`", "`evidence`", "`fixPrompt`", "`createdAt`", "`updatedAt`"]) expect(prompt).toContain(key);
  for (const status of ['"open"', '"launched"', '"fixed"', '"dismissed"']) expect(prompt).toContain(status);
  expect(prompt).toContain('("open", never another: Selo Ops sets "launched" once its fix starts; "fixed" and "dismissed" are older entries\')');
  expect(prompt).toContain("{YYYYMMDD-HHmmss}-{n}");
  expect(prompt).toContain("is not added again");
  expect(prompt).toContain("fix nothing yourself, hand nothing on, start no session, commit nothing");
  expect(prompt).toContain("\"open\" or \"launched\" is not added again");
  // `bug-monitor` BR-05: Selo Ops' and selo's bugs only, the analysed session's id kept for the fix.
  expect(prompt).toContain("Look for functional bugs of Selo Ops or selo only, whatever the session's project");
  // A session of another project is watched for Selo Ops' and selo's failures only, never for its own application's defects.
  expect(prompt).toContain("Never a defect of another project's own application (its features, pages, data, tests or build)");
  expect(prompt).toContain("even one the session met and left unfixed: a session");
  // A session of Selo Ops' own project keeps its Selo Ops defects in scope: the ban names other projects only.
  expect(prompt).toContain("a session of a project other than Selo Ops and selo is yours only for what Selo Ops or selo did wrong while it ran");
  expect(prompt).toContain("Before adding an entry, check that its fix lies in Selo Ops' checkout or in selo, never in another project's code");
  expect(prompt).not.toContain("session's own project");
  expect(prompt).toContain("`sessionId` (the analysed session's id");
  expect(prompt).toContain("naming that session's id");
  // `bug-monitor` BR-06: a defect outside Selo Ops' checkout names its project, whose dev agent gets its fix.
  expect(prompt).toContain("`fixProjectId` (only when the defect's code lies outside Selo Ops' checkout");
  // A selo bug is Selo Ops' own: the selo plugins live in its checkout, no other project named.
  expect(prompt).toContain("absent for a defect of Selo Ops or of selo, whose plugins live in Selo Ops' checkout");
  expect(prompt).not.toContain("webapp-factory");
  expect(prompt).toContain("would fix it in the project holding the defect");
  // `bug-monitor` BR-05: the four texts in French whatever the session's language, identifiers kept, the fix prompt explained.
  expect(prompt).toContain("Write `title`, `description`, `evidence` and `fixPrompt` in French, even when the session and its conversation are in English");
  expect(prompt).toContain("keep code, paths, commands and ids as they are");
  expect(prompt).toContain("what goes wrong, where, and what the fix must achieve");
  expect(prompt).not.toContain("all three in French");
};

describe("bugMonitorInstructionsOf", () => {
  it("holds the bug list's folder, an entry's keys, the rules and Selo Ops' address", () => {
    // Act
    const prompt = bugMonitorInstructionsOf(place);

    // Assert
    restatesTheRules(prompt);
    expect(prompt).toContain("Talk to the person in French");
  });
});

describe("bugEventsPromptOf", () => {
  it("opens with its French line, restates the rules, then each event oldest first", () => {
    // Act
    const { prompt, sent } = bugEventsPromptOf(place, [event(), event({ sessionId: "other", recap: null })], true);

    // Assert
    expect(sent).toBe(2);
    expect(prompt.startsWith(`${BUG_EVENTS_TITLE}\n`)).toBe(true);
    restatesTheRules(prompt);
    expect(prompt).toContain(`1. Session ${SESSION_ID} · project ledger-api · folder C:/code/ledger-api\n   Request: Ajoute un tag\n   Recap: Tag ajouté`);
    expect(prompt).toContain("2. Session other · project ledger-api · folder C:/code/ledger-api\n   Request: Ajoute un tag\n   Recap: (none)");
    // `session` BR-69, ticket #189: the language recalled last.
    expect(prompt.endsWith("\n\nAnswer the person in French.")).toBe(true);
  });

  // Review 2026-12-10 S9: a monitor whose context holds the rules gets its intro in short, the steps still whole.
  it("shortens only the intro when the monitor's context holds the rules, the steps, bug list and address kept", () => {
    // Act
    const short = bugEventsPromptOf(place, [event()], false).prompt;
    const full = bugEventsPromptOf(place, [event()], true).prompt;

    // Assert
    expect(short.startsWith(`${BUG_EVENTS_TITLE}\n\nReminder: you are Selo Ops' bug monitor`)).toBe(true);
    expect(short).toContain("as the rules of your first prompt say");
    expect(short).toContain(place.bugsDir);
    expect(short).toContain(apiUrlLineOf(place.apiUrl));
    expect(short).toContain(`1. Session ${SESSION_ID}`);
    expect(short).not.toContain("Selo Ops sends you the sessions");
    expect(short.endsWith("\n\nAnswer the person in French.")).toBe(true);
    expect(short).toContain("`fixPrompt`");
    expect(full).toContain("Selo Ops sends you the sessions");
  });

  // Ticket #147: the URL of the API that sends the events, in place of the launch's.
  it("gives the URL of the API that sends it, in place of any earlier one", () => {
    // Act
    const { prompt } = bugEventsPromptOf({ ...place, apiUrl: "http://127.0.0.1:3900" }, [event()], false);

    // Assert
    expect(prompt.startsWith(`${BUG_EVENTS_TITLE}\n`)).toBe(true);
    expect(prompt).toContain(apiUrlLineOf("http://127.0.0.1:3900"));
  });

  it("sends the oldest events that fit within 20 000 characters, the rest left for the next prompt", () => {
    // Arrange
    const events = Array.from({ length: 30 }, () => event({ request: huge("r"), recap: huge("c") }));

    // Act
    const { prompt, sent } = bugEventsPromptOf(place, events, true);

    // Assert
    expect(sent).toBeGreaterThan(0);
    expect(sent).toBeLessThan(30);
    expect(prompt.length).toBeLessThanOrEqual(EVENTS_PROMPT_MAX);
    expect(bugEventsPromptOf(place, events.slice(0, sent + 1), true).sent).toBe(sent);
  });
});

// `bug-monitor` BR-07: the monitor only watches and records; every bug's handling lies with the dev agent.
describe("a monitor that takes no request", () => {
  it("names no fix request, no hand-off and no analysis, in its first prompt and in its events'", () => {
    // Act
    const prompts = [bugMonitorInstructionsOf(place), bugEventsPromptOf(place, [event()], true).prompt, bugEventsPromptOf(place, [event()], false).prompt];

    // Assert
    for (const prompt of prompts) {
      expect(prompt).toContain("you take no request, and triage, fix, hand on or start nothing");
      expect(prompt).not.toMatch(/fix requests?/i);
      expect(prompt).not.toContain("dev-agent/work");
      expect(prompt).not.toContain("analysis requests");
      expect(prompt).not.toContain("AskUserQuestion");
    }
  });
});

// `bug-monitor` BR-03: Selo Ops' own machinery gives no event.
describe("isBugEventSession", () => {
  const plain = { isDevAgent: false, isOrchestrator: false, isResearch: false, isRecette: false, isLanding: false };

  it("takes a plain session", () => {
    expect(isBugEventSession(plain)).toBe(true);
  });

  it.each(["isDevAgent", "isOrchestrator", "isResearch", "isRecette", "isLanding"] as const)("leaves out a session with %s", (flag) => {
    expect(isBugEventSession({ ...plain, [flag]: true })).toBe(false);
  });
});

// `bug-monitor` BR-14: an idle monitor starts fresh past 150 000 tokens of context, or once a day after 04:00 local time.
describe("isFreshStartDue", () => {
  // Local times, so that the 04:00 boundary holds whatever the machine's time zone.
  const local = (day: number, hour: number, minute = 0) => new Date(2026, 10, day, hour, minute);
  const idle = { state: "turn-ended" as const, contextTokens: 80_000 };

  it("is due for an idle monitor past 150 000 tokens, whenever it started", () => {
    expect(isFreshStartDue({ ...idle, contextTokens: 150_001 }, local(19, 9), local(19, 10))).toBe(true);
    expect(isFreshStartDue({ state: "job-done", contextTokens: 320_000 }, null, local(19, 10))).toBe(true);
    expect(isFreshStartDue({ ...idle, contextTokens: 150_000 }, local(19, 9), local(19, 10))).toBe(false);
  });

  it("is due on the first tick after 04:00 for a monitor started before it, once a day", () => {
    expect(isFreshStartDue(idle, local(18, 22), local(19, 4, 1))).toBe(true);
    expect(isFreshStartDue(idle, local(18, 22), local(19, 3, 59))).toBe(false);
    expect(isFreshStartDue(idle, local(19, 4, 1), local(19, 23))).toBe(false);
    expect(isFreshStartDue(idle, local(19, 4, 1), local(20, 4))).toBe(true);
  });

  it("is never due for a monitor not idle, nor daily for one whose start Selo Ops does not know", () => {
    for (const state of ["working", "starting", "awaiting-answer", "awaiting-permission", "stopped"] as const) expect(isFreshStartDue({ state, contextTokens: 400_000 }, local(1, 0), local(19, 10))).toBe(false);
    expect(isFreshStartDue({ ...idle, contextTokens: null }, null, local(19, 10))).toBe(false);
  });

  it("holds its constants in code", () => {
    expect([FRESH_START_TOKENS, FRESH_START_HOUR]).toEqual([150_000, 4]);
  });
});

