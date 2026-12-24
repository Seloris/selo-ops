import request from "supertest";
import { describe, expect, it } from "vitest";
import { landingsResponseSchema } from "../../src/features/projects/projects.schema.js";
import { sessionsListSchema } from "../../src/features/sessions/sessions.schema.js";
import { ticketsResponseSchema } from "../../src/features/tickets/tickets.schema.js";
import { DEMO_QUEUES } from "../../src/seed/demo.testqueue.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { useDemoQueues, app, appAt, ids, landings, post } from "./demo.testqueue.fixture.js";

// `workbench` FR-77 to FR-83: the states and the moves the browser test needs, through the real `landing.mjs`.
describe("demo test queue", { timeout: 120_000 }, () => {
  useDemoQueues();

  it("holds one project per state, kept by the first ticks", async () => {
    // Act
    await app.testQueue.tick();
    const views = new Map(await Promise.all(DEMO_QUEUES.map(async ({ name }) => [name, await landings(name)] as const)));

    // Assert
    expect(Object.fromEntries([...views].map(([name, v]) => [name, v.testQueue?.underTest?.state ?? null]))).toEqual(Object.fromEntries(DEMO_QUEUES.map(({ name, row }) => [name, row?.state ?? null])));
    expect(views.get("queue-updating")?.testQueue?.underTest).toMatchObject({ conflicts: ["src/date-filter.ts"], agent: "working" });
    expect(views.get("queue-correcting")?.testQueue?.underTest).toMatchObject({ agent: "working", problem: expect.stringContaining("minutes") as string });
    expect(views.get("queue-retest")?.testQueue?.underTest).toMatchObject({ passes: 2, fix: expect.stringContaining("minutes") as string });
    expect(views.get("queue-merge-failed")?.testQueue?.underTest?.failure?.code).toBe("landing_failed");
    expect(views.get("queue-abandoned")?.testQueue?.abandoned).toMatchObject([{ branch: "claude/date-filter", worktree: "date-filter", migrations: ["0002_delivery_date"] }]);
    expect(views.get("queue-waiting")?.entries.map((e) => [e.worktree, e.test?.isAwaiting, (e.migrations ?? []).length])).toEqual(expect.arrayContaining([["date-filter", true, 1], ["csv-export", true, 0], ["dark-mode", false, 1]]));
    const { tickets } = ticketsResponseSchema.parse((await request(app).get(`/v1/projects/${ids.get("queue-testing") ?? ""}/tickets`).expect(200)).body);
    expect(tickets[0]?.status).toBe("review");
    expect(sessionsListSchema.parse((await request(app).get("/v1/sessions").expect(200)).body).sessions.length).toBeGreaterThan(DEMO_QUEUES.length);
  });

  it("keeps its agents at work however long it stays open", async () => {
    // Arrange
    const later = appAt({ now: () => new Date(Date.now() + 30 * 60_000) });

    // Act
    await later.testQueue.tick();

    // Assert
    for (const [name, state] of [["queue-updating", "updating"], ["queue-correcting", "correcting"], ["queue-merging", "merging"]]) {
      const view = landingsResponseSchema.parse((await request(later).get(`/v1/projects/${ids.get(name ?? "") ?? ""}/landings`).expect(200)).body);
      expect(view.testQueue?.underTest).toMatchObject({ state, agent: "working" });
    }
  });

  it("names the uncommitted file of the dirty one", async () => {
    // Act
    const problem = (await post("queue-dirty", "test").expect(409)).body as ProblemDetails;

    // Assert
    expect(problem).toMatchObject({ code: "checkout_dirty", files: [{ file: "src/deliveries.ts" }] });
  });

  it("abandons with a reminder", async () => {
    // Act
    await post("queue-retest", "abandon").expect(204);

    // Assert
    expect((await landings("queue-retest")).testQueue).toMatchObject({ underTest: null, abandoned: [{ migrations: ["0002_delivery_date"] }] });
  });
});
