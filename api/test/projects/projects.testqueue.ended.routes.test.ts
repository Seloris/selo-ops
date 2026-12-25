import { rmSync } from "node:fs";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanupPreviewSchema } from "../../src/features/projects/projects.schema.js";
import type { ExportRun } from "../../src/features/sessions/sessions.export.js";
import { sessionsListSchema } from "../../src/features/sessions/sessions.schema.js";
import { buildRun, buildSessionFile } from "../factories.js";
import { ctx, entryOf, git, id, landing, pathOf, root, session, take, tick, ticket, ticketNow, useTestQueue, work } from "./projects.testqueue.fixture.js";

// `session` BR-117: a session whose process ended, open for its work alone, holds nothing up, whatever state its run had.

describe("an ended session kept open for its work", { timeout: 90_000 }, () => {
  useTestQueue();
  afterEach(() => vi.restoreAllMocks());

  const listed = async (sessionId: string) => sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body).sessions.find((s) => s.id === sessionId);
  // Ended at the test's own time.
  const ends = (name: string, phase: ExportRun["phase"], folder = pathOf(name), commits: { sha: string; subject: string }[] = []) => {
    const current = buildRun({ id: `run-${name}`, phase, commits });
    ctx.seed.session(buildSessionFile({ sessionId: `s-${name}`, root: folder, repo: `${root}/.git`, status: "ended", writtenAt: ctx.clock.now().toISOString(), current, runs: [current] }));
  };
  const move = (status: string, action: string) => request(ctx.app).post(`/v1/projects/${id}/tickets/4/move`).send({ status, action });
  const shaOf = (ref: string) => git(root, "rev-parse", "--short", ref);

  describe.each(["turn-ended", "awaiting-answer", "awaiting-commit", "working"] as const)("on « %s »", (phase) => {
    it("lets its worktree be freed for the test", async () => {
      // Arrange
      await work("tags");
      ticket("tags");
      ends("tags", phase);

      // Act
      await tick();

      // Assert
      expect((await entryOf("tags"))?.freedAt).not.toBeNull();
      expect(await listed("s-tags")).toMatchObject({ isClosed: false });
    });

    it("lets « Tester » take its own branch, and another one from the main checkout it ended in", async () => {
      // Arrange
      await work("tags");
      ends("tags", phase);
      ticket("free");
      ends("free", phase, root);
      expect(await listed("s-free")).toMatchObject({ isClosed: false });

      // Act, Assert
      expect((await take("tags")).branch).toBe("wt-tags");
    });

    it.each([["archived", "stop", "archived"], ["accepted", "stop", "accepted"], ["done", "deliver", "done"]])("lets its ticket go to « %s »", async (status, action, reads) => {
      // Arrange
      ticket("tags");
      ends("tags", phase, root);
      expect(await listed("s-tags")).toMatchObject({ isClosed: false });

      // Act
      await move(status, action).expect(200);

      // Assert
      expect((await ticketNow())?.status ?? "archived").toBe(reads);
      expect(await listed("s-tags")).toMatchObject({ isClosed: true });
    });
  });

  it("lets the next session of its worktree take its ticket", async () => {
    // Arrange
    git(root, "worktree", "add", "-q", "-b", "wt-tags", pathOf("tags"), "main");
    ticket("tags");
    ends("tags", "turn-ended");
    expect(await listed("s-tags")).toMatchObject({ isClosed: false });
    const current = buildRun({ phase: "working", since: "2026-11-23T09:59:30.000Z" });

    // Act
    ctx.seed.session(buildSessionFile({ sessionId: "s-next", root: pathOf("tags"), repo: `${root}/.git`, writtenAt: ctx.clock.now().toISOString(), current, runs: [current] }));

    // Assert
    expect((await ticketNow()).sessionId).toBe("s-next");
  });

  it("reads « Tour terminé » as soon as it ended mid-turn", async () => {
    // Arrange
    ticket("tags");

    // Act
    ends("tags", "working", root);

    // Assert
    expect(await listed("s-tags")).toMatchObject({ state: "turn-ended", isClosed: false });
  });

  it("keeps the session of a second work open once that one left the queue unmerged, the first one landed", async () => {
    // Arrange
    await work("tags");
    ticket("tags", { landed: { sha: "abcdef1", at: "2026-11-23T09:00:00.000Z" } });
    await listed("s-tags");
    landing("land", "tags", "--yes");
    expect(await listed("s-tags")).toBeDefined();
    await work("colours", undefined, { isKnown: false });
    const commits = [{ sha: shaOf("wt-colours"), subject: "feat(home): colours" }];
    ends("tags", "job-done", pathOf("colours"), commits);
    const waiting = await listed("s-tags");

    // Act
    rmSync(join(root, ".git/selo/landings/colours.json"));

    // Assert
    expect(waiting).toMatchObject({ isClosed: false });
    expect(await listed("s-tags")).toMatchObject({ isClosed: false });
    ctx.clock.set("2026-11-23T10:01:00.000Z");
    expect(await listed("s-tags")).toMatchObject({ isClosed: false });
  });

  it("closes the session of a work taken out of the queue while the person's mark « Livré » without a merge stands", async () => {
    // Arrange
    await work("tags");
    ends("tags", "job-done");
    ticket("tags");
    await listed("s-tags");
    rmSync(join(root, ".git/selo/landings/tags.json"));
    expect(await listed("s-tags")).toMatchObject({ isClosed: false });

    // Act, Assert
    ticket("tags", { deliveredAt: "2026-11-23T09:59:30.000Z" });
    expect(await listed("s-tags")).toMatchObject({ isClosed: true });
    ticket("tags");
    expect(await listed("s-tags")).toMatchObject({ isClosed: false });
  });

  it("keeps no worktree from the cleanup", async () => {
    // Arrange
    git(root, "worktree", "add", "-q", "-b", "wt-tags", pathOf("tags"), "main");
    ticket("tags");
    const skips = async () => cleanupPreviewSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/worktrees/cleanup`).expect(200)).body).worktrees.map((w) => w.skip);
    await session("s-tags", pathOf("tags"), "turn-ended");
    const live = await skips();

    // Act
    ends("tags", "turn-ended");

    // Assert
    expect(live).toEqual(["live_session"]);
    expect(await listed("s-tags")).toMatchObject({ isClosed: false });
    expect(await skips()).toEqual([null]);
  });

  it("answers the list, its works still followed, when they cannot be recorded", async () => {
    // Arrange
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await work("tags");
    ends("tags", "job-done");
    await ctx.db.execute(sql`alter table app_settings add constraint no_works check (key <> 'registeredWorks')`);

    try {
      // Act, Assert
      expect(await listed("s-tags")).toMatchObject({ isClosed: false });
      landing("land", "tags", "--yes");
      expect(await listed("s-tags")).toBeDefined();
      expect(logged).toHaveBeenCalledWith("registered works not recorded:", expect.anything());
    } finally {
      await ctx.db.execute(sql`alter table app_settings drop constraint no_works`);
    }
  });
});
