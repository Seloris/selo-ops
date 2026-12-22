import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createJournalService } from "../../src/features/projects/projects.journal.js";
import { changelogLinksResponseSchema } from "../../src/features/projects/projects.schema.js";
import { createOpsExportReader } from "../../src/features/sessions/sessions.export.js";
import { createGitDiffReader } from "../../src/features/sessions/sessions.git.js";
import { sessionLandings } from "../../src/features/sessions/sessions.table.js";
import { buildExportSheet, buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { createTestContext } from "../setup.js";

// `projects` FR-18: each changelog entry's landing commit and its time (git blame of the base checkout) and the session that developed its work.

const slash = (path: string) => path.replace(/\\/g, "/");

function createRepository(root: string) {
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  for (const [key, value] of [["user.email", "test@example.com"], ["user.name", "Test"], ["commit.gpgsign", "false"], ["core.autocrlf", "false"]] as [string, string][]) git("config", key, value);
  const write = (file: string, content: string) => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), content);
  };
  // Each commit a second after the previous one, so that each line's landing time is known and its own.
  let tick = 0;
  const times = new Map<string, string>();
  const commit = (subject: string, files: Record<string, string>) => {
    for (const [file, content] of Object.entries(files)) write(file, content);
    if (Object.keys(files).length > 0) git("add", "--", ...Object.keys(files));
    const at = new Date(Date.UTC(2026, 0, 2, 10, 0, tick++)).toISOString();
    execFileSync("git", ["commit", "-q", "-a", "-m", subject], { cwd: root, env: { ...process.env, GIT_COMMITTER_DATE: at } });
    const sha = git("rev-parse", "HEAD");
    times.set(sha, at);
    return sha;
  };
  // The committer time of a commit made here, as the API gives it.
  const timeOf = (sha: string) => times.get(sha) ?? null;
  return { write, commit, timeOf };
}

const HEAD = "# Changelog\n\n## 0.2 — 2026-01-02\n\n";

describe("changelog links", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  const getLinks = async (id: string) => {
    const res = await request(ctx.app).get(`/v1/projects/${id}/changelog/links`);
    expect(res.status).toBe(200);
    return changelogLinksResponseSchema.parse(res.body).links;
  };

  const seedProject = (root: string) => ctx.seed.project(buildProjectFile({ root, sheets: [buildExportSheet()] }));

  it("gives an entry read while uncommitted its commit once made, the changelog's file left as it was", async () => {
    // Arrange
    const root = slash(ctx.code.folder("ledger"));
    const repo = createRepository(root);
    const first = repo.commit("feat(home): tags", { ".planning/changelog.md": `${HEAD}- Added — Tags on a todo.\n` });
    repo.write(".planning/changelog.md", `${HEAD}- Added — A due date on a todo.\n- Added — Tags on a todo.\n`);
    seedProject(root);
    const before = await getLinks(rootKeyOf(root));

    // Act
    const second = repo.commit("feat(home): due dates", {});
    const after = await getLinks(rootKeyOf(root));

    // Assert
    expect(before.map((l) => l.sha)).toEqual([first]);
    expect(after.map((l) => l.sha)).toEqual([second, first]);
  });

  describe("asked again while nothing moved", () => {
    // Its blames counted, the first one's outcome chosen by the test.
    const newJournal = (blameFirst?: () => Promise<never>) => {
      const root = slash(ctx.code.folder("ledger"));
      const repo = createRepository(root);
      const first = repo.commit("feat(home): tags", { ".planning/changelog.md": `${HEAD}- Added — Tags on a todo.\n` });
      const git = createGitDiffReader();
      let blames = 0;
      const unused = () => {
        throw new Error("not read for the links");
      };
      const journal = createJournalService({
        projects: { rootOf: () => root, list: unused, baseOf: unused, landingEntry: unused },
        opsExport: createOpsExportReader(ctx.code.folder("no-export")),
        git: { ...git, blame: (...args) => (++blames === 1 && blameFirst !== undefined ? blameFirst() : git.blame(...args)) },
        landings: { list: () => Promise.resolve([]) },
        landedRefOf: () => null,
      });
      return { repo, first, blames: () => blames, shas: async () => (await journal.changelogLinks("ledger")).map((l) => l.sha) };
    };

    it("blames the changelog once, and again after a commit", async () => {
      // Arrange
      const { repo, first, blames, shas } = newJournal();

      // Act
      const read = [await shas(), await shas()];
      const before = blames();
      repo.commit("docs: readme", { "README.md": "# Ledger\n" });
      read.push(await shas());

      // Assert
      expect(read).toEqual([[first], [first], [first]]);
      expect([before, blames()]).toEqual([1, 2]);
    });

    it("never keeps a failed blame", async () => {
      // Arrange
      const { first, shas } = newJournal(() => Promise.reject(new Error("git failed")));
      const failed = await shas();

      // Act
      const after = await shas();

      // Assert
      expect(failed).toEqual([]);
      expect(after).toEqual([first]);
    });
  });

  it("gives an entry its commit once the branch moved to it from another worktree", async () => {
    // Arrange: the base checkout's file already reads as the commit to come
    const root = slash(ctx.code.folder("ledger"));
    const repo = createRepository(root);
    const first = repo.commit("feat(home): tags", { ".planning/changelog.md": `${HEAD}- Added — Tags on a todo.\n` });
    const landed = `${HEAD}- Added — A due date on a todo.\n- Added — Tags on a todo.\n`;
    repo.write(".planning/changelog.md", landed);
    const worktree = slash(join(ctx.code.folder("ledger-worktrees"), "due-dates"));
    const inWorktree = (...args: string[]) => execFileSync("git", args, { cwd: worktree, encoding: "utf8" }).trim();
    execFileSync("git", ["worktree", "add", "-q", "--detach", worktree], { cwd: root });
    writeFileSync(join(worktree, ".planning", "changelog.md"), landed);
    inWorktree("commit", "-q", "-a", "-m", "feat(home): due dates");
    const second = inWorktree("rev-parse", "HEAD");
    seedProject(root);
    const before = await getLinks(rootKeyOf(root));

    // Act
    inWorktree("update-ref", "refs/heads/main", second);
    const after = await getLinks(rootKeyOf(root));

    // Assert
    expect(before.map((l) => l.sha)).toEqual([first]);
    expect(after.map((l) => l.sha)).toEqual([second, first]);
  });

  it("gives each entry the commit that wrote its line and the session that developed its work", async () => {
    // Arrange
    const root = slash(ctx.code.folder("ledger"));
    const repo = createRepository(root);
    const first = repo.commit("feat(home): tags", { ".planning/changelog.md": `${HEAD}- Added — Tags on a todo.\n` });
    const second = repo.commit("feat(home): due dates", { ".planning/changelog.md": `${HEAD}- Added — A due date on a todo.\n- Added — Tags on a todo.\n` });
    seedProject(root);
    // Straight on main: the session holding the commit developed it.
    ctx.seed.session(buildSessionFile({ sessionId: "dev-tags", root, current: buildRun({ commits: [{ sha: first.slice(0, 7), subject: "feat(home): tags" }] }) }));
    // Landed: the landing session holds the commit, the recorded developer wins.
    ctx.seed.session(buildSessionFile({ sessionId: "land-due", root, current: buildRun({ commits: [{ sha: second.slice(0, 7), subject: "feat(home): due dates" }] }) }));
    await ctx.db.insert(sessionLandings).values({ sessionId: "land-due", worktree: "due", worktreePath: `${root}/.claude/worktrees/due`, sha: "abc1234", developingSessionId: "dev-due", changelog: "- Added — A due date on a todo.", linkedAt: new Date("2026-01-02T10:00:00Z") });
    // Another project's landing of the same text is not this project's.
    await ctx.db.insert(sessionLandings).values({ sessionId: "land-other", worktree: "t", worktreePath: "C:/code/other/.claude/worktrees/t", sha: "def5678", developingSessionId: "dev-other", changelog: "- Added — Tags on a todo.", linkedAt: new Date("2026-01-03T10:00:00Z") });

    // Act
    const links = await getLinks(rootKeyOf(root));

    // Assert
    expect(links).toEqual([
      { entry: "Added — A due date on a todo.", sha: second, subject: "feat(home): due dates", sessionId: "dev-due", at: repo.timeOf(second) },
      { entry: "Added — Tags on a todo.", sha: first, subject: "feat(home): tags", sessionId: "dev-tags", at: repo.timeOf(first) },
    ]);
  });

  it("gives no session for a landing session holding the commit without a recorded developer, and skips an uncommitted entry", async () => {
    // Arrange
    const root = slash(ctx.code.folder("ledger"));
    const repo = createRepository(root);
    const sha = repo.commit("feat(home): tags", { ".planning/changelog.md": `${HEAD}- Added — Tags on a todo.\n` });
    repo.write(".planning/changelog.md", `${HEAD}- Fixed — Not committed yet.\n- Added — Tags on a todo.\n`);
    seedProject(root);
    ctx.seed.session(buildSessionFile({ sessionId: "land-tags", root, current: buildRun({ commits: [{ sha, subject: "feat(home): tags" }] }) }));
    await ctx.db.insert(sessionLandings).values({ sessionId: "land-tags", worktree: "tags", worktreePath: `${root}/.claude/worktrees/tags`, sha: "abc1234", developingSessionId: null, changelog: null, linkedAt: new Date("2026-01-02T10:00:00Z") });

    // Act
    const links = await getLinks(rootKeyOf(root));

    // Assert
    expect(links).toEqual([{ entry: "Added — Tags on a todo.", sha, subject: "feat(home): tags", sessionId: null, at: repo.timeOf(sha) }]);
  });

  // `project` BR-12, BR-13: a commit rewriting entry lines (a translation) keeps each rewritten line's commit and session.
  it("keeps, for each line a rewrite commit rewrote, the commit and session of the line it replaced, its own entry linking to it", async () => {
    // Arrange
    const root = slash(ctx.code.folder("ledger"));
    const repo = createRepository(root);
    const v1 = "## 0.1 — 2026-01-01\n\n";
    const v2 = "## 0.2 — 2026-01-02\n\n";
    const tags = repo.commit("feat(home): tags", { ".planning/changelog.md": `# Changelog\n\n${v1}- Added — Tags on a todo.\n` });
    const due = repo.commit("feat(home): due dates", { ".planning/changelog.md": `# Changelog\n\n${v2}- Fixed — A due date on a todo.\n\n${v1}- Added — Tags on a todo.\n` });
    const french = repo.commit("feat(french): French changelog", {
      ".planning/changelog.md": `# Changelog\n\n## 0.3 — 2026-01-03\n\n- Ajouté — Le changelog en français.\n\n${v2}- Corrigé — Une échéance sur un to-do.\n\n${v1}- Ajouté — Des tags sur un to-do.\n`,
    });
    // A second rewrite, adding no entry of its own: the line still goes back to the work that wrote it.
    repo.commit("docs(app): changelog wording", {
      ".planning/changelog.md": `# Changelog\n\n## 0.3 — 2026-01-03\n\n- Ajouté — Le changelog en français.\n\n${v2}- Corrigé — Une échéance sur un to-do.\n\n${v1}- Ajouté — Des étiquettes sur un to-do.\n`,
    });
    seedProject(root);
    ctx.seed.session(buildSessionFile({ sessionId: "dev-due", root, current: buildRun({ commits: [{ sha: due.slice(0, 7), subject: "feat(home): due dates" }] }) }));
    ctx.seed.session(buildSessionFile({ sessionId: "dev-french", root, current: buildRun({ commits: [{ sha: french.slice(0, 7), subject: "feat(french): French changelog" }] }) }));
    // The landing recorded the English text: its developer still wins once the line reads French.
    ctx.seed.session(buildSessionFile({ sessionId: "land-tags", root, current: buildRun({ commits: [{ sha: tags.slice(0, 7), subject: "feat(home): tags" }] }) }));
    await ctx.db.insert(sessionLandings).values({ sessionId: "land-tags", worktree: "tags", worktreePath: `${root}/.claude/worktrees/tags`, sha: "abc1234", developingSessionId: "dev-tags", changelog: "- Added — Tags on a todo.", linkedAt: new Date("2026-01-02T10:00:00Z") });

    // Act
    const links = await getLinks(rootKeyOf(root));

    // Assert
    expect(links).toEqual([
      { entry: "Ajouté — Le changelog en français.", sha: french, subject: "feat(french): French changelog", sessionId: "dev-french", at: repo.timeOf(french) },
      // A rewritten line keeps the time of the commit that first wrote it, not the rewrite's.
      { entry: "Corrigé — Une échéance sur un to-do.", sha: due, subject: "feat(home): due dates", sessionId: "dev-due", at: repo.timeOf(due) },
      { entry: "Ajouté — Des étiquettes sur un to-do.", sha: tags, subject: "feat(home): tags", sessionId: "dev-tags", at: repo.timeOf(tags) },
    ]);
  });

  it("keeps the commit of a line a rewrite only moved, dropping a conflict's markers", async () => {
    // Arrange
    const root = slash(ctx.code.folder("ledger"));
    const repo = createRepository(root);
    const screen = repo.commit("feat(home): screen tab", { ".planning/changelog.md": `${HEAD}<<<<<<< HEAD\n- Changed — A screen tab.\n=======\n` });
    const tint = repo.commit("fix(home): tint", { ".planning/changelog.md": `${HEAD}<<<<<<< HEAD\n- Changed — A screen tab.\n=======\n- Fixed — A tinted row.\n>>>>>>> side\n` });
    repo.commit("docs(home): changelog — drop the conflict markers", { ".planning/changelog.md": `${HEAD}- Fixed — A tinted row.\n- Changed — A screen tab.\n` });
    seedProject(root);

    // Act
    const links = await getLinks(rootKeyOf(root));

    // Assert
    expect(links.map(({ entry, sha }) => ({ entry, sha }))).toEqual([
      { entry: "Fixed — A tinted row.", sha: tint },
      { entry: "Changed — A screen tab.", sha: screen },
    ]);
  });

  it("keeps apart two rewritten lines under two equal version headings", async () => {
    // Arrange
    const root = slash(ctx.code.folder("ledger"));
    const repo = createRepository(root);
    const one = repo.commit("feat(home): one", { ".planning/changelog.md": `# Changelog\n\n## 0.1 — 2026-01-01\n\n- Added — One.\n` });
    const two = repo.commit("feat(home): two", { ".planning/changelog.md": `# Changelog\n\n## 0.1 — 2026-01-02\n\n- Added — Two.\n\n## 0.1 — 2026-01-01\n\n- Added — One.\n` });
    repo.commit("docs(app): changelog in French", { ".planning/changelog.md": `# Changelog\n\n## 0.1 — 2026-01-02\n\n- Ajouté — Deux.\n\n## 0.1 — 2026-01-01\n\n- Ajouté — Un.\n` });
    seedProject(root);

    // Act
    const links = await getLinks(rootKeyOf(root));

    // Assert
    expect(links.map(({ entry, sha }) => ({ entry, sha }))).toEqual([
      { entry: "Ajouté — Deux.", sha: two },
      { entry: "Ajouté — Un.", sha: one },
    ]);
  });

  it("gives no link, never an error, when the checkout is no git repository", async () => {
    // Arrange
    const root = slash(ctx.code.folder("plain"));
    mkdirSync(join(root, ".planning"), { recursive: true });
    writeFileSync(join(root, ".planning", "changelog.md"), `${HEAD}- Added — Tags.\n`);
    seedProject(root);

    // Act
    const links = await getLinks(rootKeyOf(root));

    // Assert
    expect(links).toEqual([]);
  });

  it("returns 404 for a project the export does not hold", async () => {
    // Act
    const res = await request(ctx.app).get("/v1/projects/nowhere/changelog/links");

    // Assert
    expect(res.status).toBe(404);
  });
});
