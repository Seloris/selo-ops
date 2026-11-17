import { describe, expect, it } from "vitest";
import { PROMPT_MAX, workerPromptOf, type WorkerEvent } from "../../src/features/workers/workers.prompt.js";

// `worker` BR-03 to BR-05, BR-08: the prompt restates the worker's purpose and its log with every batch.

const PLACE = { folder: "C:/WS/selo-ops", projectId: "C--WS-selo-ops", apiUrl: "http://127.0.0.1:3000", logFile: "C:/WS/selo-ops/.claude/local/worker-proposals.md" };
const event = (overrides: Partial<WorkerEvent> = {}): WorkerEvent => ({
  sessionId: "00000000-0000-4000-8000-000000000001",
  project: "ledger-api",
  folder: "C:/code/ledger-api",
  state: "job-done",
  request: "Add the due date",
  transcript: "C:/claude/projects/x/1.jsonl",
  exportFile: "C:/claude/selo/sessions/1.json",
  ...overrides,
});

describe("workerPromptOf", () => {
  it("gives the purpose, the log, the question, the launch and each event with its transcript and export file", () => {
    // Act
    const { prompt, sent } = workerPromptOf(PLACE, [event(), event({ sessionId: "s-2", state: "stopped", request: null, transcript: null, exportFile: null })]);

    // Assert
    expect(sent).toBe(2);
    expect(prompt).toContain("You are the « Vérificateur », the worker of Selo Ops");
    expect(prompt).toContain(PLACE.logFile);
    expect(prompt).toContain("Never propose again a fix it marks « lancée » or « refusée »");
    expect(prompt).toContain("« Lesquelles lancer ? »");
    expect(prompt).toContain("POST http://127.0.0.1:3000/v1/projects/C--WS-selo-ops/sessions");
    expect(prompt).toContain('"command":"/selo-flow:pilot {proposal} --autonomous"');
    // `session` BR-38: the worker names itself as each sub-session's parent.
    expect(prompt).toContain('"parentSessionId":"$CLAUDE_CODE_SESSION_ID"');
    expect(prompt).toContain("1. Session 00000000-0000-4000-8000-000000000001 · project ledger-api · folder C:/code/ledger-api · state « Job done »");
    expect(prompt).toContain("Transcript: C:/claude/projects/x/1.jsonl · Export file: C:/claude/selo/sessions/1.json");
    expect(prompt).toContain("2. Session s-2 · project ledger-api · folder C:/code/ledger-api · state « Arrêtée »");
    expect(prompt).toContain("Request: (none readable)");
    expect(prompt.startsWith("-")).toBe(false);
  });

  it("puts a request on one line and cuts it to 300 characters", () => {
    // Act
    const { prompt } = workerPromptOf(PLACE, [event({ request: `line one\nline two ${"x".repeat(400)}` })]);

    // Assert
    const line = prompt.split("\n").find((l) => l.includes("Request:"))!;
    expect(line).toContain("line one line two");
    expect(line.trim().length).toBe("Request: ".length + 300);
  });

  it("sends only the events that fit under the limit, the rest left for the next batch", () => {
    // Act
    const events = Array.from({ length: 200 }, (_, i) => event({ sessionId: `s-${String(i)}`, request: "y".repeat(300) }));
    const { prompt, sent } = workerPromptOf(PLACE, events);

    // Assert
    expect(sent).toBeGreaterThan(0);
    expect(sent).toBeLessThan(200);
    expect(prompt.length).toBeLessThanOrEqual(PROMPT_MAX);
  });
});
