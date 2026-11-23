import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { appSettings } from "../../src/features/settings/settings.table.js";
import { todoItemSchema } from "../../src/features/todos/todos.schema.js";
import { buildProjectFile, rootKeyOf } from "../factories.js";
import { createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

// `todo` BR-01 to BR-05, `workbench` FR-19 to FR-23: the project's to-do list, its launch and the idea conversion.

const slash = (path: string) => path.replace(/\\/g, "/");
const DEV_ID = LAUNCHED_SESSION_ID;

describe("todos", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let root: string;
  let id: string;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
    root = slash(ctx.code.repo("ledger-api"));
    id = rootKeyOf(root);
    ctx.seed.project(buildProjectFile({ root }));
  });

  const writeFile = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  const readFile = (path: string) => readFileSync(join(root, path), "utf8");
  const add = (body: object) => request(ctx.app).post(`/v1/projects/${id}/todos`).send(body);
  const list = async () => (await request(ctx.app).get(`/v1/projects/${id}/todos`).expect(200)).body as { items: unknown[] };
  const recordDevAgent = () => ctx.db.insert(appSettings).values({ key: "devAgents", value: { [id]: { sessionId: DEV_ID, predecessors: [] } } });
  const queued = async () => {
    const [row] = await ctx.db.select().from(appSettings).where(eq(appSettings.key, "orchestratorEvents"));
    return (row?.value ?? {}) as Record<string, unknown[]>;
  };

  describe("list, add, edit, delete", () => {
    it("reads an absent file as no item, adds one at the end, 201, its size estimated", async () => {
      // Act
      const empty = await list();
      const res = await add({ title: "Filtre par branche", description: "Dans la liste" });
      ctx.todoRuns[0]?.resolve({ answer: '{"size":"M","weekly":2,"fiveHour":30}', model: "haiku", durationMs: 5, tokens: null });

      // Assert
      expect(empty).toEqual({ items: [] });
      expect(res.status).toBe(201);
      expect(todoItemSchema.parse(res.body)).toMatchObject({ title: "Filtre par branche", description: "Dans la liste", size: null, isEstimating: true, launchedOn: null });
      expect(ctx.todoRuns).toHaveLength(1);
      expect(readFile(".planning/todo.md")).toContain("## Filtre par branche");
    });

    it("refuses an empty, multi-line or too long title, and a too long description, with 400; no such project with 404", async () => {
      // Act
      const results = await Promise.all([
        add({ title: " " }),
        add({ title: "a\nb" }),
        add({ title: "a".repeat(201) }),
        add({ title: "ok", description: "a".repeat(4001) }),
        request(ctx.app).post("/v1/projects/nope/todos").send({ title: "ok" }),
      ]);

      // Assert
      expect(results.map((r) => r.status)).toEqual([400, 400, 400, 400, 404]);
      expect(existsSync(join(root, ".planning/todo.md"))).toBe(false);
    });

    it("edits the title and description, sets a size by hand as chosen, and deletes; a gone item is 404", async () => {
      // Arrange
      const { body: item } = await add({ title: "Filtre" });
      const path = `/v1/projects/${id}/todos/${String(item.id)}`;

      // Act
      const edited = await request(ctx.app).patch(path).send({ title: "Filtre par branche", description: "Détail" });
      const sized = await request(ctx.app).patch(path).send({ size: "XL" });
      const written = readFile(".planning/todo.md");
      const empty = await request(ctx.app).patch(path).send({});
      const removed = await request(ctx.app).delete(path);
      const gone = await Promise.all([request(ctx.app).patch(path).send({ size: "S" }), request(ctx.app).delete(path), request(ctx.app).post(`${path}/launch`)]);

      // Assert
      expect(edited.status).toBe(200);
      expect(edited.body).toMatchObject({ title: "Filtre par branche", description: "Détail" });
      expect(sized.body).toMatchObject({ size: "XL", weeklyPercent: null, fiveHourPercent: null, duration: null, isSizeChosen: true });
      expect(written).toContain("## Filtre par branche");
      expect(written).toContain("- Size: XL · chosen");
      expect(written).toContain("Détail");
      expect(empty.status).toBe(400);
      expect(removed.status).toBe(204);
      expect(await list()).toEqual({ items: [] });
      expect(gone.map((r) => r.status)).toEqual([404, 404, 404]);
    });
  });

  describe("launch", () => {
    it("hands the item to the dev agent, records the day, and refuses a second launch with 409 already_launched", async () => {
      // Arrange
      await recordDevAgent();
      ctx.clock.set("2026-11-19T10:00:00.000Z");
      const { body: item } = await add({ title: "Filtre", description: "Par branche" });
      const path = `/v1/projects/${id}/todos/${String(item.id)}/launch`;

      // Act
      const launched = await request(ctx.app).post(path);
      const again = await request(ctx.app).post(path);

      // Assert
      expect(launched.status).toBe(200);
      expect(launched.body).toMatchObject({ id: item.id, launchedOn: "2026-11-19", isHeld: false });
      expect(readFile(".planning/todo.md")).toContain("- Launched: 2026-11-19");
      expect(await queued()).toEqual({ [DEV_ID]: [{ work: { request: "Filtre: Par branche", bugId: null, origin: { kind: "todo", key: item.id, projectId: id } } }] });
      expect([again.status, again.body.code]).toEqual([409, "already_launched"]);
    });

    it("counts a launch in flight as launched: two clicks at once hand the item once", async () => {
      // Arrange
      await recordDevAgent();
      const { body: item } = await add({ title: "Filtre" });
      const path = `/v1/projects/${id}/todos/${String(item.id)}/launch`;

      // Act
      const results = await Promise.all([request(ctx.app).post(path), request(ctx.app).post(path)]);

      // Assert
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      expect(results.find((r) => r.status === 409)?.body.code).toBe("already_launched");
      expect(Object.values(await queued()).flat()).toHaveLength(1);
    });

    it("hands the title alone when the item has no description", async () => {
      // Arrange
      await recordDevAgent();
      const { body: item } = await add({ title: "Filtre" });

      // Act
      await request(ctx.app).post(`/v1/projects/${id}/todos/${String(item.id)}/launch`).expect(200);

      // Assert
      expect(await queued()).toEqual({ [DEV_ID]: [{ work: { request: "Filtre", bugId: null, origin: { kind: "todo", key: item.id, projectId: id } } }] });
    });

    it("answers isHeld while the dev agent is switched off, the item launched all the same", async () => {
      // Arrange
      await recordDevAgent();
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
      await request(ctx.app).put(`/v1/projects/${id}/agents/devAgent`).send({ isEnabled: false });
      const { body: item } = await add({ title: "Filtre" });

      // Act
      const res = await request(ctx.app).post(`/v1/projects/${id}/todos/${String(item.id)}/launch`).expect(200);

      // Assert
      expect(res.body).toMatchObject({ isHeld: true, launchedOn: expect.any(String) as unknown });
    });

    it("refuses with 409 no_dev_agent while the project has none, the item left unlaunched", async () => {
      // Arrange
      const { body: item } = await add({ title: "Filtre" });

      // Act
      const res = await request(ctx.app).post(`/v1/projects/${id}/todos/${String(item.id)}/launch`);

      // Assert
      expect([res.status, res.body.code]).toEqual([409, "no_dev_agent"]);
      expect(readFile(".planning/todo.md")).not.toMatch(/^- Launched:/m);
    });
  });

  describe("idea conversion", () => {
    const IDEAS = "# Ideas\r\n\r\n## app\r\n\r\n- 2026-10-20 — **Dark theme:** a dark theme.\r\n- 2026-10-21 — just a sentence with no title at all, long enough to be cut somewhere before its end for sure.\r\n\r\n## web\r\n\r\n- 2026-10-22 — **Other:** kept.\r\n";
    const convert = (body: object) => request(ctx.app).post(`/v1/projects/${id}/ideas/convert`).send(body);

    it("adds an item from the idea, 201, then removes the idea's line alone", async () => {
      // Arrange
      writeFile(".planning/ideas.md", IDEAS);

      // Act
      const titled = await convert({ scope: "app", date: "2026-10-20", title: "Dark theme", text: "a dark theme." });
      const untitled = await convert({ scope: "app", date: "2026-10-21", title: null, text: "just a sentence with no title at all, long enough to be cut somewhere before its end for sure." });

      // Assert
      expect(titled.status).toBe(201);
      expect(titled.body).toMatchObject({ title: "Dark theme", description: "a dark theme.", isEstimating: true });
      expect(untitled.body.title).toBe("just a sentence with no title at all, long enough to be cut somewhere before…");
      expect(readFile(".planning/ideas.md")).toBe("# Ideas\r\n\r\n## app\r\n\r\n\r\n## web\r\n\r\n- 2026-10-22 — **Other:** kept.\r\n");
      expect((await list()).items).toHaveLength(2);
    });

    it("refuses an idea no longer in the file with 404, writing nothing", async () => {
      // Arrange
      writeFile(".planning/ideas.md", IDEAS);

      // Act
      const res = await convert({ scope: "web", date: "2026-10-20", title: "Dark theme", text: "a dark theme." });

      // Assert
      expect(res.status).toBe(404);
      expect(readFile(".planning/ideas.md")).toBe(IDEAS);
      expect(existsSync(join(root, ".planning/todo.md"))).toBe(false);
    });
  });

  // `project` BR-09: the multi-action input's « Idée ».
  describe("idea append", () => {
    const LONG = "just a sentence with no title at all, long enough to be cut somewhere before its end for sure.";
    const append = (body: object, project = id) => request(ctx.app).post(`/v1/projects/${project}/ideas`).send(body);

    it("appends a short text at the end of the app section, 201, the rest of the file and its line endings kept", async () => {
      // Arrange
      writeFile(".planning/ideas.md", "# Ideas\r\n\r\n## app\r\n\r\n- 2026-10-20 — **Dark theme:** a dark theme.\r\n\r\n## web\r\n\r\n- 2026-10-22 — **Other:** kept.\r\n");

      // Act
      const res = await append({ text: "  a quick idea  " });

      // Assert
      expect(res.status).toBe(201);
      expect(res.body).toEqual({ scope: "app", date: "2026-01-01", title: null, text: "a quick idea" });
      expect(readFile(".planning/ideas.md")).toBe("# Ideas\r\n\r\n## app\r\n\r\n- 2026-10-20 — **Dark theme:** a dark theme.\r\n- 2026-01-01 — a quick idea\r\n\r\n## web\r\n\r\n- 2026-10-22 — **Other:** kept.\r\n");
    });

    it("titles a long text with its cut, folds its newlines, and adds the app section at the bottom when absent", async () => {
      // Arrange
      writeFile(".planning/ideas.md", "# Ideas\n\n## web\n\n- 2026-10-22 — **Other:** kept.\n");
      const text = LONG.replace("title at all, ", "title at all,\r\n\r\n");

      // Act
      const res = await append({ text });

      // Assert
      const title = "just a sentence with no title at all, long enough to be cut somewhere before…";
      expect(res.body).toEqual({ scope: "app", date: "2026-01-01", title, text: LONG });
      expect(readFile(".planning/ideas.md")).toBe(`# Ideas\n\n## web\n\n- 2026-10-22 — **Other:** kept.\n\n## app\n\n- 2026-01-01 — **${title}:** ${LONG}\n`);
      expect((await request(ctx.app).get(`/v1/projects/${id}/ideas`).expect(200)).body.ideas).toContainEqual(res.body);
    });

    it("fills an empty app section under its heading", async () => {
      // Arrange
      writeFile(".planning/ideas.md", "# Ideas\n\n## app\n\n## web\n");

      // Act
      await append({ text: "second" }).expect(201);

      // Assert
      expect(readFile(".planning/ideas.md")).toBe("# Ideas\n\n## app\n\n- 2026-01-01 — second\n\n## web\n");
    });

    it("creates the file with its heading when absent", async () => {
      // Act
      await append({ text: "first" }).expect(201);

      // Assert
      expect(readFile(".planning/ideas.md")).toBe("# Ideas\n\n## app\n\n- 2026-01-01 — first\n");
    });

    it("refuses a blank or too long text with 400, an unknown project with 404, writing nothing", async () => {
      // Act
      const results = await Promise.all([append({ text: "  " }), append({ text: "a".repeat(2001) }), append({}), append({ text: "ok" }, "nope")]);

      // Assert
      expect(results.map((r) => r.status)).toEqual([400, 400, 400, 404]);
      expect(existsSync(join(root, ".planning/ideas.md"))).toBe(false);
    });

    it("refuses with 503 ideas_unreadable a file that exists but cannot be read, never writing over it", async () => {
      // Arrange: a folder in the file's place fails the read with EISDIR, not ENOENT
      mkdirSync(join(root, ".planning/ideas.md"), { recursive: true });

      // Act
      const res = await append({ text: "lost?" });

      // Assert
      expect(res.status).toBe(503);
      expect(res.body.code).toBe("ideas_unreadable");
      expect(statSync(join(root, ".planning/ideas.md")).isDirectory()).toBe(true);
    });
  });
});
