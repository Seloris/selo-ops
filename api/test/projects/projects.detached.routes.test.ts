import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { codeOf, companionOf, homePrefix, isPlanningInProject, planningHome, seloHome, seloPath } from "../../src/features/projects/projects.home.js";
import {
  baseBranchResponseSchema,
  changelogLinksResponseSchema,
  cleanupPreviewSchema,
  cleanupResultSchema,
  ideasResponseSchema,
  landedPrDetailSchema,
  landedPrsResponseSchema,
  landingsResponseSchema,
  projectFileResponseSchema,
  projectsResponseSchema,
} from "../../src/features/projects/projects.schema.js";
import { buildExportBlueprint, buildExportSheet, buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { createTestContext } from "../setup.js";

// `project` BR-21, BR-22: a detached project's selo files live in `.selo/`, a companion repository nested in each checkout
// and excluded from the project's; Selo Ops reads and writes them there, reads their history in the companion, and gives
// a changelog entry the project's commit its companion commit names (`Code: {hash}`). Real repositories: git is what the
// Journal and the cleanup rely on.

const slash = (path: string) => path.replace(/\\/g, "/");
const MANIFEST = "name: ledger\nbase_branch: main\n";
const HEAD = "# Changelog\n\n## 0.2 — 2026-01-02\n\n";

function gitIn(cwd: string) {
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  const write = (file: string, content: string) => {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    writeFileSync(join(cwd, file), content);
  };
  const commit = (subject: string, files: Record<string, string>, body?: string) => {
    for (const [file, content] of Object.entries(files)) write(file, content);
    git("add", "--", ...Object.keys(files));
    git("commit", "-q", "-m", subject, ...(body === undefined ? [] : ["-m", body]));
    return git("rev-parse", "HEAD");
  };
  return { git, write, commit };
}

function init(cwd: string) {
  const repo = gitIn(cwd);
  repo.git("init", "-q", "-b", "main");
  for (const [key, value] of [["user.email", "test@example.com"], ["user.name", "Test"], ["commit.gpgsign", "false"], ["core.autocrlf", "false"]] as [string, string][]) repo.git("config", key, value);
  return repo;
}

describe("a detached project", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  // The project's repository with one team commit, its companion in `.selo/` (excluded) holding the manifest.
  const newDetached = (name: string, files: Record<string, string> = {}) => {
    // The long path: git lists worktrees by it, where the temporary folder may be given in its 8.3 short form.
    const root = slash(realpathSync.native(ctx.code.folder(name)));
    const project = init(root);
    project.commit("Initial commit", { "src/app.ts": "export {};\n" });
    appendFileSync(join(root, ".git", "info", "exclude"), "\n.selo/\n.claude/worktrees/\n");
    mkdirSync(join(root, ".selo"), { recursive: true });
    const companion = init(join(root, ".selo"));
    companion.commit("chore(tooling): start", { "selo.yaml": MANIFEST, ...files });
    return { root, id: rootKeyOf(root), project, companion };
  };

  const seed = (root: string, overrides: Parameters<typeof buildProjectFile>[0] = {}) =>
    ctx.seed.project(buildProjectFile({ root, baseBranch: "main", detached: true, sheets: [buildExportSheet({ file: ".selo/.planning/pages/home.md" })], ...overrides }));

  it("finds its selo home in .selo/ only when the checkout holds no selo.yaml of its own", () => {
    // Arrange
    const detached = newDetached("ledger");
    const attached = slash(ctx.code.folder("tools"));
    mkdirSync(join(attached, ".selo"), { recursive: true });
    writeFileSync(join(attached, "selo.yaml"), MANIFEST);
    writeFileSync(join(attached, ".selo", "selo.yaml"), MANIFEST);

    // Act
    const homes = [seloHome(detached.root), seloHome(attached)].map(slash);

    // Assert
    expect(homes).toEqual([`${detached.root}/.selo`, attached]);
    expect(slash(seloPath(detached.root, ".planning/ideas.md"))).toBe(`${detached.root}/.selo/.planning/ideas.md`);
    expect(slash(seloPath(detached.root, ".selo/.planning/ideas.md"))).toBe(`${detached.root}/.selo/.planning/ideas.md`);
  });

  it("reads the last Code: line of a companion commit's body", () => {
    expect(codeOf("feat: x\n\nSpec: none (x)\n\nCode: abc1234")).toBe("abc1234");
    expect(codeOf("Code: 1111111\nCode: 2222222")).toBe("2222222");
    expect(codeOf("Spec: none (x)")).toBeNull();
  });

  it("lists the project with its specs, ideas, debt and base branch read under .selo/", async () => {
    // Arrange
    const { root, id } = newDetached("ledger", {
      "selo.yaml": "name: ledger\nbase_branch: develop\n",
      ".planning/pages/home.md": "# Home\n\nRoute: /\nStatus: to bootstrap\n",
      ".planning/ideas.md": "# Ideas\n\n## app\n\n- 2026-01-02 — **Dark mode:** A dark theme.\n- 2026-01-03 — Export.\n",
      ".planning/technical-debt.md": "# Technical debt\n\n- **Slow list (api):** One query per row.\n",
      ".planning/blueprints/2026-01-02-tags.md": "# Tags\n",
    });
    seed(root, { blueprints: [buildExportBlueprint({ name: "2026-01-02-tags", file: ".selo/.planning/blueprints/2026-01-02-tags.md" })] });

    // Act
    const res = await request(ctx.app).get("/v1/projects");
    const ideas = await request(ctx.app).get(`/v1/projects/${id}/ideas`);
    const blueprint = await request(ctx.app).get(`/v1/projects/${id}/file`).query({ path: ".selo/.planning/blueprints/2026-01-02-tags.md" });
    const debt = await request(ctx.app).get(`/v1/projects/${id}/file`).query({ path: ".planning/technical-debt.md" });

    // Assert
    const [project] = projectsResponseSchema.parse(res.body).projects;
    expect(project).toMatchObject({ id, baseBranch: "develop", ideaCount: 2, debtCount: 1 });
    expect(project?.sheets.map((s) => ({ file: s.file, isStub: s.isStub }))).toEqual([{ file: ".selo/.planning/pages/home.md", isStub: true }]);
    expect(ideasResponseSchema.parse(ideas.body).ideas.map((i) => i.title)).toEqual(["Dark mode", null]);
    expect(projectFileResponseSchema.parse(blueprint.body).text).toBe("# Tags\n");
    expect(projectFileResponseSchema.parse(debt.body).text).toContain("Slow list");
  });

  it("writes its base branch, to-do list, tickets and ideas under .selo/, committed nowhere", async () => {
    // Arrange
    const { root, id, project, companion } = newDetached("ledger", { ".planning/ideas.md": "# Ideas\n\n## app\n\n- 2026-01-02 — **Dark mode:** A dark theme.\n" });
    project.git("branch", "develop");
    seed(root);

    // Act
    const base = await request(ctx.app).put(`/v1/projects/${id}/base-branch`).send({ branch: "develop" });
    const todo = await request(ctx.app).post(`/v1/projects/${id}/todos`).send({ title: "Faire les tags" });
    const tickets = await request(ctx.app).get(`/v1/projects/${id}/tickets`);
    const converted = await request(ctx.app).post(`/v1/projects/${id}/ideas/convert`).send({ scope: "app", date: "2026-01-02", title: "Dark mode", text: "A dark theme." });

    // Assert
    expect(base.status).toBe(200);
    expect(baseBranchResponseSchema.parse(base.body)).toMatchObject({ branch: "develop", isUncommitted: true });
    expect(readFileSync(join(root, ".selo", "selo.yaml"), "utf8")).toBe("name: ledger\nbase_branch: develop\n");
    expect(todo.status).toBe(201);
    expect(tickets.status).toBe(200);
    expect(converted.status).toBe(201);
    expect(readFileSync(join(root, ".selo", ".planning", "todo.md"), "utf8")).toContain("Faire les tags");
    expect(readFileSync(join(root, ".selo", ".planning", "tickets.json"), "utf8")).toContain("Dark mode");
    expect(readFileSync(join(root, ".selo", ".planning", "ideas.md"), "utf8")).not.toContain("Dark mode");
    expect(["selo.yaml", ".planning"].some((f) => existsSync(join(root, f)))).toBe(false);
    expect(project.git("status", "--porcelain")).toBe("");
    expect(companion.git("log", "--format=%s")).toBe("chore(tooling): start");
  });

  it("gives each changelog entry the project's commit its companion commit names, and the PR its project files", async () => {
    // Arrange
    const { root, id, project, companion } = newDetached("ledger");
    const code = project.commit("Add tags to todos", { "src/tags.ts": "export const tags = [];\n" });
    const short = project.git("rev-parse", "--short", "HEAD");
    companion.commit("feat(tags): tags on a todo", { ".planning/changelog.md": `${HEAD}- Ajouté — Des étiquettes sur une tâche.\n` }, `Spec: todo +FR-04\n\nCode: ${short}`);
    // A work that changed no project file: its companion commit stands for itself.
    const own = companion.commit("docs(app): a new idea", { ".planning/changelog.md": `${HEAD}- Modifié — Une idée notée.\n- Ajouté — Des étiquettes sur une tâche.\n` }, "Spec: none (docs)");
    seed(root);

    // Act
    const links = changelogLinksResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/changelog/links`)).body).links;
    const prs = landedPrsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/landed`)).body).prs;
    const detail = landedPrDetailSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/landed/${short}`)).body);

    // Assert
    expect(links.map((l) => ({ sha: l.sha, subject: l.subject }))).toEqual([
      { sha: own, subject: "docs(app): a new idea" },
      { sha: code, subject: "Add tags to todos" },
    ]);
    expect(prs.map((p) => p.sha)).toEqual([own, code]);
    expect(detail.pr).toMatchObject({ sha: code, subject: "Add tags to todos", version: "0.2", entries: ["Ajouté — Des étiquettes sur une tâche."] });
    expect(detail.files?.map((f) => f.file)).toEqual(["src/tags.ts"]);
  });

  it("names a session's blueprint from the checkout, under .selo/", async () => {
    // Arrange
    const { root } = newDetached("ledger");
    seed(root);
    const session = buildSessionFile({ root, current: buildRun({ blueprint: "2026-01-02-tags" }) });
    ctx.seed.session(session);

    // Act
    const res = await request(ctx.app).get(`/v1/sessions/${session.sessionId}`);

    // Assert
    expect(res.status).toBe(200);
    expect((res.body as { blueprint: string | null }).blueprint).toBe(".selo/.planning/blueprints/2026-01-02-tags.md");
  });

  it("reads a session's diffs in the project's repository only, its companion commits left out", async () => {
    // Arrange
    const { root, project, companion } = newDetached("ledger");
    const code = project.commit("Add tags", { "src/tags.ts": "export {};\n" });
    const selo = companion.commit("docs(tags): blueprint", { ".planning/blueprints/tags.md": "# Tags\n" });
    seed(root);
    const commits = [{ sha: code, subject: "Add tags" }, { sha: selo, subject: "docs(tags): blueprint", companion: true }];
    const session = buildSessionFile({ root, touchedFiles: ["src/tags.ts"], current: buildRun({ commits }) });
    ctx.seed.session(session);

    // Act
    const res = await request(ctx.app).get(`/v1/sessions/${session.sessionId}/diff`).query({ file: "src/tags.ts" });

    // Assert
    expect(res.status).toBe(200);
    expect((res.body as { commits: { sha: string }[] }).commits.map((c) => c.sha)).toEqual([code]);
  });

  it("reads a landing entry's changelog line from the worktree's own .selo/ fragment", async () => {
    // Arrange
    const { root, id } = newDetached("ledger");
    const path = `${root}/.claude/worktrees/tags`;
    mkdirSync(join(path, ".selo", ".planning", "changelog.d"), { recursive: true });
    writeFileSync(join(path, ".selo", "selo.yaml"), MANIFEST);
    writeFileSync(join(path, ".selo", ".planning", "changelog.d", "tags.md"), "- Ajouté — Des étiquettes.\n");
    const landings = join(root, ".git", "selo", "landings");
    mkdirSync(landings, { recursive: true });
    writeFileSync(join(landings, "tags.json"), JSON.stringify({ worktree: "tags", path, branch: "tags", baseBranch: "main", sha: "abcdef1", subject: "Add tags", readyAt: "2026-01-02T10:00:00Z", status: "ready", companion: { branch: "tags", sha: "1234567", subject: "feat(tags): tags", body: "", files: [] } }));
    seed(root);

    // Act
    const res = await request(ctx.app).get(`/v1/projects/${id}/landings`);

    // Assert
    expect(landingsResponseSchema.parse(res.body).entries.map((e) => e.changelog)).toEqual(["- Ajouté — Des étiquettes."]);
  });

  describe("worktree cleanup", () => {
    // A selo worktree and its companion's worktree at {worktree}/.selo, both on branch {name}, the work landed on both.
    const newWorktree = (repo: ReturnType<typeof newDetached>, name: string) => {
      const path = `${repo.root}/.claude/worktrees/${name}`;
      repo.project.git("worktree", "add", "-q", "-b", name, path, "main");
      repo.companion.git("worktree", "add", "-q", "-b", name, `${path}/.selo`, "main");
      return { path, project: gitIn(path), companion: gitIn(`${path}/.selo`) };
    };

    const preview = async (id: string) => {
      const res = await request(ctx.app).get(`/v1/projects/${id}/worktrees/cleanup`);
      expect(res.status).toBe(200);
      return cleanupPreviewSchema.parse(res.body).worktrees;
    };

    it("keeps a worktree whose companion's work is not on the companion's base branch, or not committed", async () => {
      // Arrange
      const repo = newDetached("ledger");
      const unlanded = newWorktree(repo, "unlanded");
      unlanded.companion.commit("docs(x): a blueprint", { ".planning/blueprints/x.md": "# X\n" });
      const dirty = newWorktree(repo, "dirty");
      dirty.companion.write(".planning/ideas.md", "# Ideas\n");
      newWorktree(repo, "merged");
      seed(repo.root);

      // Act
      const worktrees = await preview(repo.id);

      // Assert
      expect(worktrees.map(({ worktree, skip }) => ({ worktree, skip }))).toEqual([
        { worktree: "dirty", skip: "uncommitted" },
        { worktree: "merged", skip: null },
      ]);
    });

    it("removes both worktrees and both branches once the work is on both base branches", async () => {
      // Arrange
      const repo = newDetached("ledger");
      const landed = newWorktree(repo, "landed");
      landed.companion.commit("feat(tags): tags", { ".planning/changelog.d/landed.md": "- Ajouté — Des étiquettes.\n" });
      // The companion's landing: the same subject on its base branch, the fragment folded into the changelog.
      repo.companion.commit("feat(tags): tags", { ".planning/changelog.md": `${HEAD}- Ajouté — Des étiquettes.\n` });
      seed(repo.root);

      // Act
      const res = await request(ctx.app).post(`/v1/projects/${repo.id}/worktrees/cleanup`).send({ worktrees: ["landed"] });

      // Assert
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(cleanupResultSchema.parse(res.body).failed).toEqual([]);
      expect(cleanupResultSchema.parse(res.body)).toMatchObject({ removed: [{ worktree: "landed" }], failed: [] });
      expect(existsSync(landed.path)).toBe(false);
      expect(repo.project.git("branch", "--list", "landed")).toBe("");
      expect(repo.companion.git("branch", "--list", "landed")).toBe("");
      expect(repo.companion.git("worktree", "list", "--porcelain")).not.toContain("landed");
    });
  });

  // `project` BR-41: under `planning: project`, the checkout keeps its `.planning/`, tracked in the project's repository;
  // only selo's own files (`selo.yaml`) stay in `.selo/`.
  describe("whose manifest says planning: project", () => {
    const PARTIAL = "name: ledger\nbase_branch: main\nplanning: project # the team's specs\n";
    const newPartial = (name: string, planning: Record<string, string> = {}) => {
      const repo = newDetached(name, { "selo.yaml": PARTIAL });
      if (Object.keys(planning).length > 0) repo.project.commit("docs: specs", planning);
      return repo;
    };

    it("reads and writes its .planning/ at the checkout's root, its manifest under .selo/", () => {
      // Arrange
      const { root } = newPartial("ledger");

      // Act
      const paths = [".planning/ideas.md", ".planning", "selo.yaml", ".selo/.planning/ideas.md"].map((f) => slash(seloPath(root, f)));

      // Assert
      expect(paths).toEqual([`${root}/.planning/ideas.md`, `${root}/.planning`, `${root}/.selo/selo.yaml`, `${root}/.selo/.planning/ideas.md`]);
    });

    it("keeps the home for another value, and an attached checkout's root whatever the key", () => {
      // Arrange
      const home = newDetached("home-mode", { "selo.yaml": "name: ledger\nplanning: home\n" }).root;
      const bad = newDetached("bad-mode", { "selo.yaml": "name: ledger\nplanning: projet\n" }).root;
      const attached = slash(ctx.code.folder("attached-mode"));
      writeFileSync(join(attached, "selo.yaml"), PARTIAL);

      // Act
      const read = [home, bad, attached].map((root) => [slash(planningHome(root)), isPlanningInProject(root)]);

      // Assert
      expect(read).toEqual([[`${home}/.selo`, false], [`${bad}/.selo`, false], [attached, false]]);
    });

    it("lists the project with its specs, ideas, debt and blueprint read at the root", async () => {
      // Arrange
      const { root, id } = newPartial("ledger", {
        ".planning/pages/home.md": "# Home\n\nRoute: /\nStatus: to bootstrap\n",
        ".planning/ideas.md": "# Ideas\n\n## app\n\n- 2026-01-02 — **Dark mode:** A dark theme.\n",
        ".planning/technical-debt.md": "# Technical debt\n\n- **Slow list (api):** One query per row.\n",
        ".planning/blueprints/2026-01-02-tags.md": "# Tags\n",
      });
      seed(root, { sheets: [buildExportSheet({ file: ".planning/pages/home.md" })], blueprints: [buildExportBlueprint({ name: "2026-01-02-tags", file: ".planning/blueprints/2026-01-02-tags.md" })] });

      // Act
      const res = await request(ctx.app).get("/v1/projects");
      const ideas = await request(ctx.app).get(`/v1/projects/${id}/ideas`);
      const blueprint = await request(ctx.app).get(`/v1/projects/${id}/file`).query({ path: ".planning/blueprints/2026-01-02-tags.md" });
      const debt = await request(ctx.app).get(`/v1/projects/${id}/file`).query({ path: ".planning/technical-debt.md" });

      // Assert
      const [project] = projectsResponseSchema.parse(res.body).projects;
      expect(project).toMatchObject({ id, baseBranch: "main", ideaCount: 1, debtCount: 1 });
      expect(project?.sheets.map((s) => ({ file: s.file, isStub: s.isStub }))).toEqual([{ file: ".planning/pages/home.md", isStub: true }]);
      expect(ideasResponseSchema.parse(ideas.body).ideas.map((i) => i.title)).toEqual(["Dark mode"]);
      expect(projectFileResponseSchema.parse(blueprint.body).text).toBe("# Tags\n");
      expect(projectFileResponseSchema.parse(debt.body).text).toContain("Slow list");
    });

    it("reads its changelog in the project's repository, each entry the project's own commit", async () => {
      // Arrange
      const { root, id, project, companion } = newPartial("ledger");
      const code = project.commit("feat(tags): tags on a todo", { "src/tags.ts": "export const tags = [];\n", ".planning/changelog.md": `${HEAD}- Ajouté — Des étiquettes sur une tâche.\n` }, "Spec: todo +FR-04");
      const short = project.git("rev-parse", "--short", "HEAD");
      // A companion commit naming it changes nothing: its changelog is not the one read.
      companion.commit("chore(selo): rules", { ".planning/changelog.md": `${HEAD}- Modifié — Dans le compagnon.\n` }, `Code: ${short}`);
      seed(root);

      // Act
      const links = changelogLinksResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/changelog/links`)).body).links;
      const prs = landedPrsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/landed`)).body).prs;
      const detail = landedPrDetailSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/landed/${short}`)).body);

      // Assert
      expect(links.map((l) => ({ sha: l.sha, subject: l.subject }))).toEqual([{ sha: code, subject: "feat(tags): tags on a todo" }]);
      expect(prs.map((p) => p.sha)).toEqual([code]);
      expect(detail.pr).toMatchObject({ sha: code, version: "0.2", entries: ["Ajouté — Des étiquettes sur une tâche."] });
      expect(detail.files?.map((f) => f.file)).toEqual([".planning/changelog.md", "src/tags.ts"]);
    });

    it("names a session's blueprint from the checkout's root", async () => {
      // Arrange
      const { root } = newPartial("ledger");
      seed(root, { sheets: [buildExportSheet({ file: ".planning/pages/home.md" })] });
      const session = buildSessionFile({ root, current: buildRun({ blueprint: "2026-01-02-tags" }) });
      ctx.seed.session(session);

      // Act
      const res = await request(ctx.app).get(`/v1/sessions/${session.sessionId}`);

      // Assert
      expect(res.status).toBe(200);
      expect((res.body as { blueprint: string | null }).blueprint).toBe(".planning/blueprints/2026-01-02-tags.md");
    });
  });
  // `project` BR-28: the project's selo files in its folder of a shared companion, `.selo/{folder}/`, on the companion's
  // branch `{folder}/{baseBranch}`; another project's branch beside it in the clone.
  describe("in its folder of a shared companion", () => {
    const newShared = (name: string, files: Record<string, string> = {}) => {
      const root = slash(realpathSync.native(ctx.code.folder(name)));
      const project = init(root);
      project.commit("Initial commit", { "src/app.ts": "export {};\n" });
      appendFileSync(join(root, ".git", "info", "exclude"), "\n.selo/\n.claude/worktrees/\n");
      mkdirSync(join(root, ".selo"), { recursive: true });
      const companion = init(join(root, ".selo"));
      companion.git("checkout", "-q", "--orphan", "other/main");
      companion.commit("chore(tooling): other", { "other/selo.yaml": "name: other\n" });
      companion.git("checkout", "-q", "--orphan", "ledger/main");
      companion.git("rm", "-rqf", "--cached", ".");
      companion.git("clean", "-fdq");
      const prefixed = Object.fromEntries(Object.entries({ "selo.yaml": MANIFEST, ...files }).map(([f, c]) => [`ledger/${f}`, c]));
      companion.commit("chore(tooling): start", prefixed);
      return { root, id: rootKeyOf(root), project, companion };
    };
    const seedShared = (root: string, overrides: Parameters<typeof buildProjectFile>[0] = {}) =>
      ctx.seed.project(buildProjectFile({ root, baseBranch: "main", detached: true, sheets: [buildExportSheet({ file: ".selo/ledger/.planning/pages/home.md" })], ...overrides }));

    it("finds its home in its folder, the companion's top and its branch {folder}/{baseBranch}; two folders read as none", () => {
      // Arrange
      const { root } = newShared("ledger");
      const own = newDetached("own");
      const broken = slash(ctx.code.folder("broken"));
      for (const f of ["a", "b"]) {
        mkdirSync(join(broken, ".selo", f), { recursive: true });
        writeFileSync(join(broken, ".selo", f, "selo.yaml"), MANIFEST);
      }

      // Act
      const shared = companionOf(root, "main");

      // Assert
      expect(slash(seloHome(root))).toBe(`${root}/.selo/ledger`);
      expect(homePrefix(root)).toBe(".selo/ledger/");
      expect(shared && { ...shared, top: slash(shared.top) }).toEqual({ top: `${root}/.selo`, folder: "ledger", branch: "ledger/main" });
      expect(companionOf(own.root, "main")).toMatchObject({ folder: null, branch: "main" });
      expect(companionOf(slash(ctx.code.folder("plain")), "main")).toBeNull();
      expect(slash(seloPath(root, ".planning/ideas.md"))).toBe(`${root}/.selo/ledger/.planning/ideas.md`);
      expect(slash(seloPath(root, ".selo/ledger/.planning/ideas.md"))).toBe(`${root}/.selo/ledger/.planning/ideas.md`);
      expect(slash(seloHome(broken))).toBe(broken);
    });

    it("lists the project with its specs, ideas, debt, blueprint and base branch read in its folder", async () => {
      // Arrange
      const { root, id } = newShared("ledger", {
        "selo.yaml": "name: ledger\nbase_branch: develop\n",
        ".planning/pages/home.md": "# Home\n\nRoute: /\nStatus: to bootstrap\n",
        ".planning/ideas.md": "# Ideas\n\n## app\n\n- 2026-01-02 — **Dark mode:** A dark theme.\n",
        ".planning/technical-debt.md": "# Technical debt\n\n- **Slow list (api):** One query per row.\n",
        ".planning/blueprints/2026-01-02-tags.md": "# Tags\n",
      });
      seedShared(root, { blueprints: [buildExportBlueprint({ name: "2026-01-02-tags", file: ".selo/ledger/.planning/blueprints/2026-01-02-tags.md" })] });

      // Act
      const res = await request(ctx.app).get("/v1/projects");
      const blueprint = await request(ctx.app).get(`/v1/projects/${id}/file`).query({ path: ".selo/ledger/.planning/blueprints/2026-01-02-tags.md" });
      const debt = await request(ctx.app).get(`/v1/projects/${id}/file`).query({ path: ".planning/technical-debt.md" });

      // Assert
      const [project] = projectsResponseSchema.parse(res.body).projects;
      expect(project).toMatchObject({ id, baseBranch: "develop", ideaCount: 1, debtCount: 1 });
      expect(projectFileResponseSchema.parse(blueprint.body).text).toBe("# Tags\n");
      expect(projectFileResponseSchema.parse(debt.body).text).toContain("Slow list");
    });

    it("writes its base branch in its folder, the committed one read in the companion", async () => {
      // Arrange
      const { root, id, project, companion } = newShared("ledger");
      project.git("branch", "develop");
      seedShared(root);

      // Act
      const shown = await request(ctx.app).get(`/v1/projects/${id}/base-branch`);
      const saved = await request(ctx.app).put(`/v1/projects/${id}/base-branch`).send({ branch: "develop" });

      // Assert
      expect(baseBranchResponseSchema.parse(shown.body)).toMatchObject({ branch: "main", isUncommitted: false });
      expect(baseBranchResponseSchema.parse(saved.body)).toMatchObject({ branch: "develop", isUncommitted: true });
      expect(readFileSync(join(root, ".selo", "ledger", "selo.yaml"), "utf8")).toBe("name: ledger\nbase_branch: develop\n");
      expect(existsSync(join(root, "selo.yaml"))).toBe(false);
      expect(companion.git("status", "--porcelain")).toBe("M ledger/selo.yaml");
    });

    it("gives each changelog entry of its folder the project's commit its companion commit names", async () => {
      // Arrange
      const { root, id, project, companion } = newShared("ledger");
      const code = project.commit("Add tags to todos", { "src/tags.ts": "export const tags = [];\n" });
      const short = project.git("rev-parse", "--short", "HEAD");
      companion.commit("feat(tags): tags on a todo", { "ledger/.planning/changelog.md": `${HEAD}- Ajouté — Des étiquettes sur une tâche.\n` }, `Spec: todo +FR-04\n\nCode: ${short}`);
      const own = companion.commit("docs(app): a new idea", { "ledger/.planning/changelog.md": `${HEAD}- Modifié — Une idée notée.\n- Ajouté — Des étiquettes sur une tâche.\n` }, "Spec: none (docs)");
      seedShared(root);

      // Act
      const links = changelogLinksResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/changelog/links`)).body).links;
      const prs = landedPrsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/landed`)).body).prs;
      const detail = landedPrDetailSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/landed/${short}`)).body);

      // Assert
      expect(links.map((l) => ({ sha: l.sha, subject: l.subject }))).toEqual([
        { sha: own, subject: "docs(app): a new idea" },
        { sha: code, subject: "Add tags to todos" },
      ]);
      expect(prs.map((p) => p.sha)).toEqual([own, code]);
      expect(detail.pr).toMatchObject({ sha: code, subject: "Add tags to todos", version: "0.2", entries: ["Ajouté — Des étiquettes sur une tâche."] });
      expect(detail.files?.map((f) => f.file)).toEqual(["src/tags.ts"]);
    });

    it("names a session's blueprint from the checkout, under its folder", async () => {
      // Arrange
      const { root } = newShared("ledger");
      seedShared(root);
      const session = buildSessionFile({ root, current: buildRun({ blueprint: "2026-01-02-tags" }) });
      ctx.seed.session(session);

      // Act
      const res = await request(ctx.app).get(`/v1/sessions/${session.sessionId}`);

      // Assert
      expect((res.body as { blueprint: string | null }).blueprint).toBe(".selo/ledger/.planning/blueprints/2026-01-02-tags.md");
    });

    it("reads a landing entry's changelog line from the worktree's fragment in its folder", async () => {
      // Arrange
      const { root, id } = newShared("ledger");
      const path = `${root}/.claude/worktrees/tags`;
      mkdirSync(join(path, ".selo", "ledger", ".planning", "changelog.d"), { recursive: true });
      writeFileSync(join(path, ".selo", "ledger", "selo.yaml"), MANIFEST);
      writeFileSync(join(path, ".selo", "ledger", ".planning", "changelog.d", "tags.md"), "- Ajouté — Des étiquettes.\n");
      const landings = join(root, ".git", "selo", "landings");
      mkdirSync(landings, { recursive: true });
      writeFileSync(join(landings, "tags.json"), JSON.stringify({ worktree: "tags", path, branch: "tags", baseBranch: "main", sha: "abcdef1", subject: "Add tags", readyAt: "2026-01-02T10:00:00Z", status: "ready", companion: { branch: "tags", sha: "1234567", subject: "feat(tags): tags", body: "", files: [] } }));
      seedShared(root);

      // Act
      const res = await request(ctx.app).get(`/v1/projects/${id}/landings`);

      // Assert
      expect(landingsResponseSchema.parse(res.body).entries.map((e) => e.changelog)).toEqual(["- Ajouté — Des étiquettes."]);
    });

    it("cleans a worktree once its companion work is on {folder}/{baseBranch}, its fragment folded, and keeps an unlanded one", async () => {
      // Arrange
      const repo = newShared("ledger");
      const worktree = (name: string) => {
        const path = `${repo.root}/.claude/worktrees/${name}`;
        repo.project.git("worktree", "add", "-q", "-b", name, path, "main");
        repo.companion.git("worktree", "add", "-q", "-b", name, `${path}/.selo`, "ledger/main");
        return { path, companion: gitIn(`${path}/.selo`) };
      };
      const landed = worktree("landed");
      landed.companion.commit("feat(tags): tags", { "ledger/.planning/changelog.d/landed.md": "- Ajouté — Des étiquettes.\n" });
      repo.companion.commit("feat(tags): tags", { "ledger/.planning/changelog.md": `${HEAD}- Ajouté — Des étiquettes.\n` });
      const unlanded = worktree("unlanded");
      unlanded.companion.commit("docs(x): a blueprint", { "ledger/.planning/blueprints/x.md": "# X\n" });
      seedShared(repo.root);

      // Act
      const previewed = cleanupPreviewSchema.parse((await request(ctx.app).get(`/v1/projects/${repo.id}/worktrees/cleanup`)).body).worktrees;
      const res = await request(ctx.app).post(`/v1/projects/${repo.id}/worktrees/cleanup`).send({ worktrees: ["landed"] });

      // Assert
      expect(previewed.map(({ worktree, skip }) => ({ worktree, skip }))).toEqual([{ worktree: "landed", skip: null }]);
      expect(cleanupResultSchema.parse(res.body)).toMatchObject({ removed: [{ worktree: "landed" }], failed: [] });
      expect(repo.companion.git("branch", "--list", "landed")).toBe("");
      expect(repo.companion.git("branch", "--list", "other/main")).toContain("other/main");
    });
  });
  // `project` BR-37: its selo home `{vault}/Artefacts/{folder}`, recorded in the project's git folder, the vault a repository
  // of its own holding every project's folder and LifeOS; a worktree's in `{worktree}/.selo`, a worktree of the vault on
  // `{folder}/{branch}`.
  describe("in its folder of the vault", () => {
    const newVaulted = (name: string, files: Record<string, string> = {}) => {
      const root = slash(realpathSync.native(ctx.code.folder(name)));
      const project = init(root);
      project.commit("Initial commit", { "src/app.ts": "export {};\n" });
      appendFileSync(join(root, ".git", "info", "exclude"), "\n.selo/\n.claude/worktrees/\n");
      const vaultDir = slash(realpathSync.native(ctx.code.folder(`${name}-vault`)));
      const vault = init(vaultDir);
      vault.commit("lifeos: start", { "LifeOS/Accueil.md": "Bienvenue\n", "Artefacts/other/selo.yaml": "name: other\n" });
      const prefixed = Object.fromEntries(Object.entries({ "selo.yaml": MANIFEST, ...files }).map(([f, c]) => [`Artefacts/${name}/${f}`, c]));
      vault.commit("chore(tooling): start", prefixed);
      mkdirSync(join(root, ".git", "selo"), { recursive: true });
      writeFileSync(join(root, ".git", "selo", "home.json"), JSON.stringify({ vault: vaultDir, folder: name }));
      return { root, id: rootKeyOf(root), project, vault, vaultDir, home: `${vaultDir}/Artefacts/${name}` };
    };
    const seedVaulted = (root: string, home: string, overrides: Parameters<typeof buildProjectFile>[0] = {}) =>
      ctx.seed.project(buildProjectFile({ root, baseBranch: "main", detached: true, sheets: [buildExportSheet({ file: `${home}/.planning/pages/home.md` })], ...overrides }));

    it("finds its home in the vault, the vault its companion on its checked-out branch, a worktree's in its .selo/", () => {
      // Arrange
      const { root, project, vault, vaultDir, home } = newVaulted("ledger");
      const wt = `${root}/.claude/worktrees/tags`;
      project.git("worktree", "add", "-q", "-b", "tags", wt, "main");
      vault.git("worktree", "add", "-q", "-b", "ledger/tags", `${wt}/.selo`, "main");

      // Act
      const companion = companionOf(root, "main");

      // Assert
      expect(slash(seloHome(root))).toBe(home);
      expect(homePrefix(root)).toBe(`${home}/`);
      expect(companion && { ...companion, top: slash(companion.top) }).toEqual({ top: vaultDir, folder: "Artefacts/ledger", branch: "main", prefix: "ledger" });
      expect(slash(seloPath(root, ".planning/ideas.md"))).toBe(`${home}/.planning/ideas.md`);
      expect(slash(seloPath(root, `${home}/.planning/ideas.md`))).toBe(`${home}/.planning/ideas.md`);
      expect(slash(seloHome(wt))).toBe(`${wt}/.selo/Artefacts/ledger`);
      expect(homePrefix(wt)).toBe(".selo/Artefacts/ledger/");
      vault.git("checkout", "-q", "--detach");
      expect(companionOf(root, "main")?.branch).toBeNull();
    });

    it("lists the project with its specs, ideas, debt, blueprint and base branch read in the vault", async () => {
      // Arrange
      const { root, id, home } = newVaulted("ledger", {
        "selo.yaml": "name: ledger\nbase_branch: develop\n",
        ".planning/ideas.md": "# Ideas\n\n## app\n\n- 2026-01-02 — **Dark mode:** A dark theme.\n",
        ".planning/technical-debt.md": "# Technical debt\n\n- **Slow list (api):** One query per row.\n",
        ".planning/blueprints/2026-01-02-tags.md": "# Tags\n",
      });
      seedVaulted(root, home, { blueprints: [buildExportBlueprint({ name: "2026-01-02-tags", file: `${home}/.planning/blueprints/2026-01-02-tags.md` })] });

      // Act
      const res = await request(ctx.app).get("/v1/projects");
      const blueprint = await request(ctx.app).get(`/v1/projects/${id}/file`).query({ path: `${home}/.planning/blueprints/2026-01-02-tags.md` });
      const debt = await request(ctx.app).get(`/v1/projects/${id}/file`).query({ path: ".planning/technical-debt.md" });
      const lifeos = await request(ctx.app).get(`/v1/projects/${id}/file`).query({ path: `${home}/../../LifeOS/Accueil.md` });

      // Assert
      const [project] = projectsResponseSchema.parse(res.body).projects;
      expect(project).toMatchObject({ id, baseBranch: "develop", ideaCount: 1, debtCount: 1 });
      expect(projectFileResponseSchema.parse(blueprint.body).text).toBe("# Tags\n");
      expect(projectFileResponseSchema.parse(debt.body).text).toContain("Slow list");
      expect(lifeos.status).toBe(404);
    });

    it("gives each changelog entry of its folder the project's commit its vault commit names", async () => {
      // Arrange
      const { root, id, project, vault, home } = newVaulted("ledger");
      const code = project.commit("Add tags to todos", { "src/tags.ts": "export const tags = [];\n" });
      const short = project.git("rev-parse", "--short", "HEAD");
      vault.commit("feat(tags): tags on a todo", { "Artefacts/ledger/.planning/changelog.md": `${HEAD}- Ajouté — Des étiquettes sur une tâche.\n` }, `Spec: todo +FR-04\n\nCode: ${short}`);
      vault.commit("lifeos: save Courses", { "LifeOS/Courses.md": "Pain\n" });
      seedVaulted(root, home);

      // Act
      const links = changelogLinksResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/changelog/links`)).body).links;
      const prs = landedPrsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/landed`)).body).prs;
      const detail = landedPrDetailSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/landed/${short}`)).body);

      // Assert
      expect(links.map((l) => ({ sha: l.sha, subject: l.subject }))).toEqual([{ sha: code, subject: "Add tags to todos" }]);
      expect(prs.map((p) => p.sha)).toEqual([code]);
      expect(detail.pr).toMatchObject({ sha: code, subject: "Add tags to todos", version: "0.2", entries: ["Ajouté — Des étiquettes sur une tâche."] });
      expect(detail.files?.map((f) => f.file)).toEqual(["src/tags.ts"]);
    });

    it("names a session's blueprint by its path in the vault", async () => {
      // Arrange
      const { root, home } = newVaulted("ledger");
      seedVaulted(root, home);
      const session = buildSessionFile({ root, current: buildRun({ blueprint: "2026-01-02-tags" }) });
      ctx.seed.session(session);

      // Act
      const res = await request(ctx.app).get(`/v1/sessions/${session.sessionId}`);

      // Assert
      expect((res.body as { blueprint: string | null }).blueprint).toBe(`${home}/.planning/blueprints/2026-01-02-tags.md`);
    });

    it("cleans a worktree once its vault work on {folder}/{branch} is on the vault's branch, keeping an unlanded one and another project's", async () => {
      // Arrange
      const repo = newVaulted("ledger");
      repo.vault.git("branch", "other/landed");
      const worktree = (name: string) => {
        const path = `${repo.root}/.claude/worktrees/${name}`;
        repo.project.git("worktree", "add", "-q", "-b", name, path, "main");
        repo.vault.git("worktree", "add", "-q", "-b", `ledger/${name}`, `${path}/.selo`, "main");
        return { path, companion: gitIn(`${path}/.selo`) };
      };
      const landed = worktree("landed");
      landed.companion.commit("feat(tags): tags", { "Artefacts/ledger/.planning/changelog.d/landed.md": "- Ajouté — Des étiquettes.\n" });
      repo.vault.commit("feat(tags): tags", { "Artefacts/ledger/.planning/changelog.md": `${HEAD}- Ajouté — Des étiquettes.\n` });
      const unlanded = worktree("unlanded");
      unlanded.companion.commit("docs(x): a blueprint", { "Artefacts/ledger/.planning/blueprints/x.md": "# X\n" });
      seedVaulted(repo.root, repo.home);

      // Act
      const previewed = cleanupPreviewSchema.parse((await request(ctx.app).get(`/v1/projects/${repo.id}/worktrees/cleanup`)).body).worktrees;
      const res = await request(ctx.app).post(`/v1/projects/${repo.id}/worktrees/cleanup`).send({ worktrees: ["landed"] });

      // Assert
      expect(previewed.map(({ worktree, skip }) => ({ worktree, skip }))).toEqual([{ worktree: "landed", skip: null }]);
      expect(cleanupResultSchema.parse(res.body)).toMatchObject({ removed: [{ worktree: "landed" }], failed: [] });
      expect(repo.vault.git("branch", "--list", "ledger/landed")).toBe("");
      expect(repo.vault.git("worktree", "list", "--porcelain")).not.toContain("worktrees/landed");
      expect(repo.vault.git("branch", "--list", "other/landed")).toContain("other/landed");
      expect(repo.vault.git("branch", "--list", "ledger/unlanded")).toContain("ledger/unlanded");
      expect(existsSync(join(repo.vaultDir, "LifeOS", "Accueil.md"))).toBe(true);
    });
  });
});
