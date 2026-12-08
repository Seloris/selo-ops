import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { landedPrDetailSchema, landedPrsResponseSchema, prFilesResponseSchema } from "../../src/features/projects/projects.schema.js";
import { sessionLandings } from "../../src/features/sessions/sessions.table.js";
import { buildExportSheet, buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { createTestContext } from "../setup.js";

// `workbench` FR-26 to FR-28: the landed PRs of the base branch and a PR's files with their diff, read by git in the base
// checkout. A real repository: git's log and diff parsing is what these routes do.

const slash = (path: string) => path.replace(/\\/g, "/");
const CHANGELOG = ".planning/changelog.md";

function createRepository(root: string) {
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  for (const [key, value] of [["user.email", "test@example.com"], ["user.name", "Test"], ["commit.gpgsign", "false"], ["core.autocrlf", "false"]] as [string, string][]) git("config", key, value);
  const write = (file: string, content: string | Buffer) => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), content);
  };
  const commit = (subject: string, files: Record<string, string | Buffer>, body?: string) => {
    for (const [file, content] of Object.entries(files)) write(file, content);
    git("add", "--", ...Object.keys(files));
    git("commit", "-q", "-m", subject, ...(body === undefined ? [] : ["-m", body]));
    return git("rev-parse", "HEAD");
  };
  return { git, write, commit };
}

const changelog = (sections: [string, string[]][]) =>
  ["# Changelog", "", ...sections.flatMap(([heading, entries]) => [`## ${heading}`, "", ...entries.map((e) => `- ${e}`), ""])].join("\n");

describe("PR routes", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  const seedProject = (root: string) => ctx.seed.project(buildProjectFile({ root, baseBranch: "main", sheets: [buildExportSheet()] }));
  const newRepo = (name = "ledger") => {
    const root = slash(ctx.code.folder(name));
    const repo = createRepository(root);
    seedProject(root);
    return { root, id: rootKeyOf(root), repo };
  };

  describe("landed PRs (workbench FR-26)", () => {
    const getLanded = async (id: string, skip?: number) => {
      const res = await request(ctx.app).get(`/v1/projects/${id}/landed`).query(skip === undefined ? {} : { skip });
      expect(res.status).toBe(200);
      return landedPrsResponseSchema.parse(res.body);
    };

    it("lists the first-parent commits adding a changelog entry, newest first, their version from the body then the heading", async () => {
      // Arrange
      const { id, repo } = newRepo();
      const first = repo.commit("feat(home): tags", { [CHANGELOG]: changelog([["0.1 — 2026-01-01", ["Added — Tags."]]]), "a.ts": "1\n" });
      repo.commit("refactor(home): rename", { "a.ts": "2\n" });
      // Touches the changelog without adding an entry: no PR.
      repo.commit("docs(app): changelog intro", { [CHANGELOG]: `Intro.\n\n${changelog([["0.1 — 2026-01-01", ["Added — Tags."]]])}` });
      const second = repo.commit("feat(home): due dates", { [CHANGELOG]: `Intro.\n\n${changelog([["0.2 — 2026-01-02", ["Added — Due dates."]], ["0.1 — 2026-01-01", ["Added — Tags."]]])}` }, "Spec: home +FR-02\nVersion: 0.2");
      const third = repo.commit("fix(home): typo", { [CHANGELOG]: `Intro.\n\n${changelog([["Unreleased", ["Fixed — A typo."]], ["0.2 — 2026-01-02", ["Added — Due dates."]], ["0.1 — 2026-01-01", ["Added — Tags."]]])}` });

      // Act
      const landed = await getLanded(id);

      // Assert
      expect(landed.nextSkip).toBeNull();
      expect(landed.prs.map(({ sha, subject, version }) => ({ sha, subject, version }))).toEqual([
        { sha: third, subject: "fix(home): typo", version: null },
        { sha: second, subject: "feat(home): due dates", version: "0.2" },
        { sha: first, subject: "feat(home): tags", version: "0.1" },
      ]);
      expect(landed.prs[0]?.date).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    });

    it("leaves out the commits of a branch merged into the base branch, the merge itself listed", async () => {
      // Arrange
      const { id, repo } = newRepo();
      repo.commit("chore: start", { [CHANGELOG]: changelog([["0.1 — 2026-01-01", []]]) });
      repo.git("checkout", "-q", "-b", "side");
      repo.commit("feat(side): work", { [CHANGELOG]: changelog([["0.1 — 2026-01-01", ["Added — Side."]]]) });
      repo.git("checkout", "-q", "main");
      repo.git("merge", "-q", "--no-ff", "-m", "merge side", "side");
      const merge = repo.git("rev-parse", "HEAD");

      // Act
      const landed = await getLanded(id);

      // Assert
      expect(landed.prs.map((p) => p.sha)).toEqual([merge]);
    });

    it("pages by 30 PRs, nextSkip null once none remain", { timeout: 60_000 }, async () => {
      // Arrange
      const { id, repo } = newRepo();
      const entries: string[] = [];
      for (let n = 1; n <= 32; n++) {
        entries.unshift(`Added — Item ${n}.`);
        repo.commit(`feat(home): item ${n}`, { [CHANGELOG]: changelog([["0.1 — 2026-01-01", entries]]) });
      }

      // Act
      const page1 = await getLanded(id);
      const page2 = await getLanded(id, page1.nextSkip ?? -1);

      // Assert
      expect(page1.prs).toHaveLength(30);
      expect(page1.prs[0]?.subject).toBe("feat(home): item 32");
      expect(page1.nextSkip).toBe(30);
      expect(page2.prs.map((p) => p.subject)).toEqual(["feat(home): item 2", "feat(home): item 1"]);
      expect(page2.nextSkip).toBeNull();
    });

    it("fills each page with 30 PRs past the changelog commits adding no entry, nextSkip on the 31st PR", { timeout: 60_000 }, async () => {
      // Arrange
      const { id, repo } = newRepo();
      const entries: string[] = [];
      for (let n = 1; n <= 32; n++) {
        entries.unshift(`Added — Item ${n}.`);
        repo.commit(`feat(home): item ${n}`, { [CHANGELOG]: changelog([["0.1 — 2026-01-01", entries]]) });
        // Touches the changelog without adding an entry, between every two PRs.
        repo.commit(`docs(app): intro ${n}`, { [CHANGELOG]: `Intro ${n}.

${changelog([["0.1 — 2026-01-01", entries]])}` });
      }

      // Act
      const page1 = await getLanded(id);
      const page2 = await getLanded(id, page1.nextSkip ?? -1);

      // Assert
      expect(page1.prs).toHaveLength(30);
      expect(page1.prs[0]?.subject).toBe("feat(home): item 32");
      expect(page1.prs[29]?.subject).toBe("feat(home): item 3");
      // docs 32, item 32, …, item 3, docs 2: 61 commits read before item 2.
      expect(page1.nextSkip).toBe(61);
      expect(page2.prs.map((p) => p.subject)).toEqual(["feat(home): item 2", "feat(home): item 1"]);
      expect(page2.nextSkip).toBeNull();
    });

    // `project` BR-13: a rewrite commit (a translation) is a PR for the entries under its own version's heading only.
    it("lists a rewrite commit for its own entries only, and leaves out one adding none", async () => {
      // Arrange
      const { id, repo } = newRepo();
      const tags = repo.commit("feat(home): tags", { [CHANGELOG]: changelog([["0.1 — 2026-01-01", ["Added — Tags."]]]) });
      const french = repo.commit("feat(french): French changelog", { [CHANGELOG]: changelog([["0.2 — 2026-01-02", ["Ajouté — Le changelog en français."]], ["0.1 — 2026-01-01", ["Ajouté — Des tags."]]]) }, "Version: 0.2");
      repo.commit("docs(app): changelog wording", { [CHANGELOG]: changelog([["0.2 — 2026-01-02", ["Ajouté — Le changelog en français."]], ["0.1 — 2026-01-01", ["Ajouté — Des étiquettes."]]]) });

      // Act
      const landed = await getLanded(id);

      // Assert
      expect(landed.prs.map(({ sha, version }) => ({ sha, version }))).toEqual([
        { sha: french, version: "0.2" },
        { sha: tags, version: "0.1" },
      ]);
    });

    it("answers 502 when git cannot read the history, 404 for an unknown project, 400 for a bad skip", async () => {
      // Arrange
      const root = slash(ctx.code.folder("plain"));
      seedProject(root);

      // Act + Assert
      expect((await request(ctx.app).get(`/v1/projects/${rootKeyOf(root)}/landed`)).status).toBe(502);
      expect((await request(ctx.app).get("/v1/projects/nowhere/landed")).status).toBe(404);
      expect((await request(ctx.app).get(`/v1/projects/${rootKeyOf(root)}/landed`).query({ skip: -1 })).status).toBe(400);
    });
  });

  describe("a landed PR's detail (workbench FR-27, FR-28)", () => {
    const getDetail = async (id: string, sha: string) => {
      const res = await request(ctx.app).get(`/v1/projects/${id}/landed/${sha}`);
      expect(res.status).toBe(200);
      return landedPrDetailSchema.parse(res.body);
    };

    it("gives the commit's entries, body, version, session and its files against its parent with their diff", async () => {
      // Arrange
      const { root, id, repo } = newRepo();
      repo.commit("chore: start", { [CHANGELOG]: changelog([["0.1 — 2026-01-01", []]]), "src/a.ts": "one\ntwo\n", "old.ts": "gone\n" });
      repo.git("rm", "-q", "old.ts");
      const sha = repo.commit(
        "feat(home): tags",
        { [CHANGELOG]: changelog([["0.2 — 2026-01-02", ["Added — Tags.", "Fixed — A crash."]], ["0.1 — 2026-01-01", []]]), "src/a.ts": "one\n2\nthree\n", "logo.png": Buffer.from([0, 1, 2, 0, 255]), "my file.md": "# Hi\n" },
        "Stages:\n- **api**",
      );
      ctx.seed.session(buildSessionFile({ sessionId: "dev-tags", root, current: buildRun({ commits: [{ sha: sha.slice(0, 7), subject: "feat(home): tags" }] }) }));

      // Act
      const detail = await getDetail(id, sha.slice(0, 7));

      // Assert
      expect(detail.pr).toMatchObject({ sha, subject: "feat(home): tags", body: "Stages:\n- **api**", version: "0.2", entries: ["Added — Tags.", "Fixed — A crash."], sessionId: "dev-tags" });
      const files = detail.files ?? [];
      expect(files.map(({ file, status, added, removed }) => ({ file, status, added, removed }))).toEqual([
        { file: CHANGELOG, status: "M", added: 5, removed: 0 },
        { file: "logo.png", status: "A", added: null, removed: null },
        { file: "my file.md", status: "A", added: 1, removed: 0 },
        { file: "old.ts", status: "D", added: 0, removed: 1 },
        { file: "src/a.ts", status: "M", added: 2, removed: 1 },
      ]);
      const a = files.find((f) => f.file === "src/a.ts");
      expect(a?.diff).toMatch(/^diff --git a\/src\/a\.ts b\/src\/a\.ts\n/);
      expect(a?.diff).toContain("-two\n+2\n+three\n");
      expect(a?.diff).not.toContain("my file");
      expect(files.find((f) => f.file === "my file.md")?.diff).toContain("+# Hi");
      expect(files.find((f) => f.file === "logo.png")?.diff).toContain("Binary files");
      expect(files.every((f) => !f.isCut)).toBe(true);
    });

    it("shows a root commit's files, and finds the session through the recorded landing of its entry", async () => {
      // Arrange
      const { root, id, repo } = newRepo();
      const sha = repo.commit("feat(home): start", { [CHANGELOG]: changelog([["0.1 — 2026-01-01", ["Added — Start."]]]) });
      await ctx.db.insert(sessionLandings).values({ sessionId: "land-start", worktree: "start", worktreePath: `${root}/.claude/worktrees/start`, sha: "abc1234", developingSessionId: "dev-start", changelog: "- Added — Start.", linkedAt: new Date("2026-01-02T10:00:00Z") });

      // Act
      const detail = await getDetail(id, sha);

      // Assert
      expect(detail.pr?.sessionId).toBe("dev-start");
      expect(detail.files?.map((f) => f.file)).toEqual([CHANGELOG]);
    });

    // `project` BR-11, BR-13: an old PR's entries as the changelog reads them today; a rewrite's, its own only.
    it("gives an old PR's entries as the changelog holds them after a rewrite, and a rewrite's own entries", async () => {
      // Arrange
      const { root, id, repo } = newRepo();
      const tags = repo.commit("feat(home): tags", { [CHANGELOG]: changelog([["0.1 — 2026-01-01", ["Added — Tags."]]]) });
      const french = repo.commit("feat(french): French changelog", { [CHANGELOG]: changelog([["0.2 — 2026-01-02", ["Ajouté — Le changelog en français."]], ["0.1 — 2026-01-01", ["Ajouté — Des tags."]]]) }, "Version: 0.2");
      await ctx.db.insert(sessionLandings).values({ sessionId: "land-tags", worktree: "tags", worktreePath: `${root}/.claude/worktrees/tags`, sha: "abc1234", developingSessionId: "dev-tags", changelog: "- Added — Tags.", linkedAt: new Date("2026-01-02T10:00:00Z") });

      // Act
      const old = await getDetail(id, tags);
      const rewrite = await getDetail(id, french);

      // Assert
      expect(old.pr).toMatchObject({ entries: ["Ajouté — Des tags."], sessionId: "dev-tags" });
      expect(rewrite.pr).toMatchObject({ entries: ["Ajouté — Le changelog en français."], version: "0.2" });
    });

    it("gives the commit's own entries when git cannot blame the changelog", async () => {
      // Arrange
      const { root, id, repo } = newRepo();
      const tags = repo.commit("feat(home): tags", { [CHANGELOG]: changelog([["0.1 — 2026-01-01", ["Added — Tags."]]]) });
      // The changelog gone from HEAD: its blame fails.
      repo.git("rm", "-q", "--", CHANGELOG);
      repo.git("commit", "-q", "-m", "chore(app): drop the changelog");
      await ctx.db.insert(sessionLandings).values({ sessionId: "land-tags", worktree: "tags", worktreePath: `${root}/.claude/worktrees/tags`, sha: "abc1234", developingSessionId: "dev-tags", changelog: "- Added — Tags.", linkedAt: new Date("2026-01-02T10:00:00Z") });

      // Act
      const detail = await getDetail(id, tags);

      // Assert
      expect(detail.pr).toMatchObject({ sha: tags, entries: ["Added — Tags."], sessionId: "dev-tags" });
    });

    it("reads a commit git no longer has as unavailable, and rejects a sha that is not hex", async () => {
      // Arrange
      const { id, repo } = newRepo();
      repo.commit("chore: start", { "a.ts": "1\n" });

      // Act
      const gone = await getDetail(id, "deadbeef");
      const bad = await request(ctx.app).get(`/v1/projects/${id}/landed/--output=x`);

      // Assert
      expect(gone).toEqual({ pr: null, files: null });
      expect(bad.status).toBe(400);
    });
  });

  describe("an open PR's files (workbench FR-03)", () => {
    const entry = (root: string, worktree: string, branch: string) =>
      writeFileSync(
        join(root, ".git", "selo", "landings", `${worktree}.json`),
        JSON.stringify({ worktree, path: `${root}/.claude/worktrees/${worktree}`, branch, baseBranch: "main", sha: "a1b2c3d", subject: "feat(tags): tags", body: "", files: [], changelog: null, blueprint: null, readyAt: "2026-01-01T10:00:00.000Z", status: "ready", reason: null }),
      );
    const getFiles = async (id: string, worktree: string) => {
      const res = await request(ctx.app).get(`/v1/projects/${id}/landings/${worktree}/files`);
      expect(res.status).toBe(200);
      return prFilesResponseSchema.parse(res.body).files;
    };

    it("gives the files its branch changes against its merge base with the base branch", async () => {
      // Arrange
      const { root, id, repo } = newRepo();
      repo.commit("chore: start", { "a.ts": "1\n", "b.ts": "1\n" });
      repo.git("checkout", "-q", "-b", "claude/tags");
      repo.commit("feat(tags): tags", { "a.ts": "1\n2\n" });
      repo.git("checkout", "-q", "main");
      // The base branch moved on since: not this PR's change.
      repo.commit("fix: b", { "b.ts": "2\n" });
      mkdirSync(join(root, ".git", "selo", "landings"), { recursive: true });
      entry(root, "tags", "claude/tags");

      // Act
      const files = await getFiles(id, "tags");

      // Assert
      expect(files?.map(({ file, added, removed }) => ({ file, added, removed }))).toEqual([{ file: "a.ts", added: 1, removed: 0 }]);
      expect(files?.[0]?.diff).toContain("+2");
    });

    it("reads a branch git no longer has as unavailable, 404 for an unknown entry", async () => {
      // Arrange
      const { root, id, repo } = newRepo();
      repo.commit("chore: start", { "a.ts": "1\n" });
      mkdirSync(join(root, ".git", "selo", "landings"), { recursive: true });
      entry(root, "gone", "claude/gone");

      // Act + Assert
      expect(await getFiles(id, "gone")).toBeNull();
      expect((await request(ctx.app).get(`/v1/projects/${id}/landings/nope/files`)).status).toBe(404);
    });
  });

  // `project` BR-14: a release train's works keep one PR each, the commit adding each fragment, with the release's version.
  describe("a release commit (project BR-14)", () => {
    const FRAGMENTS = ".planning/changelog.d";
    const getLanded = async (id: string, skip?: number) => landedPrsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/landed`).query(skip === undefined ? {} : { skip }).expect(200)).body);
    const getDetail = async (id: string, sha: string) => landedPrDetailSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/landed/${sha}`).expect(200)).body);
    // A train: two landings each adding its fragment, then the release folding them into one version.
    const train = (repo: ReturnType<typeof createRepository>) => {
      repo.commit("feat(home): tags", { [CHANGELOG]: changelog([["0.1 — 2026-01-01", ["Ajouté — Le début."]]]) }, "Version: 0.1");
      const sizes = repo.commit("feat(size-guide): sizes", { [`${FRAGMENTS}/size-guide.md`]: "- Ajouté — Le guide des tailles.\n", "a.ts": "1\n" });
      const dark = repo.commit("feat(dark-mode): dark", { [`${FRAGMENTS}/dark-mode.md`]: "- Ajouté — Le mode sombre.\n", "b.ts": "1\n" });
      repo.git("rm", "-q", `${FRAGMENTS}/size-guide.md`, `${FRAGMENTS}/dark-mode.md`);
      const release = repo.commit(
        "chore(release): 0.2",
        { [CHANGELOG]: changelog([["0.2 — 2026-01-02", ["Ajouté — Le guide des tailles.", "Ajouté — Le mode sombre."]], ["0.1 — 2026-01-01", ["Ajouté — Le début."]]]), VERSION: "0.2\n" },
        "Version: 0.2",
      );
      return { sizes, dark, release };
    };

    it("lists each work the release folded as its own PR, its landing commit's sha and subject, the release's version", async () => {
      // Arrange
      const { id, repo } = newRepo();
      const { sizes, dark } = train(repo);

      // Act
      const landed = await getLanded(id);

      // Assert
      expect(landed.prs.map(({ sha, subject, version }) => ({ sha, subject, version }))).toEqual([
        { sha: dark, subject: "feat(dark-mode): dark", version: "0.2" },
        { sha: sizes, subject: "feat(size-guide): sizes", version: "0.2" },
        { sha: expect.any(String), subject: "feat(home): tags", version: "0.1" },
      ]);
      expect(landed.nextSkip).toBeNull();
    });

    it("keeps a commit folding leftover fragments and adding its own entry a PR of its own, beside the works it folded", async () => {
      // Arrange
      const { id, repo } = newRepo();
      repo.commit("feat(home): tags", { [CHANGELOG]: changelog([["0.1 — 2026-01-01", ["Ajouté — Le début."]]]) }, "Version: 0.1");
      const sizes = repo.commit("feat(size-guide): sizes", { [`${FRAGMENTS}/size-guide.md`]: "- Ajouté — Le guide des tailles.\n", "a.ts": "1\n" });
      repo.git("rm", "-q", `${FRAGMENTS}/size-guide.md`);
      const own = repo.commit(
        "feat(search): search",
        { [CHANGELOG]: changelog([["0.2 — 2026-01-02", ["Ajouté — La recherche.", "Ajouté — Le guide des tailles."]], ["0.1 — 2026-01-01", ["Ajouté — Le début."]]]), VERSION: "0.2\n" },
        "Version: 0.2",
      );

      // Act
      const landed = await getLanded(id);
      const detail = await getDetail(id, own);

      // Assert
      expect(landed.prs.map(({ sha, version }) => ({ sha, version }))).toEqual([
        { sha: own, version: "0.2" },
        { sha: sizes, version: "0.2" },
        { sha: expect.any(String), version: "0.1" },
      ]);
      expect(detail.pr).toMatchObject({ sha: own, entries: ["Ajouté — La recherche."] });
    });

    it("gives a folded work's detail its own entry and the release's version", async () => {
      // Arrange
      const { id, repo } = newRepo();
      const { sizes } = train(repo);

      // Act
      const detail = await getDetail(id, sizes);

      // Assert
      expect(detail.pr).toMatchObject({ sha: sizes, subject: "feat(size-guide): sizes", version: "0.2", entries: ["Ajouté — Le guide des tailles."] });
    });

    it("links each folded entry in the Journal to the commit that added its fragment", async () => {
      // Arrange
      const { id, repo } = newRepo();
      const { sizes, dark } = train(repo);

      // Act
      const res = await request(ctx.app).get(`/v1/projects/${id}/changelog/links`).expect(200);
      const links = (res.body as { links: { entry: string; sha: string | null }[] }).links;

      // Assert
      expect(links.filter((l) => l.entry !== "Ajouté — Le début.").map(({ entry, sha }) => ({ entry, sha }))).toEqual([
        { entry: "Ajouté — Le guide des tailles.", sha: sizes },
        { entry: "Ajouté — Le mode sombre.", sha: dark },
      ]);
    });

    it("keeps a release's works together on one page, the next page starting on the release", { timeout: 60_000 }, async () => {
      // Arrange
      const { id, repo } = newRepo();
      train(repo);
      const entries = ["Ajouté — Le guide des tailles.", "Ajouté — Le mode sombre."];
      for (let n = 1; n <= 29; n++) {
        entries.unshift(`Ajouté — Item ${n}.`);
        repo.commit(`feat(home): item ${n}`, { [CHANGELOG]: changelog([["0.2 — 2026-01-02", entries], ["0.1 — 2026-01-01", ["Ajouté — Le début."]]]) });
      }

      // Act
      const page1 = await getLanded(id);
      const page2 = await getLanded(id, page1.nextSkip ?? -1);

      // Assert
      expect(page1.prs).toHaveLength(29);
      expect(page2.prs.map((p) => p.subject)).toEqual(["feat(dark-mode): dark", "feat(size-guide): sizes", "feat(home): tags"]);
    });
  });
});
