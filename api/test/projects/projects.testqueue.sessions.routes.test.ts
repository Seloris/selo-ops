import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { sessionStops } from "../../src/features/sessions/sessions.table.js";
import { sessionSchema, sessionsListSchema } from "../../src/features/sessions/sessions.schema.js";
import { buildRun, buildSessionFile } from "../factories.js";
import { useTestQueue, ctx, entryOf, fixes, git, landing, lands, later, pathOf, post, report, root, session, take, tick, ticket, underTest, validated, work } from "./projects.testqueue.fixture.js";

// `session` BR-117: a session stays among the open ones until its work is merged, its process ended and its worktree freed.

describe("a session whose work is not merged yet", { timeout: 90_000 }, () => {
  useTestQueue();

  const listed = async (id: string) => sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body).sessions.find((s) => s.id === id);
  const shaOf = (name: string) => git(root, "rev-parse", "--short", `wt-${name}`);
  // Its process ended, its close accepted, as the export writes it once Selo Ops stopped it.
  const ends = (name: string, { sha, folder = pathOf(name), phase = "job-done" }: { sha?: string; folder?: string; phase?: "job-done" | "working" } = {}) => {
    const current = buildRun({ id: `run-${name}`, phase, ...(sha === undefined ? {} : { commits: [{ sha, subject: `feat(home): ${name}` }] }) });
    ctx.seed.session(buildSessionFile({ sessionId: `s-${name}`, root: folder, repo: `${root}/.git`, status: "ended", writtenAt: "2026-11-23T09:59:00.000Z", current, runs: [current] }));
  };
  const setEntry = (name: string, values: object) => {
    const file = join(root, `.git/selo/landings/${name}.json`);
    writeFileSync(file, JSON.stringify({ ...(JSON.parse(readFileSync(file, "utf8")) as object), ...values }));
  };
  const removeEntry = (name: string) => rmSync(join(root, `.git/selo/landings/${name}.json`));
  const open = { state: "job-done", isClosed: false, isArchived: false };

  it("keeps a ticket's session open once Selo Ops freed its worktree for its test (kookiz #33)", async () => {
    // Arrange
    await work("tags");
    ticket("tags");

    // Act
    await tick();
    ends("tags", { sha: shaOf("tags") });

    // Assert
    expect((await entryOf("tags"))?.freedAt).not.toBeNull();
    expect(await listed("s-tags")).toMatchObject({ ...open, worktreeState: "removed", landingEntry: { status: "ready", isAwaitingTest: true } });
  });

  it("keeps it open under test, through a correction and its merge, a failed one included, and closes it once merged", async () => {
    // Arrange
    await work("tags");
    ticket("tags");
    await tick();
    ends("tags", { sha: shaOf("tags") });
    await listed("s-tags");

    // Act, Assert
    await take("tags");
    expect(await listed("s-tags")).toMatchObject(open);
    await report("tags");
    expect(await listed("s-tags")).toMatchObject(open);
    await fixes("l-1", "tags.txt", "fixed\n");
    expect((await underTest())?.state).toBe("retest");
    expect(await listed("s-tags")).toMatchObject(open);
    await validated("tags");
    expect(await listed("s-tags")).toMatchObject(open);
    setEntry("tags", { status: "landing" });
    expect(await listed("s-tags")).toMatchObject(open);
    setEntry("tags", { status: "failed", reason: "conflict" });
    expect(await listed("s-tags")).toMatchObject(open);
    setEntry("tags", { status: "ready", reason: null });
    await lands("tags", "l-2");
    await later();
    expect(git(root, "log", "-1", "--format=%s")).toBe("feat(home): tags");
    expect(await listed("s-tags")).toMatchObject({ state: "job-done", isClosed: true });
  });

  it("keeps a session with no ticket open once its work left the queue without a merge, until the person archives it", async () => {
    // Arrange
    await work("tags");
    ends("tags", { sha: shaOf("tags") });
    const waiting = await listed("s-tags");

    // Act
    removeEntry("tags");
    const removed = await listed("s-tags");
    await later();
    const still = await listed("s-tags");
    await request(ctx.app).put("/v1/sessions/s-tags/archive").expect(204);

    // Assert
    expect(waiting).toMatchObject(open);
    expect(removed).toMatchObject({ ...open, landingEntry: null });
    expect(still).toMatchObject(open);
    expect(await listed("s-tags")).toMatchObject({ isClosed: true, isArchived: true });
  });

  // sessions-live FR-237.
  it("stands its elapsed time still at the end of its process, on a turn cut mid-work, the merge moving nothing", async () => {
    // Arrange
    await work("tags");
    ticket("tags");
    await tick();
    ends("tags", { sha: shaOf("tags"), phase: "working" });

    // Act
    const waiting = await listed("s-tags");
    await take("tags");
    await validated("tags");
    await lands("tags", "l-2");
    await later();

    // Assert
    expect(waiting).toMatchObject({ state: "turn-ended", isClosed: false, settledAt: "2026-11-23T09:59:00.000Z" });
    expect(await listed("s-tags")).toMatchObject({ isClosed: true, settledAt: "2026-11-23T09:59:00.000Z" });
  });

  it("keeps the session of an abandoned test open", async () => {
    // Arrange
    await work("tags");
    ticket("tags");
    ends("tags", { sha: shaOf("tags") });
    await take("tags");
    await listed("s-tags");

    // Act
    await post("tags", "abandon").expect(204);

    // Assert
    expect(await entryOf("tags")).toBeUndefined();
    expect(await listed("s-tags")).toMatchObject(open);
  });

  it("closes a merged session with no ticket, and opens it no more", async () => {
    // Arrange
    await work("tags");
    ends("tags", { sha: shaOf("tags") });
    await listed("s-tags");

    // Act
    landing("land", "tags", "--yes");
    const merged = await listed("s-tags");
    await later();

    // Assert
    expect(merged).toMatchObject({ isClosed: true });
    expect(await listed("s-tags")).toMatchObject({ isClosed: true });
  });

  describe("with no work registered", () => {
    it("keeps a launched ticket's session open until the ticket is archived or delivered, never one set back", async () => {
      // Arrange
      ends("tags", { folder: root });
      ticket("tags");
      const launched = await listed("s-tags");

      // Act, Assert
      expect(launched).toMatchObject(open);
      ticket("tags", { status: "archived", isStatusManual: true });
      expect(await listed("s-tags")).toMatchObject({ isClosed: true });
      ticket("tags", { deliveredAt: "2026-11-23T09:59:30.000Z" });
      expect(await listed("s-tags")).toMatchObject({ isClosed: true });
      ticket("tags", { status: "accepted", isStatusManual: true });
      expect(await listed("s-tags")).toMatchObject({ isClosed: true });
    });

    it("closes a ticket's session whose commit is on the base branch", async () => {
      // Arrange
      ticket("tags");

      // Act
      ends("tags", { folder: root, sha: git(root, "rev-parse", "--short", "HEAD") });

      // Assert
      expect(await listed("s-tags")).toMatchObject({ isClosed: true });
    });

    it("closes an earlier session of a ticket another one took over", async () => {
      // Arrange
      ends("tags", { folder: root });

      // Act
      ticket("tags", { sessionId: "s-next" });

      // Assert
      expect(await listed("s-tags")).toMatchObject({ isClosed: true });
    });

    it("closes a ticket's session the person stopped, not one its landing or a reply stopped", async () => {
      // Arrange
      ends("tags", { folder: root });
      ticket("tags");
      const stop = async (reason: string | null, isBeforeReply = false) => {
        await ctx.db.delete(sessionStops);
        await ctx.db.insert(sessionStops).values({ sessionId: "s-tags", runId: "run-tags", stoppedAt: ctx.clock.now(), reason, isBeforeReply });
        return (await listed("s-tags"))?.isClosed;
      };

      // Act, Assert
      expect(await stop(null)).toBe(true);
      expect(await stop("landing")).toBe(false);
      expect(await stop(null, true)).toBe(false);
    });

    it("closes a session with neither ticket nor entry", async () => {
      // Act
      ends("tags", { folder: root });

      // Assert
      expect(await listed("s-tags")).toMatchObject({ isClosed: true });
    });

    it("never reads one that ended mid-turn as at work", async () => {
      // Arrange
      ticket("tags");

      // Act
      ends("tags", { folder: root, phase: "working" });
      ctx.clock.set("2026-11-23T10:30:00.000Z");

      // Assert
      expect(await listed("s-tags")).toMatchObject({ state: "turn-ended", isClosed: false });
    });

    it("shows one the usage limit stopped « Arrêtée », never waiting for the quota's reset once its process ended", async () => {
      // Arrange
      ticket("tags");
      const current = buildRun({ phase: "stopped", error: "rate_limit" });

      // Act
      ctx.seed.session(buildSessionFile({ sessionId: "s-tags", root, repo: `${root}/.git`, status: "ended", writtenAt: "2026-11-23T09:59:00.000Z", current, runs: [current] }));

      // Assert
      expect(await listed("s-tags")).toMatchObject({ state: "stopped", isClosed: false, quotaWait: null });
    });

    it("keeps an orchestrator's session open until its children's works are merged, the merged child closed", async () => {
      // Arrange
      await work("tags");
      ends("tags", { sha: shaOf("tags") });
      const current = buildRun({ phase: "job-done" });
      ctx.seed.session(buildSessionFile({ sessionId: "s-orch", root, repo: `${root}/.git`, status: "ended", current, runs: [current] }));
      const at = "2026-11-23T07:00:00.000Z";
      ticket("orch", { launchMode: "orchestrator", history: [{ at, kind: "launched", from: "accepted", to: "framing" }, { at, kind: "session", from: "s-orch", to: "s-tags" }] });
      const waiting = await listed("s-orch");

      // Act
      landing("land", "tags", "--yes");

      // Assert
      expect(waiting).toMatchObject(open);
      expect(await listed("s-orch")).toMatchObject({ isClosed: true });
      expect(await listed("s-tags")).toMatchObject({ isClosed: true });
    });
  });

  it("says a session is open for its work alone, so that its folder holds no cleanup", async () => {
    // Arrange
    await work("tags");
    const pendingOf = async () => sessionSchema.parse((await request(ctx.app).get("/v1/sessions/s-tags").expect(200)).body).pendingWork;
    const live = await pendingOf();

    // Act
    ends("tags", { sha: shaOf("tags") });

    // Assert
    expect([live, await pendingOf()]).toEqual(["open", "ended"]);
    expect(await listed("s-tags")).not.toHaveProperty("pendingWork");
  });

  it("leaves a session of the main checkout beside the work as it was", async () => {
    // Arrange
    await work("tags");
    await session("s-free", root, "job-done");
    const current = buildRun({ phase: "job-done" });

    // Act
    ctx.seed.session(buildSessionFile({ sessionId: "s-free", root, repo: `${root}/.git`, status: "ended", current, runs: [current] }));

    // Assert
    expect(await listed("s-free")).toMatchObject({ isClosed: true });
  });
});
