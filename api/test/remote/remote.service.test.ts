import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createRemoteService } from "../../src/features/remote/remote.service.js";

// `session` BR-32: Selo Ops turns the phone mode on when it starts and finds no setting, never over one already there;
// `settings` BR-06: a delay saved before is replaced by the hook's longest wait.

describe("createRemoteService().prepare", () => {
  const clock = { now: () => new Date("2026-01-01T00:00:00.000Z") };
  let opsDir: string;

  beforeEach(() => {
    opsDir = join(mkdtempSync(join(tmpdir(), "remote-")), "selo");
  });

  afterEach(() => {
    rmSync(join(opsDir, ".."), { recursive: true, force: true });
  });

  const file = () => join(opsDir, "remote.json");

  it("writes the phone mode on when the file is absent, the folder created, no temp file left", () => {
    // Act
    createRemoteService({ opsDir, clock }).prepare();

    // Assert
    expect(JSON.parse(readFileSync(file(), "utf8"))).toEqual({ schemaVersion: 1, phone: true, at: "2026-01-01T00:00:00.000Z", waitSeconds: 86370 });
    expect(readdirSync(opsDir)).toEqual(["remote.json"]);
  });

  it("leaves a phone mode turned off with the wait of 86370 s as it is", () => {
    // Arrange
    const off = JSON.stringify({ schemaVersion: 1, phone: false, at: "2025-12-31T00:00:00.000Z", waitSeconds: 86370 });
    createRemoteService({ opsDir, clock }).save({ phone: false });
    writeFileSync(file(), off);

    // Act
    createRemoteService({ opsDir, clock }).prepare();

    // Assert
    expect(readFileSync(file(), "utf8")).toBe(off);
  });

  it.each([
    ["a delay saved before", { waitSeconds: 60 }],
    ["the former longest wait of selo-feed 3.7", { waitSeconds: 570 }],
    ["no delay", {}],
  ])("rewrites a file with %s to the wait of 86370 s, its phone mode and when it was set kept", (_case, delay) => {
    // Arrange
    createRemoteService({ opsDir, clock }).save({ phone: false });
    writeFileSync(file(), JSON.stringify({ schemaVersion: 1, phone: false, at: "2025-12-31T00:00:00.000Z", ...delay }));

    // Act
    createRemoteService({ opsDir, clock }).prepare();

    // Assert
    expect(JSON.parse(readFileSync(file(), "utf8"))).toEqual({ schemaVersion: 1, phone: false, at: "2025-12-31T00:00:00.000Z", waitSeconds: 86370 });
  });

  it("leaves an unreadable file as it is", () => {
    // Arrange
    createRemoteService({ opsDir, clock }).save({ phone: false });
    writeFileSync(file(), "{ not json");

    // Act
    createRemoteService({ opsDir, clock }).prepare();

    // Assert
    expect(readFileSync(file(), "utf8")).toBe("{ not json");
  });
});
