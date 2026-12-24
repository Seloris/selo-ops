import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { takenViewSchema } from "../../src/features/projects/projects.schema.js";
import { useDemoQueues, dir, landings, underTest, post, until } from "./demo.testqueue.fixture.js";

// `workbench` FR-77 to FR-83: one branch from its test to its merge, a problem fixed on the way.
describe("demo test queue", { timeout: 120_000 }, () => {
  useDemoQueues();

  it("goes from « Tester » to a problem fixed, then merged, the next branch offered", async () => {
    // Act, Assert
    expect(takenViewSchema.parse((await post("queue-waiting", "test").expect(200)).body).state).toBe("testing");
    expect(takenViewSchema.parse((await post("queue-waiting", "problem", { text: "Les minutes manquent" }).expect(200)).body).state).toBe("correcting");
    await until(async () => expect(await underTest("queue-waiting")).toMatchObject({ state: "retest", passes: 2 }));
    await post("queue-waiting", "validate").expect(200);
    await until(async () => expect(await underTest("queue-waiting")).toBeNull());
    const { entries } = await landings("queue-waiting");
    expect(entries.map((e) => e.worktree)).not.toContain("date-filter");
    expect(execFileSync("git", ["log", "-1", "--format=%s", "main"], { cwd: join(dir, "code", "queue-waiting"), encoding: "utf8" }).trim()).toBe("feat(home): filter deliveries by date");
  });
});
