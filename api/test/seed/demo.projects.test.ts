import request from "supertest";
import { describe, expect, it } from "vitest";
import { projectsResponseSchema } from "../../src/features/projects/projects.schema.js";
import { todosResponseSchema } from "../../src/features/todos/todos.schema.js";
import { serversResponseSchema } from "../../src/features/servers/servers.schema.js";
import { appsResponseSchema } from "../../src/features/apps/apps.schema.js";
import { demoApp } from "./demo.fixture.js";

// Each test writes, so each seeds a fresh demo, its real repositories included (git processes): slower than a route test.
describe("the projects of the demo, acted on", { timeout: 30_000 }, () => {
  // `servers` FR-01 to FR-13: the mockup's states on the demo's projects, its actions on its fakes only.
  it("seeds servers of every state the servers page shows, and its start rewrites its own records", async () => {
    // Arrange
    const app = await demoApp();

    // Act
    const body = serversResponseSchema.parse((await request(app).get("/v1/servers").expect(200)).body);
    const byName = new Map(body.projects.map((p) => [p.name, p]));
    const atelier = byName.get("atelier-web");
    const sizeGuide = atelier?.checkouts.find((c) => c.worktree === "size-guide");
    await request(app).post(`/v1/servers/${atelier?.id ?? ""}/start`).send({ checkout: sizeGuide?.root, names: ["api"] }).expect(204);
    const after = serversResponseSchema.parse((await request(app).get("/v1/servers").expect(200)).body);

    // Assert
    const servers = body.projects.flatMap((p) => p.checkouts.flatMap((c) => c.servers));
    expect(new Set(servers.map((s) => s.state))).toEqual(new Set(["running", "starting", "crashed", "stopped"]));
    expect(servers.some((s) => s.foreign !== null)).toBe(true);
    expect(servers.some((s) => s.isDemo)).toBe(true);
    expect(servers.some((s) => s.givenUp !== null)).toBe(true);
    expect(servers.some((s) => s.startedBy?.kind === "session")).toBe(true);
    expect(byName.get("selo-ops")?.checkouts[0]?.desktopPorts).toEqual([3900, 3901]);
    expect(byName.get("harbor-mobile")).toMatchObject({ fixedPorts: true, seenServices: [expect.objectContaining({ isRunning: true })] });
    expect(byName.get("ledger-api")?.manifest).toBe("missing");
    expect(atelier?.services[0]).toMatchObject({ name: "mailpit", state: "stopped" });
    expect(body.crashedCount).toBeGreaterThan(0);
    const restarted = after.projects.find((p) => p.name === "atelier-web")?.checkouts.find((c) => c.worktree === "size-guide")?.servers.find((s) => s.name === "api");
    expect(restarted?.state).toBe("running");
  });

  // `apps` FR-01 to FR-05: the demo's fronts as apps, two of them shown, started on the fake runner.
  it("seeds the fronts of the base checkouts as apps, two shown, and starts one on its fakes", async () => {
    // Arrange
    const app = await demoApp();

    // Act
    const { apps } = appsResponseSchema.parse((await request(app).get("/v1/apps").expect(200)).body);
    const front = apps.find((a) => a.projectName === "harbor-mobile" && a.component === "frontoffice");
    await request(app).post(`/v1/apps/${front?.projectId ?? ""}/frontoffice/start`).expect(204);
    const after = appsResponseSchema.parse((await request(app).get("/v1/apps").expect(200)).body).apps;

    // Assert
    expect(apps.map((a) => `${a.projectName}/${a.component}`).sort()).toEqual(["atelier-web/web", "harbor-mobile/backoffice", "harbor-mobile/frontoffice", "selo-ops/web"]);
    expect(apps.filter((a) => a.isShown).map((a) => [a.component, a.name]).sort()).toEqual([["frontoffice", "Harbor client"], ["web", null]]);
    expect(apps.find((a) => a.component === "backoffice")?.isLocked).toBe(true);
    expect(after.find((a) => a.component === "frontoffice")?.state).toBe("running");
  });

  it("suggests a ticket and sizes a to-do without Claude Code, in the shape the API validates", async () => {
    // Arrange
    const app = await demoApp();
    const project = projectsResponseSchema.parse((await request(app).get("/v1/projects").expect(200)).body).projects[0];
    const path = `/v1/projects/${project?.id ?? ""}`;

    // Act
    const suggestion = await request(app).post(`${path}/tickets/suggest`).send({ text: "le compteur reste à 0" });
    const added = await request(app).post(`${path}/todos`).send({ title: "Trier la liste" });

    // Assert
    expect([suggestion.status, (suggestion.body as { type: string }).type]).toEqual([200, "bug"]);
    expect(added.status).toBe(201);
    const sizeOf = async () => todosResponseSchema.parse((await request(app).get(`${path}/todos`).expect(200)).body).items.find((i) => i.title === "Trier la liste")?.size;
    await expect.poll(sizeOf).toBe("M");
  });

  it("updates ledger-api and refuses harbor-mobile, whose release train runs (`project` BR-44)", async () => {
    // Arrange
    const app = await demoApp();
    await request(app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
    const { projects } = projectsResponseSchema.parse((await request(app).get("/v1/projects")).body);
    const update = (name: string) => request(app).post(`/v1/projects/${projects.find((p) => p.name === name)?.id ?? ""}/selo-update`).send({ isAutoMode: false });

    // Act
    const ledger = await update("ledger-api");
    const harbor = await update("harbor-mobile");

    // Assert
    expect(ledger.status).toBe(201);
    expect([harbor.status, harbor.body.code]).toEqual([409, "landing_running"]);
  });
});
