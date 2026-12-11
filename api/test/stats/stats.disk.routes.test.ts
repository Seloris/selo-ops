import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { diskUsageResponseSchema } from "../../src/features/stats/stats.schema.js";
import { buildExportSheet, buildProjectFile } from "../factories.js";
import { createTestContext } from "../setup.js";

// stats FR-12: the attachments and the worktrees of the projects listed, read on demand.

const slash = (path: string) => path.replace(/\\/g, "/");

describe("GET /v1/stats/disk", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  it("gives the attachments' and the listed worktrees' sizes and their total", async () => {
    // Arrange
    // reset() removes the folder; the service makes it on the first upload.
    mkdirSync(ctx.attachmentsDir, { recursive: true });
    writeFileSync(join(ctx.attachmentsDir, "shot.png"), Buffer.alloc(300));
    const root = slash(ctx.code.repo("ledger-api"));
    const worktree = ctx.code.worktree(root, "ledger-api-wt", "claude/tags");
    writeFileSync(join(worktree, "big.bin"), Buffer.alloc(2000));
    writeFileSync(join(root, "base.bin"), Buffer.alloc(5000));
    ctx.seed.project(buildProjectFile({ root, baseBranch: "main", sheets: [buildExportSheet()] }));
    ctx.seed.project(buildProjectFile({ root: slash(worktree), repo: `${root}/.git`, branch: "claude/tags", sheets: [buildExportSheet()] }));

    // Act
    const res = await request(ctx.app).get("/v1/stats/disk");

    // Assert
    expect(res.status).toBe(200);
    const usage = diskUsageResponseSchema.parse(res.body);
    const worktreeBytes = usage.items.find((i) => i.kind === "worktrees")?.bytes ?? 0;
    // The worktree's own `.git` file counts with it; the base checkout never does.
    expect(worktreeBytes).toBeGreaterThanOrEqual(2000);
    expect(worktreeBytes).toBeLessThan(5000);
    expect(usage.items.find((i) => i.kind === "attachments")).toEqual({ kind: "attachments", bytes: 300 });
    expect(usage.totalBytes).toBe(usage.items.reduce((sum, i) => sum + i.bytes, 0));
  });

  it("gives zero worktrees when no project is listed", async () => {
    // Act
    const res = await request(ctx.app).get("/v1/stats/disk");

    // Assert
    expect(res.status).toBe(200);
    expect(diskUsageResponseSchema.parse(res.body).items).toContainEqual({ kind: "worktrees", bytes: 0 });
  });
});
