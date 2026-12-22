import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BackgroundJob } from "../../src/features/launches/launches.launcher.js";
import { sessionsListSchema } from "../../src/features/sessions/sessions.schema.js";
import { settingsSchema } from "../../src/features/settings/settings.schema.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import { buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { BUG_MONITOR_ROOT, createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

// `session` BR-50, `settings` BR-11, BR-12: the model a launched session starts on (a fake launcher here, never `claude`).

const CHILD_ID = "5e1b9d70-2c4a-4f83-8d6e-a9f0c3b7e214";
const NEXT_ID = "3a7c1e90-5b2d-4f86-8e14-c9d0b2a6f357";
const slash = (path: string) => path.replace(/\\/g, "/");

describe("the model of a launched session", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let seloOps: string;
  let ledger: string;
  let seloOpsId: string;
  let ledgerId: string;

  beforeAll(async () => {
    ctx = await createTestContext({ replyStopPoll: { intervalMs: 10, attempts: 5 } });
  });

  beforeEach(async () => {
    await ctx.reset();
    seloOps = slash(ctx.code.repo(BUG_MONITOR_ROOT));
    ledger = slash(ctx.code.repo("ledger-api"));
    seloOpsId = rootKeyOf(seloOps);
    ledgerId = rootKeyOf(ledger);
    ctx.seed.project(buildProjectFile({ root: seloOps, manifest: { name: "selo-ops" } }));
    ctx.seed.project(buildProjectFile({ root: ledger }));
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
  });

  const save = (changes: Record<string, unknown>) => request(ctx.app).patch("/v1/settings").send({ seloOps: changes }).expect(200);
  const settings = async () => settingsSchema.parse((await request(ctx.app).get("/v1/settings").expect(200)).body);
  const launch = (body: Record<string, unknown> = {}) =>
    request(ctx.app).post(`/v1/projects/${ledgerId}/sessions`).send({ folder: ledger, command: "Ajoute un tag", title: "Ajoute un tag", isAutoMode: false, ...body });
  const modelOfLast = () => ctx.launches.at(-1)?.model;
  const setAgentModel = (projectId: string, kind: string, model: unknown) => request(ctx.app).put(`/v1/projects/${projectId}/agents/${kind}`).send({ model });
  const agents = async () => sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body).agents;
  const read = async (key: string) => (await ctx.db.select().from(appSettings).where(eq(appSettings.key, key)))[0]?.value;

  describe("GET and PATCH /v1/settings", () => {
    it("serves « opus » and « default » while never set, then the models saved, « Selon Claude Code » as null", async () => {
      // Act
      const before = await settings();
      await save({ sessionModel: null, orchestratorModel: "haiku" });
      const after = await settings();

      // Assert
      expect(before.seloOps).toMatchObject({ sessionModel: "opus", orchestratorModel: "default" });
      expect(after.seloOps).toMatchObject({ sessionModel: null, orchestratorModel: "haiku" });
      expect(await read("sessionModel")).toBe("claude-code");
    });

    it("serves the user file's model for « Selon Claude Code (…) », null when it holds none, and never writes it", async () => {
      // Arrange
      const content = JSON.stringify({ model: "sonnet", env: {} });
      ctx.settings.write(content);

      // Act
      const withModel = await settings();
      await save({ sessionModel: "fable" });
      const file = ctx.settings.read();
      ctx.settings.write(JSON.stringify({ env: {} }));
      const without = await settings();

      // Assert
      expect(withModel.claudeCodeModel).toBe("sonnet");
      expect(without.claudeCodeModel).toBeNull();
      expect(file).toBe(content);
    });

    it("refuses a model Selo Ops does not offer", async () => {
      // Act / Assert
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { sessionModel: "gpt" } }).expect(400);
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { sessionModel: "default" } }).expect(400);
    });
  });

  describe("POST /v1/projects/:id/sessions", () => {
    it("starts with no model named on « Modèle des sessions », « opus » while never set", async () => {
      // Act
      await launch().expect(201);
      await save({ sessionModel: "sonnet" });
      await launch().expect(201);
      await save({ sessionModel: null });
      await launch().expect(201);

      // Assert
      expect(ctx.launches.map((l) => l.model)).toEqual(["opus", "sonnet", null]);
    });

    it("keeps the model the launch names, an orchestrator's from the recap and « Selon Claude Code » as none", async () => {
      // Arrange
      await save({ sessionModel: "sonnet", orchestratorModel: "haiku" });

      // Act
      await launch({ isOrchestrator: true, model: "fable" }).expect(201);
      await launch({ model: null }).expect(201);

      // Assert
      expect(ctx.launches.map((l) => l.model)).toEqual(["fable", null]);
    });

    it("starts an orchestrator's child, with no model in its body, on « Modèle des sessions »", async () => {
      // Arrange
      await save({ sessionModel: "haiku", orchestratorModel: "fable" });

      // Act
      await launch({ parentSessionId: NEXT_ID }).expect(201);

      // Assert
      expect(modelOfLast()).toBe("haiku");
    });

    it("refuses a model Selo Ops does not offer", async () => {
      // Act / Assert
      await launch({ model: "default" }).expect(400);
      await launch({ model: "--dangerously" }).expect(400);
      expect(ctx.launches).toEqual([]);
    });
  });

  describe("the effort of a launched session", () => {
    it("starts on the effort the launch names, an orchestrator's included, and on none otherwise", async () => {
      // Act
      await launch({ effort: "xhigh" }).expect(201);
      await launch({ isOrchestrator: true, effort: "low" }).expect(201);
      await launch().expect(201);

      // Assert
      expect(ctx.launches.map((l) => l.effort)).toEqual(["xhigh", "low", undefined]);
    });

    it("refuses an effort Selo Ops does not offer", async () => {
      // Act / Assert
      await launch({ effort: "turbo" }).expect(400);
      await launch({ effort: null }).expect(400);
      expect(ctx.launches).toEqual([]);
    });
  });

  describe("the agents' own model", () => {
    it("starts the dev agent on its project's model, « default » following « Modèle des sessions »", async () => {
      // Arrange
      await save({ sessionModel: "sonnet" });

      // Act
      await request(ctx.app).post(`/v1/projects/${ledgerId}/dev-agent`).expect(200);
      ctx.seed.session(buildSessionFile({ sessionId: LAUNCHED_SESSION_ID, root: ledger, current: buildRun({ phase: "working" }) }));
      const onDefault = modelOfLast();
      await setAgentModel(ledgerId, "devAgent", "haiku").expect(204);
      ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-5e1b", sessionId: CHILD_ID }));
      await request(ctx.app).post(`/v1/projects/${ledgerId}/agents/devAgent/reset`).expect(204);

      // Assert
      expect(onDefault).toBe("sonnet");
      expect(modelOfLast()).toBe("haiku");
    });

    it("never gives a dev agent « Modèle des orchestrateurs »", async () => {
      // Arrange
      await save({ sessionModel: "sonnet", orchestratorModel: "fable" });

      // Act
      await request(ctx.app).post(`/v1/projects/${ledgerId}/dev-agent`).expect(200);

      // Assert
      expect(modelOfLast()).toBe("sonnet");
    });

    it("starts the bug monitor on its own model, and a bug report's research on Selo Ops' « Modèle du researcher »", async () => {
      // Arrange
      await save({ bugMonitor: true, sessionModel: "sonnet" });
      await setAgentModel(seloOpsId, "bugMonitor", null).expect(204);
      await setAgentModel(seloOpsId, "researcher", "haiku").expect(204);
      const watch = ctx.watch();

      // Act
      await watch.tick();
      await vi.waitFor(async () => expect(await read("bugMonitorState")).toMatchObject({ sessionId: LAUNCHED_SESSION_ID }));
      ctx.seed.session(buildSessionFile({ sessionId: CHILD_ID, root: ledger, current: buildRun({ phase: "job-done" }) }));
      ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-3a7c", sessionId: NEXT_ID }));
      await request(ctx.app).post(`/v1/sessions/${CHILD_ID}/bug-report`).send({ text: "Le total est faux" }).expect(201);

      // Assert
      expect(ctx.launches.map((l) => l.model)).toEqual([null, "haiku"]);
    });

    it("serves each agent's model, saved alone without stopping nor starting it, « default » removing it", async () => {
      // Act
      await setAgentModel(ledgerId, "devAgent", "fable").expect(204);
      ctx.seed.session(buildSessionFile({ sessionId: CHILD_ID, root: ledger, current: buildRun({ phase: "working" }) }));
      const saved = (await agents()).find((a) => a.targetId === ledgerId);
      await setAgentModel(ledgerId, "devAgent", "default").expect(204);

      // Assert
      expect(saved).toMatchObject({ kind: "devAgent", model: "fable", isEnabled: true });
      expect(ctx.launches).toEqual([]);
      expect(ctx.stops).toEqual([]);
      expect(await read("agentModels")).toEqual({});
    });

    it("refuses an empty body, an unknown model, and the bug monitor of another project", async () => {
      // Act / Assert
      await request(ctx.app).put(`/v1/projects/${ledgerId}/agents/devAgent`).send({}).expect(400);
      await setAgentModel(ledgerId, "devAgent", "gpt").expect(400);
      await setAgentModel(ledgerId, "bugMonitor", "haiku").expect(404);
      expect(await read("agentModels")).toBeUndefined();
    });
  });
});
