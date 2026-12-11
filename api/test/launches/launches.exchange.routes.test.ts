import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { BackgroundJob } from "../../src/features/launches/launches.launcher.js";
import { FIRST_PROMPT_MAX } from "../../src/features/launches/launches.prompt.js";
import { sessionsListSchema } from "../../src/features/sessions/sessions.schema.js";
import { sessionOrchestrators, sessionParents } from "../../src/features/sessions/sessions.table.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildProjectFile, buildSessionFile, rootKeyOf } from "../factories.js";
import { createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

// sessions-live FR-96, `session` BR-43: an orchestrator started from a free session's exchange, read from that session's
// own transcript (a fake launcher here, never `claude`).

const slash = (path: string) => path.replace(/\\/g, "/");
const UNKNOWN_ID = "00000000-0000-4000-8000-999999999999";

const person = (text: string) => ({ type: "user", timestamp: "2026-11-17T09:00:00.000Z", message: { role: "user", content: text } });
let replyCount = 0;
const claude = (...content: unknown[]) => {
  replyCount += 1;
  return { type: "assistant", timestamp: "2026-11-17T09:01:00.000Z", message: { id: `msg_${String(replyCount)}`, model: "claude-opus-5-5", role: "assistant", content, stop_reason: "end_turn" } };
};

describe("POST /v1/projects/:id/sessions — from a free session's exchange", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let root: string;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
    root = slash(ctx.code.repo("ledger-api"));
    ctx.seed.project(buildProjectFile({ root }));
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
  });

  const freeSession = (lines: unknown[], folder = root) => {
    const file = buildSessionFile({ root: folder });
    const transcriptPath = ctx.seed.transcript("free-folder", file.sessionId, lines);
    ctx.seed.session({ ...file, transcriptPath });
    return file.sessionId;
  };
  const launch = (extra: object = {}) =>
    request(ctx.app)
      .post(`/v1/projects/${rootKeyOf(root)}/sessions`)
      .send({ folder: root, command: "Mets en œuvre ce que l'échange a conclu", title: "Mets en œuvre ce que l'échange a conclu", isAutoMode: true, isOrchestrator: true, ...extra });
  const firstPrompt = () => ctx.launches[0]?.command ?? "";

  it("puts the request first, then the exchange's texts in order, then the orchestrator instructions", async () => {
    // Arrange
    const id = freeSession([
      person("Faut-il garder le cache des projets ?"),
      claude({ type: "text", text: "Oui, mais invalidé à chaque landing." }, { type: "tool_use", id: "t1", name: "Read", input: { file_path: "api/src/secret-tool-target.ts" } }),
      { type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "TOOL OUTPUT" }] } },
      person("<pasted_content>PASTED BLOCK</pasted_content>D'accord, on fait ça."),
    ]);

    // Act
    const res = await launch({ freeSessionId: id });

    // Assert
    expect(res.status).toBe(201);
    const prompt = firstPrompt();
    const request = prompt.indexOf("Mets en œuvre");
    const asked = prompt.indexOf("Person: Faut-il garder le cache des projets ?");
    const answered = prompt.indexOf("Claude: Oui, mais invalidé à chaque landing.");
    const agreed = prompt.indexOf("Person: D'accord, on fait ça.");
    const instructions = prompt.indexOf("Selo Ops' orchestrator instructions");
    expect(request).toBe(0);
    expect([asked, answered, agreed, instructions].every((i, n, all) => i > (n === 0 ? request : (all[n - 1] ?? 0)))).toBe(true);
    expect(prompt).toContain(`free session ${id}`);
    expect(prompt).not.toContain("secret-tool-target");
    expect(prompt).not.toContain("TOOL OUTPUT");
    expect(prompt).not.toContain("PASTED BLOCK");
    expect(prompt).not.toContain("is cut");
  });

  it("keeps the newest of a long exchange within 10 000 characters, the cut naming the session to read the rest", async () => {
    // Arrange
    const lines = Array.from({ length: 60 }, (_, i) => (i % 2 === 0 ? person(`Question ${String(i)} ${"x".repeat(400)}`) : claude({ type: "text", text: `Answer ${String(i)} ${"y".repeat(400)}` })));
    const id = freeSession(lines);

    // Act
    const res = await launch({ freeSessionId: id });

    // Assert
    expect(res.status).toBe(201);
    const prompt = firstPrompt();
    const exchange = prompt.slice(prompt.indexOf("The exchange of the free session"), prompt.indexOf("Selo Ops' orchestrator instructions"));
    expect(exchange.length).toBeLessThanOrEqual(10_000);
    expect(exchange).toContain("Answer 59");
    expect(exchange).not.toContain("Question 0 ");
    expect(exchange).toMatch(new RegExp(`read_conversation, arguments \\{"childId":"${id}","before":\\d+\\}`));
  });

  it("keeps the whole first prompt under the command line's budget with a long request", async () => {
    // Arrange
    const id = freeSession(Array.from({ length: 40 }, (_, i) => person(`"quoted" \\ ${String(i)} ${"z".repeat(600)}`)));

    // Act
    const res = await launch({ freeSessionId: id, command: "w".repeat(19_000) });

    // Assert
    expect(res.status).toBe(201);
    const prompt = firstPrompt();
    expect(prompt.length + (prompt.match(/["\\]/g)?.length ?? 0)).toBeLessThan(FIRST_PROMPT_MAX);
    expect(prompt).toContain("Selo Ops' orchestrator instructions");
  });

  it("refuses with 400 a request that leaves no room for the exchange on the command line", async () => {
    // Arrange
    const id = freeSession([person("On garde le cache ?")]);

    // Act
    const res = await launch({ freeSessionId: id, command: '"'.repeat(20_000) });

    // Assert
    expect(res.status).toBe(400);
    expect((res.body as ProblemDetails).code).toBe("exchange_no_room");
    expect(ctx.launches).toEqual([]);
  });

  it("takes a free session started in a folder of the project's checkout", async () => {
    // Arrange
    const id = freeSession([person("Depuis le dossier api")], `${root}/api`);

    // Act
    const res = await launch({ freeSessionId: id });

    // Assert
    expect(res.status).toBe(201);
  });

  it("records the free session as the orchestrator's embedded child, listed with that parent, the orchestrator with none", async () => {
    // Arrange
    const id = freeSession([person("On garde le cache ?")]);

    // Act
    await launch({ freeSessionId: id }).expect(201);

    // Assert
    expect(await ctx.db.select().from(sessionParents)).toEqual([{ sessionId: id, parentId: LAUNCHED_SESSION_ID, how: "embedded", linkedAt: ctx.clock.now() }]);
    const sessions = sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body).sessions;
    expect(sessions.find((s) => s.id === id)?.parentId).toBe(LAUNCHED_SESSION_ID);
    expect(sessions.find((s) => s.id === LAUNCHED_SESSION_ID)?.parentId).toBeNull();
    expect(firstPrompt()).toContain("now listed as your child");
    expect(firstPrompt()).toContain("the free session whose exchange you were given aside");
  });

  it("keeps a free session's parent, and still starts the orchestrator", async () => {
    // Arrange
    const id = freeSession([person("On garde le cache ?")]);
    await ctx.db.insert(sessionParents).values({ sessionId: id, parentId: UNKNOWN_ID, how: "named", linkedAt: ctx.clock.now() });

    // Act
    const res = await launch({ freeSessionId: id });

    // Assert
    expect(res.status).toBe(201);
    expect(await ctx.db.select().from(sessionParents)).toEqual([{ sessionId: id, parentId: UNKNOWN_ID, how: "named", linkedAt: ctx.clock.now() }]);
  });

  it("links nothing when the launch did not return the orchestrator's session id", async () => {
    // Arrange
    const id = freeSession([person("On garde le cache ?")]);
    ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-1234", sessionId: null }));

    // Act
    await launch({ freeSessionId: id }).expect(201);

    // Assert
    expect(await ctx.db.select().from(sessionParents)).toEqual([]);
  });

  it("links no cycle when the launch also names the free session as the orchestrator's parent", async () => {
    // Arrange
    const id = freeSession([person("On garde le cache ?")]);

    // Act
    await launch({ freeSessionId: id, source: { sessionId: id, runId: "run-1" } }).expect(201);

    // Assert
    expect(await ctx.db.select().from(sessionParents)).toEqual([{ sessionId: LAUNCHED_SESSION_ID, parentId: id, how: "next", linkedAt: ctx.clock.now() }]);
  });

  it("refuses a free session of another project with 400", async () => {
    // Arrange
    const other = slash(ctx.code.repo("harbor-mobile"));
    ctx.seed.project(buildProjectFile({ root: other }));
    const id = freeSession([person("Ailleurs")], other);

    // Act
    const res = await launch({ freeSessionId: id });

    // Assert
    expect(res.status).toBe(400);
    expect((res.body as ProblemDetails).code).toBe("exchange_other_project");
    expect(ctx.launches).toEqual([]);
  });

  it("refuses a free session whose transcript cannot be read with 400", async () => {
    // Arrange
    const file = buildSessionFile({ root, transcriptPath: null });
    ctx.seed.session(file);

    // Act
    const res = await launch({ freeSessionId: file.sessionId });

    // Assert
    expect(res.status).toBe(400);
    expect((res.body as ProblemDetails).code).toBe("exchange_unreadable");
    expect(ctx.launches).toEqual([]);
  });

  it("returns 404 for an unknown free session", async () => {
    // Act
    const res = await launch({ freeSessionId: UNKNOWN_ID });

    // Assert
    expect(res.status).toBe(404);
    expect(ctx.launches).toEqual([]);
  });

  it("hands the exchange to a launch that is no orchestrator, between its request and its options, the free session its child", async () => {
    // Arrange
    const id = freeSession([person("On garde le cache ?"), claude({ type: "text", text: "Oui — invalidé au landing." })]);

    // Act
    const res = await launch({ freeSessionId: id, isOrchestrator: false, command: "/selo-flow:pilot Mets en œuvre ce que l'échange a conclu --fastlane --worktree --questions none" });

    // Assert
    expect(res.status).toBe(201);
    const prompt = firstPrompt();
    expect(prompt.startsWith(`/selo-flow:pilot Mets en œuvre ce que l'échange a conclu\n\nThe exchange of the free session ${id}`)).toBe(true);
    expect(prompt).toContain("Claude: Oui — invalidé au landing.");
    expect(prompt.endsWith("\n\n--fastlane --worktree --questions none")).toBe(true);
    expect(prompt).not.toContain("Selo Ops' orchestrator instructions");
    expect(await ctx.db.select().from(sessionParents)).toEqual([{ sessionId: id, parentId: LAUNCHED_SESSION_ID, how: "embedded", linkedAt: ctx.clock.now() }]);
    expect(await ctx.db.select().from(sessionOrchestrators)).toEqual([]);
  });

  it("puts the exchange after a command with no option, such as a question's request", async () => {
    // Arrange
    const id = freeSession([person("On garde le cache ?")]);

    // Act
    await launch({ freeSessionId: id, isOrchestrator: false, command: "Pourquoi — en résumé — autonomous" }).expect(201);

    // Assert
    expect(firstPrompt().startsWith(`Pourquoi — en résumé — autonomous\n\nThe exchange of the free session ${id}`)).toBe(true);
  });

  it("leaves an orchestrator launched without a free session as before: the request, then the instructions", async () => {
    // Act
    await launch().expect(201);

    // Assert
    const prompt = firstPrompt();
    expect(prompt.startsWith("Mets en œuvre ce que l'échange a conclu\n\nSelo Ops' orchestrator instructions")).toBe(true);
    expect(prompt).not.toContain("The exchange of the free session");
    expect(await ctx.db.select().from(sessionParents)).toEqual([]);
  });
});
