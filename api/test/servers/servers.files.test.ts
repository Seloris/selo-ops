import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createChangedFiles, tailLog } from "../../src/features/servers/servers.files.js";

describe("tailLog", () => {
  it("gives the latest lines, the rotated file's last ones first while the log is short", () => {
    // Arrange
    const dir = mkdtempSync(join(tmpdir(), "selo-ops-log-"));
    const log = join(dir, "api.dev.log");
    writeFileSync(`${log}.1`, "a\nb\nc\n");
    writeFileSync(log, "d\ne\n");

    // Act
    const three = tailLog(log, 3);
    const all = tailLog(log);

    // Assert
    expect(three).toEqual(["c", "d", "e"]);
    expect(all).toEqual(["a", "b", "c", "d", "e"]);
    expect(tailLog(join(dir, "missing.log"))).toEqual([]);
  });
});

describe("changedFiles", () => {
  it("counts the tracked files of the component changed since it started, build output and dependencies left out", async () => {
    // Arrange
    const root = mkdtempSync(join(tmpdir(), "selo-ops-changes-"));
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: "ignore" });
    git("init", "-q");
    const files = ["api/src/a.ts", "api/src/b.ts", "api/node_modules/x.js", "api/dist/y.js", "api/bin/z.dll", "api/obj/w.json", "web/c.ts"];
    for (const f of files) {
      mkdirSync(join(root, f, ".."), { recursive: true });
      writeFileSync(join(root, f), f);
    }
    git("add", "-f", ...files);
    const old = new Date("2026-01-01T00:00:00.000Z");
    utimesSync(join(root, "api/src/b.ts"), old, old);
    const changedFiles = createChangedFiles();

    // Act
    const changes = await changedFiles(root, "api", Date.parse("2026-06-01T00:00:00.000Z"));
    const none = await changedFiles(root, "api", Date.now() + 60_000);

    // Assert
    expect(changes?.count).toBe(1);
    expect(none).toBeNull();
  });

  it("reads no change where git cannot list the files", async () => {
    // Act
    const changes = await createChangedFiles()(mkdtempSync(join(tmpdir(), "selo-ops-nogit-")), "api", 0);

    // Assert
    expect(changes).toBeNull();
  });
});
