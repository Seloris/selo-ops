import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { projectsResponseSchema } from "../../src/features/projects/projects.schema.js";
import { createLandedReader } from "../../src/features/projects/projects.landed.js";
import { createLandingReader } from "../../src/features/projects/projects.landings.js";
import { createGitDiffReader } from "../../src/features/sessions/sessions.git.js";
import { buildProjectFile } from "../factories.js";
import { useTestQueue, at, ctx, fixes, git, id, landing, launch, onBase, pathOf, post, problemOf, reply, report, root, session, take, tick, ticket, ticketNow, validated, work, write } from "./projects.testqueue.fixture.js";

// `project` BR-63, BR-64, `session` BR-113: what the test holds back in the main checkout, and what landed read from the base branch.

describe("a problem found during a test, or its branch abandoned", { timeout: 90_000 }, () => {
  useTestQueue();

  describe("what the test holds back", () => {
    const refusal = { code: "checkout_under_test", detail: "wt-tags" };

    it("starts nothing in the checkout without a worktree of its own, a bare question included", async () => {
      // Arrange
      await work("tags");
      await take("tags");

      // Act, Assert
      expect(problemOf(await launch({ command: "/selo-flow:pilot Ajoute un tag" }).expect(409))).toMatchObject(refusal);
      expect(problemOf(await launch({ command: "Où est le filtre ?" }).expect(409))).toMatchObject(refusal);
      expect(ctx.launches).toEqual([]);
      await launch({ command: "/selo-flow:pilot Ajoute un tag --worktree --questions none" }).expect(201);
      await launch({ command: "Prépare la version", isOrchestrator: true }).expect(201);
      await request(ctx.app).post(`/v1/projects/${id}/dev-agent`).expect((r) => expect(r.status).toBeLessThan(300));
      expect(problemOf(await request(ctx.app).post(`/v1/projects/${id}/dev-agent/work`).send({ request: "Exporte", launch: { checkout: true } }).expect(409))).toMatchObject(refusal);
    });

    it("sends no reply there, but to the test's own session and the agents that edit no code", async () => {
      // Arrange
      await work("tags");
      await session("s-free", root, "job-done");
      await take("tags");

      // Act, Assert
      const refused = await reply("s-free");
      expect([refused.status, problemOf(refused)]).toMatchObject([409, refusal]);
      expect(ctx.resumes).toEqual([]);
      await request(ctx.app).post("/v1/sessions/s-free/recreate").send({}).expect(409);
      await report("tags");
      await fixes("l-1", "tags.txt", "2\n");
      expect((await reply("l-1")).status).toBeLessThan(300);
      await request(ctx.app).post(`/v1/projects/${id}/dev-agent`).expect((r) => expect(r.status).toBeLessThan(300));
      await session("l-2", root, "job-done");
      expect((await reply("l-2")).status).toBeLessThan(300);
    });

    it("lets them go again once the test is over", async () => {
      // Arrange
      await work("tags");
      await take("tags");
      await post("tags", "abandon").expect(204);

      // Act, Assert
      await launch({ command: "Où est le filtre ?" }).expect(201);
    });

    it("refuses to change the base branch", async () => {
      // Arrange
      write("selo.yaml", "name: ledger\nbase_branch: main\ncomponents:\n  - name: api\n    path: api\n");
      git(root, "add", "selo.yaml");
      git(root, "commit", "-q", "-m", "chore: selo");
      await work("tags");
      await take("tags");

      // Act
      const res = await request(ctx.app).put(`/v1/projects/${id}/base-branch`).send({ branch: "main" }).expect(409);

      // Assert
      expect(problemOf(res).code).toBe("branch_under_test");
    });
  });

  it.each([
    ["in its folder", (path: string) => ({ folder: path, command: "Corrige le filtre" })],
    ["from the checkout, named", () => ({ command: "/selo-flow:pilot Corrige le filtre --worktree tags --questions none" })],
  ])("makes a freed worktree again for a session launched %s, kept while it starts", async (_name, body) => {
    // Arrange
    await work("tags");
    await tick();
    expect(existsSync(pathOf("tags"))).toBe(false);

    // Act
    await launch(body(pathOf("tags"))).expect(201);

    // Assert
    expect(git(pathOf("tags"), "branch", "--show-current")).toBe("wt-tags");
    await tick();
    expect(existsSync(pathOf("tags"))).toBe(true);
  });

  describe("what landed", () => {
    const changelog = async () => ((await request(ctx.app).get(`/v1/projects/${id}/file`).query({ path: ".planning/changelog.md" }).expect(200)).body as { text: string }).text;
    const linked = async () => ((await request(ctx.app).get(`/v1/projects/${id}/changelog/links`).expect(200)).body as { links: { entry: string }[] }).links.map((l) => l.entry);

    it("is read from the base branch during a test, a branch's own entry never read as merged", async () => {
      // Arrange
      const [landed, tested] = ["Ajouté — Les étiquettes.", "Ajouté — Le filtre par tag."];
      onBase(".planning/changelog.md", `# Changelog\n\n## 1.0 — 2026-11-20\n- ${landed}\n`);
      await work("tags", { ".planning/changelog.md": `# Changelog\n\n## 1.1 — 2026-11-23\n- ${tested}\n\n## 1.0 — 2026-11-20\n- ${landed}\n` });
      ticket("tags");

      // Act
      await take("tags");

      // Assert
      expect(readFileSync(join(root, ".planning/changelog.md"), "utf8")).toContain(tested);
      expect(await changelog()).not.toContain(tested);
      expect(await linked()).toEqual([landed]);
      expect(((await request(ctx.app).get("/v1/deliveries").expect(200)).body as { projects: { entries: { entry: string }[] }[] }).projects[0]?.entries.map((e) => e.entry)).toEqual([landed]);
      expect(await ticketNow()).toMatchObject({ status: "review", landed: null });

      // Merged, it reads as landed.
      await validated("tags");
      landing("land", "tags", "--yes");
      expect(await changelog()).toContain(tested);
      expect(await linked()).toEqual([tested, landed]);
    });

    it("is read again from a shared companion each time its base branch moves", async () => {
      // Arrange
      const top = join(root, ".selo");
      const commit = (text: string) => {
        write(".selo/ledger/.planning/changelog.md", text);
        git(top, "add", ".");
        git(top, "commit", "-q", "-m", "docs: changelog");
      };
      write(".selo/ledger/selo.yaml", "name: ledger\n");
      git(top, "init", "-q", "-b", "ledger/main");
      for (const [key, value] of [["user.email", "test@example.com"], ["user.name", "Test"], ["commit.gpgsign", "false"], ["core.autocrlf", "false"]] as const) git(top, "config", key, value);
      commit("one\n");
      write(".git/selo/landings/tags.json", JSON.stringify({ worktree: "tags", path: pathOf("tags"), branch: "wt-tags", baseBranch: "main", sha: "abcdef1", subject: "x", readyAt: at, status: "ready" }));
      git(root, "switch", "-q", "-c", "wt-tags");
      const landed = createLandedReader({ landings: createLandingReader(), git: createGitDiffReader() });
      expect(await landed.changelog(root)).toBe("one\n");

      // Act
      commit("two\n");

      // Assert
      expect(await landed.changelog(root)).toBe("two\n");
    });

    it("keeps a project nested in the checkout as a project of its own", async () => {
      // Arrange
      write("tools/app.txt", "x\n");
      ctx.seed.project(buildProjectFile({ root: `${root}/tools`, repo: `${root}/.git`, branch: "main", baseBranch: "main" }));
      await work("tags", { "tags.txt": "1\n" });
      git(root, "add", "tools");
      git(root, "commit", "-q", "-m", "chore: tools");

      // Act
      await take("tags");

      // Assert
      const { projects } = projectsResponseSchema.parse((await request(ctx.app).get("/v1/projects").expect(200)).body);
      expect(projects.map((p) => [p.root, p.branch])).toEqual(expect.arrayContaining([[root, "wt-tags"], [`${root}/tools`, "main"]]));
      expect(projects.flatMap((p) => p.worktrees)).toEqual([]);
    });
  });
});
