import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTranscriptStartReader, createWorkedTimeReader } from "../../src/features/sessions/sessions.transcript.js";

const AT = "2026-11-20T12:00:00.000Z";
const DATED = `${JSON.stringify({ type: "user", timestamp: AT })}\n`;

describe("transcript start reader (`session` BR-15)", () => {
  let dir: string;
  let path: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "selo-ops-transcript-"));
    path = join(dir, "s-1.jsonl");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("never reads a full head with no date again", () => {
    // Arrange: a first line longer than the head
    writeFileSync(path, `${JSON.stringify({ type: "snapshot", data: "x".repeat(20_000) })}\n${DATED}`);
    const startOf = createTranscriptStartReader();
    const first = startOf(path);

    // Act: a date another read of the head would see
    writeFileSync(path, DATED);

    // Assert
    expect(first).toBeNull();
    expect(startOf(path)).toBeNull();
  });

  it("reads a short head with no date again until it gives one", () => {
    // Arrange
    writeFileSync(path, `${JSON.stringify({ type: "mode" })}\n`);
    const startOf = createTranscriptStartReader();
    const first = startOf(path);

    // Act
    writeFileSync(path, DATED);

    // Assert
    expect(first).toBeNull();
    expect(startOf(path)).toBe(Date.parse(AT));
  });

  it("reads a missing transcript again once it exists", () => {
    // Arrange
    const startOf = createTranscriptStartReader();
    const first = startOf(path);

    // Act
    writeFileSync(path, DATED);

    // Assert
    expect(first).toBeNull();
    expect(startOf(path)).toBe(Date.parse(AT));
  });
});

describe("worked time reader (`session` BR-103)", () => {
  let dir: string;
  let path: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "selo-ops-worked-"));
    path = join(dir, "s-1.jsonl");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const START = Date.parse(AT);
  // Each line at so many seconds after the first.
  const at = (s: number) => new Date(START + s * 1000).toISOString();
  const prompt = (s: number, extra: Record<string, unknown> = {}) => ({ type: "user", timestamp: at(s), message: { role: "user", content: "Go on" }, ...extra });
  const reply = (s: number, ...content: unknown[]) => ({ type: "assistant", timestamp: at(s), message: { role: "assistant", content } });
  const use = (id: string, name: string) => ({ type: "tool_use", id, name, input: {} });
  const result = (s: number, id: string) => ({ type: "user", timestamp: at(s), message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: "ok" }] } });
  const interrupt = (s: number) => ({ type: "user", timestamp: at(s), message: { role: "user", content: [{ type: "text", text: "[Request interrupted by user]" }] } });
  const turnEnd = (s: number, subtype = "turn_duration") => ({ type: "system", subtype, timestamp: at(s) });
  const text = (...lines: unknown[]) => lines.map((l) => `${JSON.stringify(l)}\n`).join("");
  const read = (...lines: unknown[]) => {
    writeFileSync(path, text(...lines));
    return createWorkedTimeReader()(path);
  };

  it("sums the turns, the time before each prompt left out", () => {
    expect(read(prompt(0), reply(30), result(50, "a"), reply(60), turnEnd(61), prompt(1000), reply(1020), turnEnd(1021))).toEqual({ ms: 80_000, since: null });
  });

  it.each([
    ["a message of another session", { isMeta: true, origin: { kind: "peer" } }],
    ["a background task's notification", { origin: { kind: "task-notification" } }],
  ])("leaves out the time before %s", (_case, extra) => {
    expect(read(prompt(0), reply(10), prompt(500, extra), reply(505))).toMatchObject({ ms: 15_000 });
  });

  it("leaves out the pause of a turn that ended with no end written, its process killed", () => {
    expect(read(prompt(0), reply(10, use("a", "Bash")), prompt(9000), reply(9005))).toEqual({ ms: 15_000, since: START + 9_005_000 });
  });

  it("counts until an interruption, then stops until the next prompt", () => {
    expect(read(prompt(0), reply(10), interrupt(25))).toEqual({ ms: 25_000, since: null });
    expect(read(prompt(0), reply(10), interrupt(25), prompt(800), reply(803))).toMatchObject({ ms: 28_000 });
  });

  it("leaves out the person's answer to a question asked in the turn", () => {
    expect(read(prompt(0), reply(10, use("q", "AskUserQuestion")), result(7000, "q"), reply(7004))).toMatchObject({ ms: 14_000 });
  });

  it("stands still while a question waits, and goes on after a prompt typed instead of its answer", () => {
    const asked = [prompt(0), reply(10, use("q", "AskUserQuestion"))];
    expect(read(...asked)).toEqual({ ms: 10_000, since: null });
    expect(read(...asked, prompt(900))).toEqual({ ms: 10_000, since: START + 900_000 });
  });

  it("leaves out the time a yield waits, its call open or ended", () => {
    const yielded = [prompt(0), reply(10, use("y", "Yield"))];
    expect(read(...yielded)).toEqual({ ms: 10_000, since: null });
    expect(read(...yielded, result(900, "y"), prompt(900, { origin: { kind: "task-notification" } }), reply(905))).toEqual({ ms: 15_000, since: START + 905_000 });
  });

  it.each([
    ["a background task's notification", { origin: { kind: "task-notification" } }],
    ["a message of another session", { isMeta: true, origin: { kind: "peer" } }],
  ])("still leaves out a question's wait when %s comes meanwhile", (_case, extra) => {
    const asked = [prompt(0), reply(10, use("q", "AskUserQuestion")), prompt(300, extra)];
    expect(read(...asked)).toEqual({ ms: 10_000, since: null });
    expect(read(...asked, result(7000, "q"), reply(7004))).toMatchObject({ ms: 14_000 });
  });

  it("leaves out the pause before the line a resume writes for a killed turn, and stands still after it", () => {
    const synthetic = { ...reply(3600), message: { role: "assistant", model: "<synthetic>", content: [{ type: "text", text: "No response requested." }] } };
    expect(read(prompt(0), reply(10), synthetic)).toEqual({ ms: 10_000, since: null });
    expect(read(prompt(0), reply(10), synthetic, prompt(3700), reply(3705))).toMatchObject({ ms: 15_000 });
  });

  it("leaves out the pause before the result a resume writes for the call of a killed process, not a tool's own error", () => {
    const ended = (content: string) => ({ type: "user", timestamp: at(1300), message: { role: "user", content: [{ type: "tool_result", tool_use_id: "a", is_error: true, content }] } });
    const called = [prompt(0), reply(10, use("a", "Bash"))];
    expect(read(...called, ended("[Tool call interrupted: the session ended before this call's result was recorded, so its outcome is unknown.]"))).toEqual({ ms: 10_000, since: null });
    expect(read(...called, ended("Exit code 1"))).toEqual({ ms: 1_300_000, since: START + 1_300_000 });
  });

  it("counts a compaction inside a turn, not one asked for between two turns", () => {
    const compacted = prompt(100, { isCompactSummary: true });
    expect(read(prompt(0), reply(10), compacted, reply(105))).toMatchObject({ ms: 105_000 });
    expect(read(prompt(0), reply(10), turnEnd(11), compacted)).toEqual({ ms: 10_000, since: null });
  });

  it("leaves out the wait of a permission answered through the hook, not the tool it allows", () => {
    const decision = { type: "attachment", timestamp: at(600), attachment: { type: "hook_permission_decision", decision: "allow", toolUseID: "a", hookEvent: "PermissionRequest" } };
    expect(read(prompt(0), reply(10, use("a", "Bash")), decision, result(640, "a"))).toMatchObject({ ms: 50_000 });
  });

  it("runs since the last line of a turn under way, not once its end is written", () => {
    expect(read(prompt(0), reply(10))).toEqual({ ms: 10_000, since: START + 10_000 });
    expect(read(prompt(0), reply(10), turnEnd(11, "stop_hook_summary"))).toEqual({ ms: 10_000, since: null });
  });

  it("skips a subagent's lines, the lines with no date and a line older than the last", () => {
    expect(read(prompt(0), reply(10), { ...reply(500), isSidechain: true }, { type: "assistant", message: { content: [] } }, reply(4), reply(20))).toMatchObject({ ms: 20_000 });
  });

  it("goes on from where it stopped, a line half written waiting for its end", () => {
    // Arrange
    const workedOf = createWorkedTimeReader();
    writeFileSync(path, text(prompt(0), reply(10)));
    const first = workedOf(path);
    const next = text(reply(30));

    // Act
    appendFileSync(path, next.slice(0, 20));
    const half = workedOf(path);
    appendFileSync(path, next.slice(20));

    // Assert
    expect(first).toMatchObject({ ms: 10_000 });
    expect(half).toMatchObject({ ms: 10_000 });
    expect(workedOf(path)).toMatchObject({ ms: 30_000 });
    expect(workedOf(path)).toMatchObject({ ms: 30_000 });
  });

  it("reads a transcript replaced by a shorter one again from its start", () => {
    // Arrange
    const workedOf = createWorkedTimeReader();
    writeFileSync(path, text(prompt(0), reply(10), reply(40)));
    workedOf(path);

    // Act
    writeFileSync(path, text(prompt(0), reply(5)));

    // Assert
    expect(workedOf(path)).toMatchObject({ ms: 5_000 });
  });

  it("reads past a line longer than a read", () => {
    expect(read(prompt(0), { type: "attachment", attachment: { type: "prompt_snapshot", text: "é".repeat(5 * 1024 * 1024) } }, reply(10))).toMatchObject({ ms: 10_000 });
  });

  it("gives none for a missing transcript or one with no dated line", () => {
    expect(createWorkedTimeReader()(path)).toBeNull();
    expect(read({ type: "mode" })).toBeNull();
  });
});
