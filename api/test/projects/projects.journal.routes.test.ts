import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { changelogLinksResponseSchema } from "../../src/features/projects/projects.schema.js";
import { sessionLandings } from "../../src/features/sessions/sessions.table.js";
import { buildExportSheet, buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { createTestContext } from "../setup.js";

// `projects` FR-18: each changelog entry's landing commit (git blame of the base checkout) and the session that developed its work.

const slash = (path: string) => path.replace(/\\/g, "/");

function createRepository(root: string) {
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  for (const [key, value] of [["user.email", "test@example.com"], ["user.name", "Test"], ["commit.gpgsign", "false"], ["core.autocrlf", "false"]]) git("config", key, value);
  const write = (file: string, content: string) => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), content);
  };
  const commit = (subject: string, files: Record<string, string>) => {
    for (const [file, content] of Object.entries(files)) write(file, content);
    git("add", "--", ...Object.keys(files));
    git("commit", "-q", "-m", subject);
    return git("rev-parse", "HEAD");
  };
  return { write, commit };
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
      { entry: "Added — A due date on a todo.", sha: second, subject: "feat(home): due dates", sessionId: "dev-due" },
      { entry: "Added — Tags on a todo.", sha: first, subject: "feat(home): tags", sessionId: "dev-tags" },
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
    expect(links).toEqual([{ entry: "Added — Tags on a todo.", sha, subject: "feat(home): tags", sessionId: null }]);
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
