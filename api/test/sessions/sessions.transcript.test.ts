import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTranscriptStartReader } from "../../src/features/sessions/sessions.transcript.js";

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
