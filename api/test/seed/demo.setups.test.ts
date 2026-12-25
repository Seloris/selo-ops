import request from "supertest";
import { describe, expect, it } from "vitest";
import { appsResponseSchema } from "../../src/features/apps/apps.schema.js";
import { projectSetupsResponseSchema } from "../../src/features/projects/projects.schema.js";
import { seedDemoSetups } from "../../src/seed/demo.setups.js";
import { demoApp } from "./demo.fixture.js";

describe("the adds followed of the demo", { timeout: 60_000 }, () => {
  it("holds one per state of the guide, resumes the stopped one, and starts the listed one's agent and app", async () => {
    // Arrange
    const app = await demoApp(seedDemoSetups);
    await request(app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
    const setups = async () => new Map(projectSetupsResponseSchema.parse((await request(app).get("/v1/project-setups").expect(200)).body).setups.map((s) => [s.folder.split(/[\\/]/).pop(), s]));
    const statesOf = (all: Awaited<ReturnType<typeof setups>>) => Object.fromEntries([...all].map(([name, s]) => [name, s.steps.map((step) => step.state).join(" ")]));

    // Act
    const before = await setups();
    const stopped = before.get("fleet-tracker");
    const listed = before.get("parcel-desk");
    const { apps } = appsResponseSchema.parse((await request(app).get("/v1/apps").expect(200)).body);
    await request(app).post(`/v1/project-setups/${stopped?.id ?? ""}/resume`).send({ isAutoMode: false }).expect(200);
    await request(app).post(`/v1/projects/${listed?.projectId ?? ""}/dev-agent`).expect((res) => expect(res.status).toBeLessThan(300));
    await request(app).post(`/v1/apps/${listed?.projectId ?? ""}/web/start`).expect(204);
    const after = await setups();
    const started = appsResponseSchema.parse((await request(app).get("/v1/apps").expect(200)).body).apps;

    // Assert
    expect(statesOf(before)).toEqual({
      "bakery-orders": "done done waiting todo todo todo",
      "fleet-tracker": "done done stopped todo todo todo",
      "wine-cellar": "done done done waiting todo todo",
      "parcel-desk": "done done done done done todo",
    });
    expect([...before.values()].filter((s) => s.canResume)).toEqual([stopped]);
    expect(before.get("bakery-orders")?.session?.question).toContain("composants");
    expect(apps.filter((a) => a.projectId === listed?.projectId).map((a) => a.component)).toEqual(["web"]);
    expect(statesOf(after)).toMatchObject({ "fleet-tracker": "done done working todo todo todo", "parcel-desk": "done done done done done done" });
    expect(started.find((a) => a.projectId === listed?.projectId)?.state).toBe("running");
  });
});
