import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { deliveriesResponseSchema } from "../../src/features/projects/projects.schema.js";
import { buildExportSheet, buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { createTestContext } from "../setup.js";

// `deliveries` FR-01 to FR-05: every project's landed changelog entries, with their commit, time, version and session.

const slash = (path: string) => path.replace(/\\/g, "/");
const CHANGELOG = ".planning/changelog.md";

function createRepository(root: string) {
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  for (const [key, value] of [["user.email", "test@example.com"], ["user.name", "Test"], ["commit.gpgsign", "false"], ["core.autocrlf", "false"]] as [string, string][]) git("config", key, value);
  mkdirSync(join(root, ".planning"), { recursive: true });
  let tick = 0;
  // A string: the changelog's text; else each file's text, null removing it.
  const commit = (subject: string, files: string | Record<string, string | null>) => {
    for (const [file, text] of Object.entries(typeof files === "string" ? { [CHANGELOG]: files } : files)) {
      if (text === null) git("rm", "-q", "--", file);
      else {
        mkdirSync(dirname(join(root, file)), { recursive: true });
        writeFileSync(join(root, file), text);
        git("add", "--", file);
      }
    }
    // An offset, as git writes a release adder's date: the API still gives it in UTC.
    const at = new Date(Date.UTC(2026, 0, 2, 10, 0, tick++));
    execFileSync("git", ["commit", "-q", "-m", subject], { cwd: root, env: { ...process.env, GIT_COMMITTER_DATE: `${at.toISOString().slice(0, 19)}+00:00` } });
    return { sha: git("rev-parse", "HEAD"), at: at.toISOString() };
  };
  return { commit };
}

describe("deliveries", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  const seedProject = (root: string, name: string) => ctx.seed.project(buildProjectFile({ root, manifest: { name }, sheets: [buildExportSheet()] }));

  it("lists each project's landed entries with their commit, time, version and session, a failed git on one project leaving the others", async () => {
    // Arrange
    const root = slash(ctx.code.folder("ledger"));
    const repo = createRepository(root);
    const tags = repo.commit("feat(home): tags", "# Changelog\n\n## 0.2 — 2026-01-02\n\n- Ajouté — Des tags.\n");
    const due = repo.commit("fix(home): due dates", "# Changelog\n\n## 0.3 — 2026-01-02\n\n- Corrigé — Une échéance.\n\n## 0.2 — 2026-01-02\n\n- Ajouté — Des tags.\n");
    seedProject(root, "ledger");
    ctx.seed.session(buildSessionFile({ sessionId: "dev-due", root, current: buildRun({ commits: [{ sha: due.sha.slice(0, 7), subject: "fix(home): due dates" }] }) }));
    // No repository: its git fails.
    const plain = slash(ctx.code.folder("plain"));
    mkdirSync(join(plain, ".planning"), { recursive: true });
    writeFileSync(join(plain, CHANGELOG), "# Changelog\n\n- Ajouté — Rien.\n");
    seedProject(plain, "plain");
    // No changelog: nothing landed, no error.
    const bare = slash(ctx.code.folder("bare"));
    seedProject(bare, "bare");

    // Act
    const res = await request(ctx.app).get("/v1/deliveries");

    // Assert
    expect(res.status).toBe(200);
    const { projects } = deliveriesResponseSchema.parse(res.body);
    expect(projects).toEqual([
      { id: rootKeyOf(bare), sessionsProjectId: `${bare}/.git`, name: "bare", error: null, entries: [] },
      {
        id: rootKeyOf(root),
        sessionsProjectId: `${root}/.git`,
        name: "ledger",
        error: null,
        entries: [
          { entry: "Corrigé — Une échéance.", sha: due.sha, at: due.at, version: "0.3", sessionId: "dev-due" },
          { entry: "Ajouté — Des tags.", sha: tags.sha, at: tags.at, version: "0.2", sessionId: null },
        ],
      },
      { id: rootKeyOf(plain), sessionsProjectId: `${plain}/.git`, name: "plain", error: expect.any(String) as string, entries: [] },
    ]);
  });

  // `project` BR-14: a release train's entry is delivered by the commit adding its fragment, in the release's version.
  it("gives a released entry the commit that added its fragment and the release's version", async () => {
    // Arrange
    const root = slash(ctx.code.folder("ledger"));
    const repo = createRepository(root);
    repo.commit("feat(home): tags", "# Changelog\n\n## 0.1 — 2026-01-01\n\n- Ajouté — Des tags.\n");
    const sizes = repo.commit("feat(size-guide): sizes", { ".planning/changelog.d/size-guide.md": "- Ajouté — Le guide des tailles.\n" });
    repo.commit("chore(release): 0.2", {
      ".planning/changelog.d/size-guide.md": null,
      [CHANGELOG]: "# Changelog\n\n## 0.2 — 2026-01-02\n\n- Ajouté — Le guide des tailles.\n\n## 0.1 — 2026-01-01\n\n- Ajouté — Des tags.\n",
    });
    seedProject(root, "ledger");

    // Act
    const res = await request(ctx.app).get("/v1/deliveries");

    // Assert
    const { projects } = deliveriesResponseSchema.parse(res.body);
    expect(projects[0]?.entries[0]).toEqual({ entry: "Ajouté — Le guide des tailles.", sha: sizes.sha, at: sizes.at, version: "0.2", sessionId: null });
  });
});
