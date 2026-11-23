import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { BackgroundJob } from "../../src/features/launches/launches.launcher.js";
import { qaHandoffs, qaRuns } from "../../src/features/qa/qa.table.js";
import { qaRunDetailSchema, qaRunsResponseSchema } from "../../src/features/qa/qa.schema.js";
import type { ExportRun } from "../../src/features/sessions/sessions.export.js";
import { sessionArchives, sessionNames, sessionParents } from "../../src/features/sessions/sessions.table.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildProjectFile, buildQaRun, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

// `qa` BR-01 to BR-05, `workbench` FR-29 to FR-32: a recette started through Selo Ops' launch (a fake launcher here,
// never `claude`), its report read from its session's last message, a « KO » check handed to the dev agent once.

const DEV_ID = "8e1d4c27-0b3a-4f65-a9d2-c7e0b5f81a46";
const slash = (path: string) => path.replace(/\\/g, "/");
const check = (overrides: Record<string, unknown> = {}) => ({ title: "Code promo", verdict: "passed", steps: ["Ouvrir le panier"], expected: "Le code reste", observed: "Le code reste", evidence: "Capture : cart.png", ...overrides });
const REPORT = {
  summary: "Un KO majeur sur le panier",
  checks: [check(), check({ title: "Total", verdict: "failed", severity: "major", observed: "Le total ignore la remise" }), check({ title: "Paiement", verdict: "blocked", observed: "Pas de compte de test" })],
};
const reportText = (json: unknown) => `Résumé : un KO.\n\n\`\`\`qa-report\n${typeof json === "string" ? json : JSON.stringify(json)}\n\`\`\`\n\n---\n## ✅ JOB DONE\n> Recette terminée.`;

describe("qa routes", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let root: string;
  let projectId: string;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
    root = slash(ctx.code.repo("ledger-api"));
    projectId = rootKeyOf(root);
    ctx.seed.project(buildProjectFile({ root }));
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
  });

  const launch = (body: unknown, id = projectId) => request(ctx.app).post(`/v1/projects/${id}/qa-runs`).send(body);
  const list = async () => qaRunsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${projectId}/qa-runs`).expect(200)).body).runs;
  const detail = (sessionId: string) => request(ctx.app).get(`/v1/projects/${projectId}/qa-runs/${sessionId}`);
  const handOff = (sessionId: string, index: number) => request(ctx.app).post(`/v1/projects/${projectId}/qa-runs/${sessionId}/checks/${String(index)}/hand-off`);
  const recordDevAgent = () => ctx.db.insert(appSettings).values({ key: "devAgents", value: { [projectId]: { sessionId: DEV_ID, predecessors: [] } } });
  // A recette recorded, its session in the export in `phase`, its transcript's last message of Claude `text` (none: no transcript line).
  const recette = async (phase: ExportRun["phase"] | null, text: string | null, overrides: Parameters<typeof buildQaRun>[0] = {}) => {
    const run = buildQaRun({ projectId, ...overrides });
    await ctx.db.insert(qaRuns).values(run);
    if (phase === null) return run;
    const lines = text === null ? [] : [{ type: "assistant", timestamp: "2026-01-01T09:00:00.000Z", message: { id: "msg_1", role: "assistant", content: [{ type: "text", text }] } }];
    const transcriptPath = ctx.seed.transcript("qa-folder", run.sessionId, [{ type: "user", timestamp: "2026-01-01T08:59:00.000Z", message: { role: "user", content: "/selo-flow:try" } }, ...lines]);
    ctx.seed.session(buildSessionFile({ sessionId: run.sessionId, root, transcriptPath, current: buildRun({ phase }) }));
    return run;
  };

  // The qa-tester's session in the export, in `phase` on run `runId`, its transcript's last message of Claude `text`.
  const qaTester = (runId: string, phase: ExportRun["phase"], text: string | null) => {
    const lines = text === null ? [] : [{ type: "assistant", timestamp: "2026-01-01T09:00:00.000Z", message: { id: `msg_${runId}`, role: "assistant", content: [{ type: "text", text }] } }];
    const transcriptPath = ctx.seed.transcript("qa-tester", LAUNCHED_SESSION_ID, [{ type: "user", timestamp: "2026-01-01T08:59:00.000Z", message: { role: "user", content: "/selo-flow:try" } }, ...lines]);
    ctx.seed.session(buildSessionFile({ sessionId: LAUNCHED_SESSION_ID, root, transcriptPath, current: buildRun({ id: runId, phase }) }));
  };

  describe("POST /v1/projects/:id/qa-runs", () => {
    it("wakes the qa-tester: started in auto mode in the checkout, named « {project}/qa-tester », the recette as its first prompt, and records it", async () => {
      // Act
      const res = await launch({ mode: "targeted", request: "Le code promo du panier" });

      // Assert
      expect(res.status).toBe(201);
      expect(ctx.launches).toHaveLength(1);
      const [started] = ctx.launches;
      expect(started).toMatchObject({ cwd: root, isAutoMode: true });
      expect(started?.command.startsWith("/selo-flow:try Recette « Ciblée »")).toBe(true);
      expect(started?.command).toContain("Le code promo du panier");
      expect(started?.command.endsWith(" --worktree qa")).toBe(true);
      expect(await ctx.db.select().from(sessionNames)).toEqual([expect.objectContaining({ sessionId: LAUNCHED_SESSION_ID, name: "ledger-api/qa-tester" })]);
      const rows = await ctx.db.select().from(qaRuns);
      expect(rows).toEqual([expect.objectContaining({ agentSessionId: LAUNCHED_SESSION_ID, projectId, mode: "targeted", request: "Le code promo du panier", outcome: null })]);
      expect(rows[0]?.sessionId).not.toBe(LAUNCHED_SESSION_ID);
      const [awake] = await ctx.db.select().from(appSettings).where(eq(appSettings.key, "awakeAgents"));
      expect(awake?.value).toEqual({ [projectId]: ["qaTester"] });
    });

    it("starts a free recette of the whole app, its 30 minutes in its prompt, with no request", async () => {
      // Act
      const res = await launch({ mode: "free" });

      // Assert
      expect(res.status).toBe(201);
      expect(ctx.launches[0]?.command).toContain("30 minutes");
      const [row] = await ctx.db.select().from(qaRuns);
      expect(row).toMatchObject({ mode: "free", request: null });
    });

    it("starts it with no parent, even in a project with a dev agent", async () => {
      // Arrange
      await recordDevAgent();

      // Act
      await launch({ mode: "free" }).expect(201);

      // Assert
      expect(await ctx.db.select().from(sessionParents)).toEqual([]);
    });

    it("refuses a second recette with 409 while one is « En cours »", async () => {
      // Arrange
      await launch({ mode: "free" }).expect(201);

      // Act
      const res = await launch({ mode: "free" });

      // Assert
      expect(res.status).toBe(409);
      expect((res.body as ProblemDetails).code).toBe("qa_running");
      expect(await ctx.db.select().from(qaRuns)).toHaveLength(1);
    });

    it("settles the recette from the qa-tester's reply, keeps its report, puts it back to sleep, and resumes it for the next one", async () => {
      // Arrange
      await launch({ mode: "free" }).expect(201);
      qaTester("run-a", "turn-ended", reportText(REPORT));

      // Act
      await ctx.watch().tick();
      const res = await launch({ mode: "targeted", request: "Le total" });

      // Assert
      expect(res.status).toBe(201);
      const runs = await list();
      const settled = runs.find((r) => r.request === null);
      expect(settled).toMatchObject({ sessionId: LAUNCHED_SESSION_ID, state: "reported", counts: { passed: 1, failed: 1, blocked: 1 } });
      expect(runs.find((r) => r.request === "Le total")?.state).toBe("running");
      expect(ctx.stops).toEqual(["bg-1234"]);
      expect(ctx.resumes).toHaveLength(1);
      expect(ctx.resumes[0]?.prompt).toContain("Le total");
      const body = qaRunDetailSchema.parse((await detail(settled?.id ?? "").expect(200)).body);
      expect(body.report?.checks).toHaveLength(3);
    });

    it("settles a reply without a report as « Sans rapport »", async () => {
      // Arrange
      await launch({ mode: "free" }).expect(201);
      qaTester("run-a", "turn-ended", "Je n’ai pas pu finir.");

      // Act
      await ctx.watch().tick();

      // Assert
      const [run] = await list();
      expect(run).toMatchObject({ state: "no-report", isMalformed: false });
    });

    it("settles « Sans rapport » only once the qa-tester is missing from two reads in a row past the grace", async () => {
      // Arrange
      await launch({ mode: "free" }).expect(201);
      ctx.clock.set("2026-01-01T10:00:00.000Z");
      const watch = ctx.watch();

      // Act
      await watch.tick();
      const afterOne = (await list())[0]?.state;
      await watch.tick();

      // Assert
      expect(afterOne).toBe("running");
      expect((await list())[0]?.state).toBe("no-report");
    });

    it("refuses with 409 while « Lancer les sessions en CLI » is off", async () => {
      // Arrange
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: false } }).expect(200);

      // Act
      const res = await launch({ mode: "free" });

      // Assert
      expect(res.status).toBe(409);
      expect((res.body as ProblemDetails).code).toBe("cli_launch_off");
      expect(ctx.launches).toHaveLength(0);
      expect(await ctx.db.select().from(qaRuns)).toEqual([]);
    });

    it("refuses a targeted recette with no text with 400", async () => {
      // Act
      const res = await launch({ mode: "targeted", request: "  " });

      // Assert
      expect(res.status).toBe(400);
    });

    // `qa` BR-07, `workbench` FR-41: a recette naming a model.
    describe("its model", () => {
      const NEW_QA = "7a4c2e91-5b3d-4f08-9c6a-1e2d3f4b5c6d";
      const setModel = (model: string | null) => request(ctx.app).put(`/v1/projects/${projectId}/agents/qaTester`).send({ model }).expect(204);
      const settleFirst = async () => {
        await launch({ mode: "free" }).expect(201);
        qaTester("run-model", "turn-ended", reportText(REPORT));
        await ctx.watch().tick();
      };

      it("starts the qa-tester on the model named, « Modèle du qa-tester » left as it is", async () => {
        // Act
        await launch({ mode: "free", model: "sonnet" }).expect(201);

        // Assert
        expect(ctx.launches.map((l) => l.model)).toEqual(["sonnet"]);
        expect(await ctx.db.select().from(appSettings).where(eq(appSettings.key, "agentModels"))).toEqual([]);
      });

      it("runs a recette naming none on « Modèle du qa-tester »", async () => {
        // Arrange
        await setModel("haiku");

        // Act
        await launch({ mode: "free" }).expect(201);

        // Assert
        expect(ctx.launches.map((l) => l.model)).toEqual(["haiku"]);
      });

      it("resumes the qa-tester, with no option, for a recette naming its own model", async () => {
        // Arrange
        await setModel("haiku");
        await settleFirst();

        // Act
        const res = await launch({ mode: "targeted", request: "Le total", model: "haiku" });
        expect(res.status).toBe(201);

        // Assert
        expect(ctx.launches).toHaveLength(1);
        expect(ctx.resumes).toHaveLength(1);
        expect(Object.keys(ctx.resumes[0] ?? {}).sort()).toEqual(["cwd", "prompt", "sessionId"]);
      });

      it("starts a new qa-tester on another model than its own, the old one archived, never resumed with an option", async () => {
        // Arrange
        await settleFirst();
        ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-9999", sessionId: NEW_QA }));

        // Act
        const res = await launch({ mode: "targeted", request: "Le total", model: "sonnet" });

        // Assert
        expect(res.status).toBe(201);
        expect(ctx.resumes).toEqual([]);
        expect(ctx.launches.map((l) => l.model)).toEqual(["opus", "sonnet"]);
        const [state] = await ctx.db.select().from(appSettings).where(eq(appSettings.key, "qaTesters"));
        expect(state?.value).toEqual({ [projectId]: { sessionId: NEW_QA, predecessors: [], model: "sonnet" } });
        expect((await ctx.db.select().from(qaRuns)).find((r) => r.request === "Le total")?.agentSessionId).toBe(NEW_QA);
        expect((await ctx.db.select().from(sessionArchives)).map((a) => a.sessionId)).toEqual([LAUNCHED_SESSION_ID]);
      });

      it.each([
        ["naming the agent's own model", { model: "opus" }],
        ["naming none", {}],
      ])("runs the recette after an override on the agent's own model again, %s: a new qa-tester, the override's archived", async (_name, body) => {
        // Arrange
        await launch({ mode: "free", model: "sonnet" }).expect(201);
        qaTester("run-override", "turn-ended", reportText(REPORT));
        await ctx.watch().tick();
        ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-9999", sessionId: NEW_QA }));

        // Act
        await launch({ mode: "free", ...body }).expect(201);

        // Assert
        expect(ctx.resumes).toEqual([]);
        expect(ctx.launches.map((l) => l.model)).toEqual(["sonnet", "opus"]);
        expect((await ctx.db.select().from(sessionArchives)).map((a) => a.sessionId)).toEqual([LAUNCHED_SESSION_ID]);
      });

      it("refuses an unknown model with 400", async () => {
        // Act, Assert
        await launch({ mode: "free", model: "gpt" }).expect(400);
        expect(ctx.launches).toEqual([]);
      });
    });

    it("answers 502 and records nothing when Claude Code names no session", async () => {
      // Arrange
      ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: null, sessionId: null }));

      // Act
      const res = await launch({ mode: "free" });

      // Assert
      expect(res.status).toBe(502);
      expect((res.body as ProblemDetails).code).toBe("agent_unnamed");
      expect(await ctx.db.select().from(qaRuns)).toEqual([]);
    });
  });

  describe("GET /v1/projects/:id/qa-runs", () => {
    it("returns an empty list for a project with no recette", async () => {
      // Act
      const runs = await list();

      // Assert
      expect(runs).toEqual([]);
    });

    it("returns 404 for an unknown project", async () => {
      // Act
      const res = await request(ctx.app).get("/v1/projects/nope/qa-runs");

      // Assert
      expect(res.status).toBe(404);
    });

    it("gives each recette its state, newest first, and its counts once reported", async () => {
      // Arrange
      const reported = await recette("job-done", reportText(REPORT), { launchedAt: new Date("2026-01-01T06:00:00.000Z") });
      const malformed = await recette("job-done", reportText("{ oups"), { launchedAt: new Date("2026-01-01T05:00:00.000Z") });
      const stopped = await recette("stopped", "Je n’ai pas pu finir.", { launchedAt: new Date("2026-01-01T04:00:00.000Z") });
      const working = await recette("working", null, { launchedAt: new Date("2026-01-01T03:00:00.000Z") });
      const turnEnded = await recette("turn-ended", "Une question ?", { launchedAt: new Date("2026-01-01T02:00:00.000Z") });
      const gone = await recette(null, null, { launchedAt: new Date("2026-01-01T01:00:00.000Z") });
      await recette("job-done", reportText(REPORT), { projectId: "another-project" });
      ctx.clock.set("2026-01-01T07:00:00.000Z");

      // Act
      const runs = await list();

      // Assert
      expect(runs.map((r) => [r.sessionId, r.state, r.isMalformed])).toEqual([
        [reported.sessionId, "reported", false],
        [malformed.sessionId, "no-report", true],
        [stopped.sessionId, "no-report", false],
        [working.sessionId, "running", false],
        [turnEnded.sessionId, "running", false],
        [gone.sessionId, "no-report", false],
      ]);
      expect(runs[0]?.counts).toEqual({ passed: 1, failed: 1, blocked: 1 });
      expect(runs[1]?.counts).toBeNull();
    });

    it("reads a recette whose session is not listed yet as running while just launched, with no report once past 5 minutes", async () => {
      // Arrange
      await recette(null, null, { launchedAt: new Date("2026-01-01T00:00:00.000Z") });
      ctx.clock.set("2026-01-01T00:04:59.000Z");

      // Act
      const [young] = await list();
      ctx.clock.set("2026-01-01T00:05:00.000Z");
      const [old] = await list();

      // Assert
      expect(young?.state).toBe("running");
      expect(old?.state).toBe("no-report");
    });

    it("reads a well-formed report as reported whatever the session's state", async () => {
      // Arrange
      await recette("turn-ended", reportText(REPORT));

      // Act
      const [run] = await list();

      // Assert
      expect(run?.state).toBe("reported");
    });
  });

  describe("GET /v1/projects/:id/qa-runs/:sessionId", () => {
    it("returns the report's checks in the order written, none handed", async () => {
      // Arrange
      const run = await recette("job-done", reportText(REPORT));

      // Act
      const res = await detail(run.sessionId);

      // Assert
      expect(res.status).toBe(200);
      const body = qaRunDetailSchema.parse(res.body);
      expect(body.report?.summary).toBe(REPORT.summary);
      expect(body.report?.checks.map((c) => [c.title, c.verdict, c.severity, c.handedAt])).toEqual([
        ["Code promo", "passed", null, null],
        ["Total", "failed", "major", null],
        ["Paiement", "blocked", null, null],
      ]);
    });

    it("returns a recette with no report as such", async () => {
      // Arrange
      const run = await recette("job-done", reportText("{ oups"));

      // Act
      const body = qaRunDetailSchema.parse((await detail(run.sessionId).expect(200)).body);

      // Assert
      expect(body).toMatchObject({ state: "no-report", isMalformed: true, report: null });
    });

    it("returns 404 for a recette of another project", async () => {
      // Arrange
      const run = await recette("job-done", reportText(REPORT), { projectId: "another-project" });

      // Act
      const res = await detail(run.sessionId);

      // Assert
      expect(res.status).toBe(404);
    });
  });

  describe("POST /v1/projects/:id/qa-runs/:sessionId/checks/:index/hand-off", () => {
    it("hands a « KO » check to the dev agent once, asked to reproduce it first, with the recette's session", async () => {
      // Arrange
      await recordDevAgent();
      const run = await recette("job-done", reportText(REPORT));

      // Act
      const res = await handOff(run.sessionId, 1);
      const again = await handOff(run.sessionId, 1);

      // Assert
      expect(res.status).toBe(202);
      expect(res.body).toEqual({ devAgentId: DEV_ID, isHeld: false });
      expect(again.status).toBe(409);
      expect((again.body as ProblemDetails).code).toBe("already_handed");
      const [queue] = await ctx.db.select().from(appSettings).where(eq(appSettings.key, "orchestratorEvents"));
      const events = (queue?.value as Record<string, { work: { request: string } }[]>)[DEV_ID] ?? [];
      expect(events).toHaveLength(1);
      expect(events[0]?.work.request).toContain("« Total »");
      expect(events[0]?.work.request).toContain("Reproduce it first");
      expect(events[0]?.work.request).toContain(run.sessionId);
      expect(events[0]?.work.request).toContain("Le total ignore la remise");
      const body = qaRunDetailSchema.parse((await detail(run.sessionId).expect(200)).body);
      expect(body.report?.checks[1]?.handedAt).toBe("2026-01-01T00:00:00.000Z");
    });

    it("refuses a check that is no « KO » with 409, and an index past the report with 404", async () => {
      // Arrange
      await recordDevAgent();
      const run = await recette("job-done", reportText(REPORT));

      // Act
      const passed = await handOff(run.sessionId, 0);
      const missing = await handOff(run.sessionId, 7);

      // Assert
      expect(passed.status).toBe(409);
      expect((passed.body as ProblemDetails).code).toBe("qa_check_not_failed");
      expect(missing.status).toBe(404);
      expect(await ctx.db.select().from(qaHandoffs)).toEqual([]);
    });

    it("refuses with 409 when the project has no dev agent, the check left to hand", async () => {
      // Arrange
      const run = await recette("job-done", reportText(REPORT));

      // Act
      const res = await handOff(run.sessionId, 1);

      // Assert
      expect(res.status).toBe(409);
      expect((res.body as ProblemDetails).code).toBe("no_dev_agent");
      expect(await ctx.db.select().from(qaHandoffs)).toEqual([]);
    });
  });
});
