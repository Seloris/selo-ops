import { describe, expect, it } from "vitest";
import { FIRST_PROMPT_MAX } from "../../src/features/launches/launches.prompt.js";
import { BUG_EVENTS_TITLE, bugAnalysisPromptOf, bugAnalysisRequestOf, bugEventsPromptOf, bugMonitorInstructionsOf, type BugEvent } from "../../src/features/sessions/sessions.bugmonitor.js";
import { EVENTS_PROMPT_MAX } from "../../src/features/sessions/sessions.orchestrators.js";

// `bug-monitor` BR-01, BR-04 to BR-06: the monitor's first prompt and the prompt of its events, both restating the bug
// list's folder, an entry's keys, the rules and where to read a session.

const place = { bugsDir: "C:/code/selo-ops/.claude/local/bugs", apiUrl: "http://127.0.0.1:3000", root: "C:\\code\\selo-ops" };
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
  expect(prompt).toContain("{YYYYMMDD-HHmmss}-{n}");
  expect(prompt).toContain("is not added again");
  expect(prompt).toContain("fix nothing yourself, start no session but the fixes Selo Ops sends you, commit nothing");
  expect(prompt).toContain("\"open\" or \"launched\" is not added again");
  // `bug-monitor` BR-05: Selo Ops' and selo's bugs only, the analysed session's id kept for the fix.
  expect(prompt).toContain("Look for functional bugs of Selo Ops or selo only, whatever the session's project");
  // A session of another project is watched for Selo Ops' and selo's failures only, never for its own application's defects.
  expect(prompt).toContain("Never a defect of another project's own application (its features, pages, data, tests or build)");
  expect(prompt).toContain("even one the session met and left unfixed, or one the person's text points to");
  // A session of Selo Ops' own project keeps its Selo Ops defects in scope: the ban names other projects only.
  expect(prompt).toContain("a session of a project other than Selo Ops and selo is yours only for what Selo Ops or selo did wrong while it ran");
  expect(prompt).toContain("Before adding an entry, check that its fix lies in Selo Ops' checkout or in selo, never in another project's code");
  expect(prompt).not.toContain("session's own project");
  expect(prompt).toContain("`sessionId` (the analysed session's id");
  expect(prompt).toContain("naming that session's id");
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
    const { prompt, sent } = bugEventsPromptOf(place, [event(), event({ sessionId: "other", recap: null })]);

    // Assert
    expect(sent).toBe(2);
    expect(prompt.startsWith(`${BUG_EVENTS_TITLE}\n`)).toBe(true);
    restatesTheRules(prompt);
    expect(prompt).toContain(`1. Session ${SESSION_ID} · project ledger-api · folder C:/code/ledger-api\n   Request: Ajoute un tag\n   Recap: Tag ajouté`);
    expect(prompt).toContain("2. Session other · project ledger-api · folder C:/code/ledger-api\n   Request: Ajoute un tag\n   Recap: (none)");
  });

  it("sends the oldest events that fit within 20 000 characters, the rest left for the next prompt", () => {
    // Arrange
    const events = Array.from({ length: 30 }, () => event({ request: huge("r"), recap: huge("c") }));

    // Act
    const { prompt, sent } = bugEventsPromptOf(place, events);

    // Assert
    expect(sent).toBeGreaterThan(0);
    expect(sent).toBeLessThan(30);
    expect(prompt.length).toBeLessThanOrEqual(EVENTS_PROMPT_MAX);
    expect(bugEventsPromptOf(place, events.slice(0, sent + 1)).sent).toBe(sent);
  });
});

describe("the fix requests of a sent bug", () => {
  const fix = (bugId: string) => ({ kind: "fix" as const, bugId, file: `${place.bugsDir}/${bugId}.json` });

  it("gives the monitor the launch call naming itself as the parent, in Selo Ops' checkout, with the session to read", () => {
    // Act
    const prompt = bugMonitorInstructionsOf(place);

    // Assert
    expect(prompt).toContain(`POST ${place.apiUrl}/v1/projects/{project id}/sessions`);
    expect(prompt).toContain('"parentSessionId":"$CLAUDE_CODE_SESSION_ID"');
    expect(prompt).toContain("/selo-flow:pilot {fixPrompt} Read the session {sessionId} it was found in through Selo Ops (its entry and its conversation), reproduce the bug first, then fix it. --worktree --questions none");
    expect(prompt).toContain('"isAutoMode":true');
    expect(prompt).toContain('"folder":"C:/code/selo-ops"');
    expect(prompt).toContain("whose `root` is C:/code/selo-ops");
    expect(prompt).not.toContain("project.folder");
  });

  it("lists the session events, then the fix requests under their own heading, under the same title", () => {
    // Act
    const { prompt, sent } = bugEventsPromptOf(place, [event(), fix("20261117-101500-1"), event({ sessionId: "other" })]);

    // Assert
    expect(sent).toBe(3);
    expect(prompt.startsWith(`${BUG_EVENTS_TITLE}\n`)).toBe(true);
    const events = prompt.indexOf("Events, oldest first:");
    const fixes = prompt.indexOf("Fix requests, oldest first:");
    expect(events).toBeGreaterThan(0);
    expect(fixes).toBeGreaterThan(events);
    expect(prompt).toContain("2. Session other · project ledger-api");
    expect(prompt.slice(fixes)).toContain(`1. Bug 20261117-101500-1 · file ${place.bugsDir}/20261117-101500-1.json`);
  });

  it("has no events heading when only fix requests are queued", () => {
    // Act
    const { prompt, sent } = bugEventsPromptOf(place, [fix("20261117-101500-1")]);

    // Assert
    expect(sent).toBe(1);
    expect(prompt).not.toContain("Events, oldest first:");
    expect(prompt).toContain("Fix requests, oldest first:");
  });

  it("sends only a prefix of the queue when the bound cuts it", () => {
    // Arrange
    const events = [...Array.from({ length: 30 }, () => event({ request: huge("r"), recap: huge("c") })), fix("20261117-101500-1")];

    // Act
    const { prompt, sent } = bugEventsPromptOf(place, events);

    // Assert
    expect(sent).toBeLessThan(30);
    expect(prompt).not.toContain("Fix requests");
  });
});

describe("the analysis session (`bug-monitor` BR-08)", () => {
  const request = bugAnalysisRequestOf({ id: SESSION_ID, name: null, request: "Ajoute un tag" });

  it("is named by the session's name, else its request", () => {
    // Act, Assert
    expect(request).toBe(`Retour bug sur la session ${SESSION_ID} (« Ajoute un tag ») :`);
    expect(bugAnalysisRequestOf({ id: SESSION_ID, name: "Tags", request: "Ajoute un tag" })).toBe(`Retour bug sur la session ${SESSION_ID} (« Tags ») :`);
  });

  it("opens with the request and the person's text, then the session as read and the monitor's steps, starting no session", () => {
    // Act
    const prompt = bugAnalysisPromptOf(place, request, "Le bouton reste gris", event());

    // Assert
    expect(prompt.startsWith(`${request}\nLe bouton reste gris\n\n`)).toBe(true);
    expect(prompt).toContain(`1. Session ${SESSION_ID} · project ledger-api · folder C:/code/ledger-api\n   Request: Ajoute un tag\n   Recap: Tag ajouté`);
    expect(prompt).toContain("their text above, when there is one, is your lead");
    expect(prompt).toContain("fix nothing yourself, start no session but the fixes the person accepts (step 6), commit nothing");
    expect(prompt).not.toContain("fix requests");
    expect(prompt).toContain("Look for functional bugs of Selo Ops or selo only, whatever the session's project");
    expect(prompt).toContain("Never a defect of another project's own application");
    // The person's lead never widens the scope: a retour on the project's own app adds no entry, and the person is told.
    expect(prompt).toContain("when it points only to a defect of another project's own application, not of Selo Ops or selo, add no entry and tell them so");
    expect(prompt).toContain(`${place.bugsDir}/{id}.json`);
  });

  it("proposes a fastlane fix of each simple bug through the question tool, started on yes under the monitor", () => {
    // Act
    const prompt = bugAnalysisPromptOf(place, request, "", event());

    // Assert
    expect(prompt).toContain("judged simple: its fix on one page or one component, adding no page, entity nor business rule");
    expect(prompt).toContain("through the AskUserQuestion tool, never in your text alone");
    expect(prompt).toContain("A bug not simple gets no question");
    expect(prompt).toContain(`POST ${place.apiUrl}/v1/projects/{project id}/sessions`);
    expect(prompt).toContain('"folder":"C:/code/selo-ops"');
    expect(prompt).toContain("--fastlane --worktree --questions none");
    expect(prompt).toContain('"isAutoMode":true,"bugId":"{bug id}","parentSessionId":"{monitor id}"');
    expect(prompt).toContain("{monitor id}: the `parentId` of your own session's entry");
    expect(prompt).toContain("when it is null or your entry is missing, start nothing");
    // A fix prompt keeps code as it is: its backticks never reach a shell's double quotes.
    expect(prompt).toContain("--data-binary @- <<'EOF', the body as plain JSON");
    expect(prompt).toContain("so that the shell expands nothing of it and Selo Ops lists the session under {monitor id}");
    expect(prompt).not.toContain("never type that id yourself");
  });

  it("stays within the first prompt's size whatever the session's fields", () => {
    // Act
    const prompt = bugAnalysisPromptOf(place, bugAnalysisRequestOf({ id: huge("i"), name: huge("n"), request: "" }), "x".repeat(2000), event({ request: huge("r"), recap: huge("c"), project: huge("p"), folder: huge("f") }));

    // Assert
    expect(prompt.length).toBeLessThanOrEqual(FIRST_PROMPT_MAX);
  });

  it("is no longer announced to the monitor", () => {
    // Act, Assert
    expect(bugMonitorInstructionsOf(place)).not.toContain("analysis requests");
  });
});

