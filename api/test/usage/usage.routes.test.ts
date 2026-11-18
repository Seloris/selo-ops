import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { usageQuotasSchema } from "../../src/features/usage/usage.schema.js";
import { createTestContext } from "../setup.js";

// sessions-live FR-104: the fake usage reader stands for Claude, counted on each read.

// Reset times after every test's moment, so a kept window stays.
const QUOTAS = { fiveHour: { utilization: 42, resetsAt: "2027-01-01T03:00:00.000Z" }, sevenDay: { utilization: 60, resetsAt: "2027-01-05T00:00:00.000Z" } };
const LATER = { fiveHour: { utilization: 50, resetsAt: "2027-01-01T03:00:00.000Z" }, sevenDay: null };

describe("GET /v1/usage", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  // The app, and its 5-minute cache, live for the whole file: each test reads at a moment of its own.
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

  // First: the service remembers the last quotas read for the whole file, so no read has given any yet.
  it("gives both windows null when no quotas have been read yet", async () => {
    // Act
    const quotas = await read();

    // Assert
    expect(quotas).toEqual({ fiveHour: null, sevenDay: null });
  });

  it("gives the quotas Claude reads", async () => {
    // Arrange
    ctx.answerUsage(() => Promise.resolve(QUOTAS));

    // Act
    const quotas = await read();

    // Assert
    expect(quotas).toEqual(QUOTAS);
  });

  it("asks Claude at most once every 5 minutes", async () => {
    // Arrange
    ctx.answerUsage(() => Promise.resolve(QUOTAS));
    const first = await read();
    ctx.answerUsage(() => Promise.resolve(LATER));
    const start = ctx.clock.now().getTime();

    // Act
    ctx.clock.set(new Date(start + 299_000).toISOString());
    const within = await read();
    ctx.clock.set(new Date(start + 300_000).toISOString());
    const after = await read();

    // Assert
    expect(first).toEqual(QUOTAS);
    expect(within).toEqual(QUOTAS);
    expect(after).toEqual(LATER);
    expect(ctx.usageReads()).toBe(2);
  });

  it("keeps giving the last quotas read while Claude's answer is unavailable", async () => {
    // Arrange
    ctx.answerUsage(() => Promise.resolve(QUOTAS));
    await read();
    ctx.answerUsage(() => Promise.resolve({ fiveHour: null, sevenDay: null }));
    ctx.clock.set(new Date(ctx.clock.now().getTime() + 300_000).toISOString());

    // Act
    const quotas = await read();

    // Assert
    expect(quotas).toEqual(QUOTAS);
    expect(ctx.usageReads()).toBe(2);
  });

  it("drops a kept window whose reset time has passed", async () => {
    // Arrange
    const start = ctx.clock.now().getTime();
    const fiveHour = { utilization: 95, resetsAt: new Date(start + 3_600_000).toISOString() };
    const sevenDay = { utilization: 60, resetsAt: new Date(start + 86_400_000).toISOString() };
    ctx.answerUsage(() => Promise.resolve({ fiveHour, sevenDay }));
    await read();
    ctx.answerUsage(() => Promise.resolve({ fiveHour: null, sevenDay: null }));
    ctx.clock.set(new Date(start + 3_600_000).toISOString());

    // Act
    const quotas = await read();

    // Assert
    expect(quotas).toEqual({ fiveHour: null, sevenDay });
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
