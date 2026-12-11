import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createDiskUsageService } from "../../src/features/stats/stats.disk.js";

// stats FR-12: the folders Selo Ops takes on disk, summed per item.

const folderOf = (files: Record<string, number>) => {
  const dir = mkdtempSync(join(tmpdir(), "selo-ops-disk-"));
  for (const [name, bytes] of Object.entries(files)) {
    mkdirSync(join(dir, name, ".."), { recursive: true });
    writeFileSync(join(dir, name), Buffer.alloc(bytes));
  }
  return dir;
};

describe("disk usage", () => {
  it("sums each item's folders and gives the total of the items shown", async () => {
    // Arrange
    const attachments = folderOf({ "a.png": 100, "sub/b.txt": 50 });
    const database = folderOf({ base: 1000 });
    const wt1 = folderOf({ "x.ts": 10 });
    const wt2 = folderOf({ "y.ts": 20 });
    const apiDist = folderOf({ "server.js": 3 });
    const webDist = folderOf({ "index.html": 4 });
    const disk = createDiskUsageService({ folders: () => ({ attachments: [attachments], database: [database], worktrees: [wt1, wt2], builds: [apiDist, webDist] }) });

    // Act
    const usage = await disk.read();

    // Assert
    expect(usage.items).toEqual([
      { kind: "attachments", bytes: 150 },
      { kind: "database", bytes: 1000 },
      { kind: "worktrees", bytes: 30 },
      { kind: "builds", bytes: 7 },
    ]);
    expect(usage.totalBytes).toBe(1187);
  });

  it("keeps attachments, the database and the worktrees at zero, and leaves out another folder that holds nothing or is missing", async () => {
    // Arrange
    const empty = folderOf({});
    const missing = join(empty, "gone");
    const disk = createDiskUsageService({ folders: () => ({ attachments: [missing], database: [empty], worktrees: [], builds: [missing], installers: [empty], local: [missing] }) });

    // Act
    const usage = await disk.read();

    // Assert
    expect(usage.items).toEqual([
      { kind: "attachments", bytes: 0 },
      { kind: "database", bytes: 0 },
      { kind: "worktrees", bytes: 0 },
    ]);
    expect(usage.totalBytes).toBe(0);
  });

  it("counts a folder named twice once", async () => {
    // Arrange
    const wt = folderOf({ "x.ts": 10 });
    const disk = createDiskUsageService({ folders: () => ({ worktrees: [wt.toUpperCase(), wt, `${wt.replace(/\\/g, "/")}/`] }) });

    // Act
    const usage = await disk.read();

    // Assert
    expect(usage.items).toEqual([{ kind: "worktrees", bytes: 10 }]);
  });

  it("leaves out a worktree that holds another item's folder, as a dev API run from it", async () => {
    // Arrange
    const ownCheckout = folderOf({ "api/dist/server.js": 3, "src.ts": 10 });
    const other = folderOf({ "x.ts": 20 });
    const disk = createDiskUsageService({ folders: () => ({ worktrees: [ownCheckout, other], builds: [join(ownCheckout, "api", "dist")] }) });

    // Act
    const usage = await disk.read();

    // Assert
    expect(usage.items).toEqual([
      { kind: "worktrees", bytes: 20 },
      { kind: "builds", bytes: 3 },
    ]);
  });

  it("shares one walk between the reads made while it runs, and walks again after", async () => {
    // Arrange
    const db = folderOf({ base: 5 });
    let walks = 0;
    const disk = createDiskUsageService({ folders: () => (walks++, { database: [db] }) });

    // Act
    const [first, second] = await Promise.all([disk.read(), disk.read()]);
    await disk.read();

    // Assert
    expect(first).toBe(second);
    expect(walks).toBe(2);
  });

  it("sizes a tree wider than the parallel fs calls allowed", async () => {
    // Arrange
    const files: Record<string, number> = {};
    for (let i = 0; i < 100; i++) files[`d${i % 10}/f${i}.txt`] = 1;
    const wide = folderOf(files);
    const disk = createDiskUsageService({ folders: () => ({ database: [wide] }) });

    // Act
    const usage = await disk.read();

    // Assert
    expect(usage.totalBytes).toBe(100);
  });
});
