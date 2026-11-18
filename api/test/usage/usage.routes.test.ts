import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { usageQuotasSchema } from "../../src/features/usage/usage.schema.js";
import { createTestContext } from "../setup.js";

// sessions-live FR-104: the fake usage reader stands for Claude, counted on each read.

const QUOTAS = { fiveHour: { utilization: 42, resetsAt: "2026-01-01T03:00:00.000Z" }, sevenDay: { utilization: 60, resetsAt: "2026-01-05T00:00:00.000Z" } };

describe("GET /v1/usage", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  // The app, and its one-minute cache, live for the whole file: each test reads at a moment of its own.
  let day = 0;
  beforeEach(async () => {
    await ctx.reset();
    day += 1;
    ctx.clock.set(`2026-01-${String(day).padStart(2, "0")}T00:00:00.000Z`);
  });

  const read = async () => {
    const res = await request(ctx.app).get("/v1/usage");
    expect(res.status).toBe(200);
    return usageQuotasSchema.parse(res.body);
  };

  it("gives the quotas Claude reads", async () => {
    // Arrange
    ctx.answerUsage(() => Promise.resolve(QUOTAS));

    // Act
    const quotas = await read();

    // Assert
    expect(quotas).toEqual(QUOTAS);
  });

  it("gives both windows null when the quotas are unavailable", async () => {
    // Act
    const quotas = await read();

    // Assert
    expect(quotas).toEqual({ fiveHour: null, sevenDay: null });
  });

  it("asks Claude at most once a minute, an unavailable answer kept as long", async () => {
    // Arrange
    const first = await read();
    ctx.answerUsage(() => Promise.resolve(QUOTAS));

    const start = ctx.clock.now().getTime();

    // Act
    ctx.clock.set(new Date(start + 59_000).toISOString());
    const within = await read();
    ctx.clock.set(new Date(start + 60_000).toISOString());
    const after = await read();

    // Assert
    expect(first).toEqual({ fiveHour: null, sevenDay: null });
    expect(within).toEqual(first);
    expect(after).toEqual(QUOTAS);
    expect(ctx.usageReads()).toBe(2);
  });

  it("shares one read between concurrent requests", async () => {
    // Arrange
    ctx.answerUsage(() => new Promise((resolve) => setTimeout(() => resolve(QUOTAS), 20)));

    // Act
    const [a, b] = await Promise.all([read(), read()]);

    // Assert
    expect(a).toEqual(QUOTAS);
    expect(b).toEqual(QUOTAS);
    expect(ctx.usageReads()).toBe(1);
  });
});
