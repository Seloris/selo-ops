import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { LaunchError } from "../../src/features/launches/launches.launcher.js";
import { sessionArchives, sessionOrchestrators } from "../../src/features/sessions/sessions.table.js";
import { questionSchema } from "../../src/features/questions/questions.schema.js";
import { refusedFoldersSchema, trustStepSchema } from "../../src/features/trust/trust.schema.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildProjectFile, buildSessionFile, rootKeyOf } from "../factories.js";
import { createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

// `project` BR-65, BR-66, `app` FR-47, FR-48: always on a temporary configuration file, a fake launcher and terminal.

const slash = (path: string) => path.replace(/\\/g, "/");
const PAGE = "http://127.0.0.1:5173";
const ORCHESTRATOR_ID = "4b2e8d10-7c3f-4a95-b6e1-0d9f2a7c5e38";
const ACCEPTED = { hasTrustDialogAccepted: true };

describe("a folder Claude Code does not trust", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let root: string;
  let projectId: string;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
    root = slash(realpathSync.native(ctx.code.repo("ledger-api")));
    projectId = rootKeyOf(root);
    ctx.seed.project(buildProjectFile({ root }));
    ctx.trust.write({ numStartups: 3, projects: {} });
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
  });

  const problemOf = (res: request.Response) => res.body as ProblemDetails;
  const codeOf = (res: request.Response) => problemOf(res).code;
  const launch = (overrides: object = {}) => request(ctx.app).post(`/v1/projects/${projectId}/sessions`).send({ folder: root, command: "Trie", title: "Trie", isAutoMode: true, ...overrides });
  const refusedId = async (res: request.Test) => problemOf(await res.expect(409)).untrusted?.id ?? "";
  const act = (id: string, action: string) => request(ctx.app).post(`/v1/refused-folders/${id}/${action}`).set("Origin", PAGE);
  const notices = async () => refusedFoldersSchema.parse((await request(ctx.app).get("/v1/refused-folders").expect(200)).body).folders;

  describe("a launch", () => {
    it("is refused before anything starts, its folder named, then starts once the person trusted it", async () => {
      // Act
      const refused = await launch();
      const { id = "" } = problemOf(refused).untrusted ?? {};
      await act(id, "trust").expect(204);
      const started = await launch();

      // Assert
      expect(refused.status).toBe(409);
      expect(problemOf(refused)).toMatchObject({ code: "folder_not_trusted", untrusted: { root } });
      expect(started.status).toBe(201);
      expect(ctx.launches).toHaveLength(1);
      expect(ctx.trust.read()).toEqual({ numStartups: 3, projects: { [root]: ACCEPTED } });
      expect(ctx.trust.names()).toEqual([".claude.json"]);
    });

    it("never counts a trusted parent, nor a mark in another case", async () => {
      // Arrange
      ctx.trust.write({ projects: { [root.slice(0, root.lastIndexOf("/"))]: ACCEPTED, [root.toUpperCase()]: ACCEPTED } });

      // Act
      const res = await launch();

      // Assert
      expect(codeOf(res)).toBe("folder_not_trusted");
      expect(ctx.launches).toEqual([]);
    });

    it("covers a worktree by its main checkout's mark or its own, and names the main checkout when neither is there", async () => {
      // Arrange
      const worktree = slash(realpathSync.native(ctx.code.worktree(root, "tag", "tag")));
      ctx.seed.project(buildProjectFile({ root: worktree, repo: `${root}/.git`, branch: "tag" }));

      // Act
      const refused = await launch({ folder: worktree });
      ctx.trust.write({ projects: { [worktree]: ACCEPTED } });
      const byOwn = await launch({ folder: worktree });
      ctx.trust.write({ projects: { [root]: ACCEPTED } });
      const byMain = await launch({ folder: worktree });

      // Assert
      expect(problemOf(refused)).toMatchObject({ untrusted: { root } });
      expect([byOwn.status, byMain.status]).toEqual([201, 201]);
    });

    it.each([["missing", null], ["broken", "{ projects"], ["of another shape", { projects: [] }]])("goes when the configuration is %s, Claude Code's own refusal then said the same way", async (_name, content) => {
      // Arrange
      if (content === null) rmSync(ctx.trust.file);
      else ctx.trust.write(content);

      // Act
      const started = await launch();
      ctx.answerLaunch(() => Promise.reject(new LaunchError("launch-failed", `Workspace not trusted. Run \`claude\` in ${root} once and accept the trust prompt, then retry.`)));
      const refused = await launch();
      const trusted = await act(problemOf(refused).untrusted?.id ?? "", "trust");

      // Assert
      expect(started.status).toBe(201);
      expect(refused.status).toBe(409);
      expect(problemOf(refused)).toMatchObject({ code: "folder_not_trusted", untrusted: { root } });
      expect([trusted.status, codeOf(trusted)]).toEqual([409, content === null ? "trust_config_missing" : "trust_config_unreadable"]);
    });

    it("keeps Claude Code's other failures as they are", async () => {
      // Arrange
      ctx.trust.write({ projects: { [root]: ACCEPTED } });
      ctx.answerLaunch(() => Promise.reject(new LaunchError("launch-failed", "Not logged in")));

      // Act
      const res = await launch();

      // Assert
      expect([res.status, codeOf(res)]).toEqual([502, "launch_failed"]);
      expect(await notices()).toEqual([]);
    });
  });

  describe("adding a project", () => {
    const add = (body: object) => request(ctx.app).post("/v1/projects").set("X-Trust-Step", "1").send({ kind: "existing", mode: "attached", isAutoMode: false, ...body });
    const codeDir = () => slash(realpathSync.native(ctx.code.dir));

    // `project` BR-67: nothing missing for a setup session, unless a test says so.
    beforeEach(() => {
      ctx.prerequisites.install("selo-flow");
      ctx.prerequisites.install("selo-feed");
    });

    it("keeps a new folder and its git init, then goes on from it as an existing one once trusted", async () => {
      // Arrange
      const path = `${codeDir()}/fresh/app`;

      // Act
      const refused = await add({ path, kind: "new" });
      const isKept = existsSync(join(path, ".git"));
      await act(problemOf(refused).untrusted?.id ?? "", "trust").expect(204);
      const added = await add({ path });

      // Assert
      expect(problemOf(refused)).toMatchObject({ code: "folder_not_trusted", untrusted: { root: path } });
      expect(isKept).toBe(true);
      expect(added.status).toBe(201);
      expect(added.body).toMatchObject({ outcome: "setup", session: { sessionId: LAUNCHED_SESSION_ID } });
      expect(ctx.launches).toHaveLength(1);
      expect(await notices()).toEqual([]);
    });

    it("keeps an empty folder's git init and takes a repository with no manifest as it is, both refused then set up", async () => {
      // Arrange
      const empty = slash(realpathSync.native(ctx.code.folder("empty")));
      const repo = slash(realpathSync.native(ctx.code.folder("plain-repo")));
      execFileSync("git", ["init", "-q", "-b", "trunk"], { cwd: repo });

      // Act
      const ids = [await refusedId(add({ path: empty, kind: "new" })), await refusedId(add({ path: repo }))];
      const isKept = existsSync(join(empty, ".git"));
      for (const id of ids) await act(id, "trust").expect(204);
      const added = [await add({ path: empty }), await add({ path: repo })];

      // Assert
      expect(isKept).toBe(true);
      expect(added.map((r) => r.status)).toEqual([201, 201]);
      expect(ctx.trust.read()).toMatchObject({ projects: { [empty]: ACCEPTED, [repo]: ACCEPTED } });
    });

    it("rescans a selo repository with no trust asked, its first launch refused, then started once trusted", async () => {
      // Arrange
      const path = slash(realpathSync.native(ctx.code.folder("selo-app")));
      execFileSync("git", ["init", "-q", "-b", "trunk"], { cwd: path });
      writeFileSync(join(path, "selo.yaml"), "name: selo-app\n");
      // Stands for the installed selo-feed, whose scan lists the project.
      const seloFeed = ctx.code.folder("selo-feed");
      mkdirSync(join(seloFeed, "scripts"));
      writeFileSync(join(seloFeed, "scripts", "ops.mjs"), "");
      ctx.prerequisites.install("selo-feed", seloFeed);
      const first = () => request(ctx.app).post(`/v1/projects/${rootKeyOf(path)}/sessions`).send({ folder: path, command: "Trie", title: "Trie", isAutoMode: true });

      // Act
      const added = await add({ path });
      const asked = await notices();
      ctx.seed.project(buildProjectFile({ root: path }));
      const refused = await first();
      const isStarted = ctx.launches.length > 0;
      await act(problemOf(refused).untrusted?.id ?? "", "trust").expect(204);
      const started = await first();

      // Assert
      expect(added.status).toBe(201);
      expect(added.body).toMatchObject({ outcome: "rescanned" });
      expect(asked).toEqual([]);
      expect(problemOf(refused)).toMatchObject({ code: "folder_not_trusted", untrusted: { root: path } });
      expect(isStarted).toBe(false);
      expect(started.status).toBe(201);
      expect(ctx.launches).toHaveLength(1);
    });

    it("starts nothing and keeps the folder when no trust is given", async () => {
      // Arrange
      const path = `${codeDir()}/declined`;

      // Act
      await add({ path, kind: "new" }).expect(409);
      const again = await add({ path });

      // Assert
      expect(codeOf(again)).toBe("folder_not_trusted");
      expect(existsSync(join(path, ".git"))).toBe(true);
      expect(ctx.launches).toEqual([]);
      expect(ctx.trust.read()).toEqual({ numStartups: 3, projects: {} });
    });

    it("says a missing prerequisite before the trust, and keeps nothing of the folder", async () => {
      // Arrange
      const path = `${codeDir()}/unsigned`;
      // git's identity is there before the add, and missing in the folder once initialised.
      ctx.prerequisites.answerGit(() => ({ hasEmail: !existsSync(join(path, ".git")) }));

      // Act
      const res = await add({ path, kind: "new" });

      // Assert
      expect([res.status, codeOf(res)]).toEqual([409, "prerequisites_missing"]);
      expect(existsSync(path)).toBe(false);
      expect(await notices()).toEqual([]);
    });

    it("keeps the folder on Claude Code's own refusal, and undoes it on any other failure", async () => {
      // Arrange
      ctx.trust.write("{ broken");
      const [refusedPath, failedPath] = [`${codeDir()}/refused`, `${codeDir()}/failed`];

      // Act
      ctx.answerLaunch(() => Promise.reject(new LaunchError("launch-failed", "Workspace not trusted.")));
      const refused = await add({ path: refusedPath, kind: "new" });
      ctx.answerLaunch(() => Promise.reject(new LaunchError("launch-failed", "Not logged in")));
      const failed = await add({ path: failedPath, kind: "new" });

      // Assert
      expect([codeOf(refused), codeOf(failed)]).toEqual(["folder_not_trusted", "launch_failed"]);
      expect([existsSync(refusedPath), existsSync(failedPath)]).toEqual([true, false]);
    });
  });

  it("archives nothing on a recreation refused", async () => {
    // Arrange
    const file = buildSessionFile({ root, status: "ended" });
    const transcriptPath = ctx.seed.transcript("old", file.sessionId, [{ type: "user", timestamp: "2026-11-17T09:00:00.000Z", message: { role: "user", content: "Trie" } }]);
    ctx.seed.session({ ...file, transcriptPath });

    // Act
    const res = await request(ctx.app).post(`/v1/sessions/${file.sessionId}/recreate`).send({});

    // Assert
    expect([res.status, codeOf(res)]).toEqual([409, "folder_not_trusted"]);
    expect(await ctx.db.select().from(sessionArchives)).toEqual([]);
    expect(ctx.launches).toEqual([]);
  });

  it("fails a research with its own reason, the folder as its detail", async () => {
    // Act
    const res = await request(ctx.app).post(`/v1/projects/${projectId}/research`).send({ text: "Comment trier ?" }).expect(201);

    // Assert
    expect(questionSchema.parse(res.body)).toMatchObject({ state: "failed", error: "folder-not-trusted", errorDetail: root });
    expect(await notices()).toHaveLength(1);
  });

  describe("an agent", () => {
    const tool = (name: string, body: object) => request(ctx.app).post(`/v1/agent-tools/${name}`).set("X-Selo-Session-Id", ORCHESTRATOR_ID).send(body);

    beforeEach(async () => {
      await ctx.db.insert(sessionOrchestrators).values({ sessionId: ORCHESTRATOR_ID, request: "Prépare la version", launchedAt: ctx.clock.now() });
    });

    it("is told that only the person can trust, its launch or its hand-off listed, no trust given", async () => {
      // Arrange
      const other = slash(realpathSync.native(ctx.code.repo("billing-web")));
      ctx.seed.project(buildProjectFile({ root: other }));

      // Act
      const child = await tool("launch_child", { projectId, folder: root, command: "Trie", title: "Trie", isAutoMode: true });
      const handedOff = await tool("hand_off", { projectId: rootKeyOf(other), title: "Trie", request: "Trie la liste", originProjectId: projectId });

      // Assert
      expect(problemOf(child)).toMatchObject({ status: 409, code: "folder_not_trusted" });
      expect(problemOf(child).detail).toContain("only the person can trust it, in Selo Ops");
      expect(codeOf(handedOff)).toBe("folder_not_trusted");
      expect((await notices()).map((f) => f.root)).toEqual([root, other]);
      expect(ctx.launches).toEqual([]);
      expect(ctx.trust.read()).toEqual({ numStartups: 3, projects: {} });
    });

    it("finds no tool to give trust with, nor a route that takes a request with no page's Origin", async () => {
      // Arrange
      const id = await refusedId(tool("launch_child", { projectId, folder: root, command: "Trie", title: "Trie", isAutoMode: true }));

      // Act
      const catalogue = (await request(ctx.app).get("/v1/agent-tools").set("X-Selo-Session-Id", ORCHESTRATOR_ID).expect(200)).body as { tools: { name: string; path: string }[] };
      const answers = [];
      for (const action of ["trust", "terminal", "hide"]) {
        answers.push((await request(ctx.app).post(`/v1/refused-folders/${id}/${action}`)).status);
        for (const origin of ["https://evil.example", "null"]) answers.push((await request(ctx.app).post(`/v1/refused-folders/${id}/${action}`).set("Origin", origin)).status);
      }

      // Assert
      expect(catalogue.tools.length).toBeGreaterThan(0);
      expect(catalogue.tools.filter((t) => /trust|refused|terminal/i.test(`${t.name} ${t.path}`))).toEqual([]);
      expect(new Set(answers)).toEqual(new Set([403]));
      expect(ctx.trust.read()).toEqual({ numStartups: 3, projects: {} });
      expect(ctx.trust.opened).toEqual([]);
      expect(await notices()).toHaveLength(1);
    });
  });

  describe("the step", () => {
    it("shows the root and what it declares, and takes no folder that was not refused", async () => {
      // Arrange
      mkdirSync(join(root, ".claude"));
      writeFileSync(join(root, ".claude", "settings.json"), JSON.stringify({ permissions: { allow: ["Bash"] } }));
      const id = await refusedId(launch());
      const unknown = "0b9d6f2e-3c1a-4e57-8a0f-6d2b9c4e1a73";

      // Act
      const step = trustStepSchema.parse((await request(ctx.app).get(`/v1/refused-folders/${id}`).expect(200)).body);
      const others = [await request(ctx.app).get(`/v1/refused-folders/${unknown}`), await act(unknown, "trust"), await act(unknown, "terminal"), await act(unknown, "hide"), await act(encodeURIComponent(root), "trust")];

      // Assert
      expect(step).toMatchObject({ id, root, command: `claude in ${root}`, declared: { allowRules: ["Bash"], unreadable: [] } });
      expect(others.map((r) => r.status)).toEqual([404, 404, 404, 404, 400]);
      expect(ctx.trust.read()).toEqual({ numStartups: 3, projects: {} });
    });

    it("takes a second click on « Faire confiance » as the first", async () => {
      // Arrange
      const id = await refusedId(launch());

      // Act
      const answers = [await act(id, "trust"), await act(id, "trust")];

      // Assert
      expect(answers.map((r) => r.status)).toEqual([204, 204]);
      expect(ctx.trust.read()).toEqual({ numStartups: 3, projects: { [root]: ACCEPTED } });
    });

    it("opens the terminal in the folder, or says that none opened", async () => {
      // Arrange
      const id = await refusedId(launch());
      vi.spyOn(console, "warn").mockImplementation(() => undefined);

      // Act
      const opened = await act(id, "terminal").expect(200);
      ctx.trust.answerOpen(new Error("no window"));
      const failed = await act(id, "terminal").expect(200);

      // Assert
      expect([opened.body, failed.body]).toEqual([{ isOpened: true }, { isOpened: false }]);
      expect(ctx.trust.opened).toEqual([root]);
      vi.restoreAllMocks();
    });
  });

  describe("the notice", () => {
    it("lists a refusal no page turns into the step, until it is hidden or the folder trusted, whoever trusts it", async () => {
      // Act
      const id = await refusedId(launch());
      const listed = await notices();
      await act(id, "hide").expect(204);
      const hidden = await notices();
      // The same launch tried again stays hidden, as Selo Ops' own retries; another one shows.
      await launch().expect(409);
      const retried = await notices();
      await launch({ title: "Filtre" }).expect(409);
      const another = await notices();
      ctx.trust.write({ projects: { [root]: ACCEPTED } });
      const trusted = await notices();

      // Assert
      expect(listed).toEqual([{ id, root }]);
      expect([hidden, retried]).toEqual([[], []]);
      expect(another).toEqual([{ id, root }]);
      expect(trusted).toEqual([]);
    });

    it("is not raised by a page that opens the step, and an earlier agent's one stays", async () => {
      // Act
      await launch().set("X-Trust-Step", "1").expect(409);
      const none = await notices();
      await launch().expect(409);
      await launch().set("X-Trust-Step", "1").expect(409);

      // Assert
      expect(none).toEqual([]);
      expect(await notices()).toHaveLength(1);
    });

    it("goes with its folder", async () => {
      // Arrange
      await launch().expect(409);

      // Act
      ctx.code.clear();

      // Assert
      expect(await notices()).toEqual([]);
    });
  });
});
