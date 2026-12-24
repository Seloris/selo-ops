import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { errorHandler } from "../../src/shared/errors.js";
import { createSharedReads } from "../../src/shared/reads.js";

const EPOCH = Date.parse("2026-12-23T10:00:00Z");

// An app whose `/list` gives the count of its builds, each build held until `release`.
function createBench(forMs = 1000) {
  let now = EPOCH;
  let builds = 0;
  let isHeld = false;
  let failure: Error | null = null;
  const waiting: (() => void)[] = [];
  const reads = createSharedReads({ clock: { now: () => new Date(now) }, forMs });
  const list = () =>
    reads.read("list", async () => {
      const build = (builds += 1);
      if (isHeld) await new Promise<void>((resolve) => waiting.push(resolve));
      if (failure !== null) throw failure;
      return build;
    });
  const app = express();
  app.use(reads.requests);
  app.get("/list", async (_req, res) => void res.json(await list()));
  app.get("/both", async (_req, res) => void res.json([await list(), await reads.read("other", () => reads.read("list", () => Promise.resolve("nested")))]));
  app.get("/fresh", async (_req, res) => void res.json(await reads.fresh(list)));
  app.post("/act", async (_req, res) => {
    const during = await list();
    await request(app).get("/list");
    res.json(during);
  });
  app.use(errorHandler);
  return {
    app,
    list,
    get: async (path = "/list") => (await request(app).get(path)).body as unknown,
    advance: (ms: number) => (now += ms),
    hold: () => (isHeld = true),
    release: () => { isHeld = false; waiting.splice(0).forEach((go) => go()); },
    fail: (error: Error | null) => (failure = error),
    builds: () => builds,
    isWaiting: () => waiting.length > 0,
  };
}

describe("the reads shared by the polls", () => {
  it("builds once for two GETs sent together, the second one waiting for the first one's build", async () => {
    const bench = createBench();
    bench.hold();

    const both = Promise.all([bench.get(), bench.get()]);
    await expect.poll(bench.isWaiting).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 20));
    bench.release();

    expect(await both).toEqual([1, 1]);
    expect(bench.builds()).toBe(1);
  });

  it("is kept for its duration from the start of its read, then built again, a clock set back included", async () => {
    const bench = createBench();
    const first = await bench.get();
    bench.advance(999);
    const kept = await bench.get();
    bench.advance(1);
    const next = await bench.get();
    bench.advance(-60_000);

    expect([first, kept, next, await bench.get()]).toEqual([1, 1, 2, 3]);
  });

  it("is never kept when its duration is 0", async () => {
    const bench = createBench(0);

    expect([await bench.get(), await bench.get()]).toEqual([1, 2]);
  });

  it("reads fresh in an action, which clears what the polls share as it starts and as it ends", async () => {
    const bench = createBench();
    await bench.get();

    const acted = await request(bench.app).post("/act");
    const after = await bench.get();

    // 1 the poll's, 2 the action's own, 3 a poll's while it runs, 4 the one after it.
    expect([acted.body, after]).toEqual([2, 4]);
  });

  it("never gives after an action what a poll began to build before its end", async () => {
    const bench = createBench();
    bench.hold();
    const early = bench.get();
    await expect.poll(bench.isWaiting).toBe(true);
    await Promise.all([request(bench.app).post("/none"), new Promise((resolve) => setTimeout(resolve, 20))]);
    const late = bench.get();
    await expect.poll(bench.builds).toBe(2);
    bench.release();

    expect(await Promise.all([early, late])).toEqual([1, 2]);
  });

  it("reads fresh out of a request, as a loop does, and in a route that asks for it, neither kept for the polls", async () => {
    const bench = createBench();
    await bench.get();

    expect([await bench.list(), await bench.get("/fresh"), await bench.get()]).toEqual([2, 3, 1]);
  });

  it("builds from fresh reads, so that no age adds to another", async () => {
    const bench = createBench();

    expect(await bench.get("/both")).toEqual([1, "nested"]);
  });

  it("forgets a build that failed", async () => {
    const bench = createBench();
    bench.fail(new Error("unreadable"));
    const failed = await request(bench.app).get("/list");
    bench.fail(null);

    expect([failed.status, await bench.get()]).toEqual([500, 2]);
  });
});
