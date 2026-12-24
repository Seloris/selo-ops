import { execFileSync } from "node:child_process";
import { join } from "node:path";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { sessionsListSchema } from "../../src/features/sessions/sessions.schema.js";
import { ticketsResponseSchema } from "../../src/features/tickets/tickets.schema.js";
import { useDemoQueues, app, dir, ids, landings, underTest, post, until } from "./demo.testqueue.fixture.js";

// `workbench` FR-77 to FR-83: the merges of a branch untested and of one validated.
describe("demo test queue", { timeout: 120_000 }, () => {
  useDemoQueues();

  it("holds an untested branch with a migration for its review, merged by « Valider et merger »", async () => {
    // Arrange
    const held = async () => sessionsListSchema.parse((await request(app).get("/v1/sessions").expect(200)).body).sessions.find((s) => s.landingEntry?.isHeld === true && s.folder.includes("/queue-abandoned/"));
    const session = await held();
    expect(session?.landingEntry).toMatchObject({ worktree: "dark-mode", isAwaitingTest: false, untestedMigrations: ["0002_theme"] });

    // Act
    const { body } = await request(app).post(`/v1/sessions/${session?.id ?? ""}/review/validate`).send({ runId: session?.runId }).expect(200);

    // Assert
    expect(body).toMatchObject({ landing: "started" });
    await until(async () => expect((await landings("queue-abandoned")).entries.map((e) => e.worktree)).toEqual(["csv-export"]));
  });

  it("moves the ticket of a branch validated to « Mergé », its entry in the changelog", async () => {
    // Act
    await post("queue-testing", "validate").expect(200);
    await until(async () => expect(await underTest("queue-testing")).toBeNull());

    // Assert
    await until(async () => {
      const { tickets } = ticketsResponseSchema.parse((await request(app).get(`/v1/projects/${ids.get("queue-testing") ?? ""}/tickets`).expect(200)).body);
      expect(tickets[0]).toMatchObject({ status: "done", stall: null });
    });
    expect(execFileSync("git", ["show", "main:.planning/changelog.md"], { cwd: join(dir, "code", "queue-testing"), encoding: "utf8" })).toContain("- Ajouté — Les livraisons se filtrent par date.");
  });
});
