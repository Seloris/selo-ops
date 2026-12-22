import request from "supertest";
import { describe, expect, it } from "vitest";
import { sessionOrchestrators } from "../../src/features/sessions/sessions.table.js";
import { createAppSettingsRepository } from "../../src/features/settings/settings.repository.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { createTestContext } from "../setup.js";

// `dev-agent` BR-19: which project is Selo Ops' own when the export does not list the checkout the API runs from.
const DEV_AGENT_ID = "1b7e4c2a-3d5f-4a69-8c0e-2f1a9b3c4d5e";
const SESSION_ID = "aa27189d-4b1c-4e7a-9f3d-2c6e8b0d5a17";
const slash = (path: string) => path.replace(/\\/g, "/");

// The API running from `seloOpsRoot`; the only dev agent is that of the listed project `base`, a session in another one.
const setup = async (seloOpsRoot: string, base: string) => {
  const ctx = await createTestContext({ seloOpsRoot });
  const [baseId, otherId] = [base, "ledger-api"].map((name) => {
    const root = slash(ctx.code.repo(name));
    ctx.seed.project(buildProjectFile({ root }));
    if (name !== base) ctx.seed.session(buildSessionFile({ sessionId: SESSION_ID, root, current: buildRun({ phase: "turn-ended" }) }));
    return rootKeyOf(root);
  }) as [string, string];
  await ctx.db.insert(sessionOrchestrators).values({ sessionId: DEV_AGENT_ID, request: "Agent dev", launchedAt: ctx.clock.now() });
  await createAppSettingsRepository(ctx.db).write("devAgents", { [baseId]: { sessionId: DEV_AGENT_ID, predecessors: [] } });
  const tool = (name: string, body: object) => request(ctx.app).post(`/v1/agent-tools/${name}`).set("X-Selo-Session-Id", DEV_AGENT_ID).send(body);
  return { ctx, baseId, read: await tool("read_conversation", { childId: SESSION_ID }), list: await tool("list_sessions", { projectId: otherId }) };
};

describe("Selo Ops' own project, its checkout not listed", () => {
  it("is the base checkout's of the worktree the API runs from, its dev agent told so at its start", async () => {
    // Act
    const { ctx, baseId, read, list } = await setup("selo-ops/.claude/worktrees/due-date", "selo-ops");

    // Assert
    expect(read.status).toBe(200);
    expect(list.body).toMatchObject({ total: 1, sessions: [{ id: SESSION_ID }] });

    // Act
    await createAppSettingsRepository(ctx.db).write("devAgents", {});
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
    await request(ctx.app).post(`/v1/projects/${baseId}/dev-agent`).expect(200);

    // Assert
    expect(ctx.launches[0]?.command).toContain("Your project is Selo Ops' own");
  });

  it.each([
    ["outside any listed checkout", "elsewhere/selo-ops"],
    ["in a folder a listed project merely holds", "workspace/selo-ops"],
    ["in a worktree of a checkout a listed project merely holds", "workspace/selo-ops/.claude/worktrees/due-date"],
  ])("is none %s", async (_, seloOpsRoot) => {
    // Act
    const { read, list } = await setup(seloOpsRoot, "workspace");

    // Assert
    expect([read.status, (read.body as ProblemDetails).code]).toEqual([403, "not_your_child"]);
    expect([list.status, (list.body as ProblemDetails).code]).toEqual([403, "not_your_project"]);
  });
});
