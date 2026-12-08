import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { baseBranchResponseSchema, prFilesResponseSchema, projectsResponseSchema } from "../../src/features/projects/projects.schema.js";
import { buildExportSheet, buildProjectFile, rootKeyOf } from "../factories.js";
import { createTestContext } from "../setup.js";

// `workbench` FR-58, `project` BR-15: the base branch read from the base checkout's selo.yaml, chosen among its local
// branches and written there alone. A real repository: the branches and the committed manifest are git's.

const slash = (path: string) => path.replace(/\\/g, "/");
const MANIFEST = "selo: 3.10.0\r\nname: ledger\r\nbase_branch: main  # landings go here\r\ncomponents:\r\n  - name: api\r\n";

describe("base branch", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  // A base checkout on main, its manifest committed, a branch `develop` beside it; the export still says `main`.
  const newRepo = ({ withManifest = true } = {}) => {
    const root = slash(ctx.code.folder("ledger"));
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
    git("init", "-q", "-b", "main");
    for (const [key, value] of [["user.email", "test@example.com"], ["user.name", "Test"], ["commit.gpgsign", "false"], ["core.autocrlf", "false"]] as [string, string][]) git("config", key, value);
    writeFileSync(join(root, withManifest ? "selo.yaml" : "a.txt"), MANIFEST);
    git("add", "--", withManifest ? "selo.yaml" : "a.txt");
    git("commit", "-q", "-m", "chore: start");
    git("branch", "develop");
    ctx.seed.project(buildProjectFile({ root, baseBranch: "main", sheets: [buildExportSheet()] }));
    return { root, id: rootKeyOf(root), git };
  };
  const show = (id: string) => request(ctx.app).get(`/v1/projects/${id}/base-branch`);
  const save = (id: string, branch: string) => request(ctx.app).put(`/v1/projects/${id}/base-branch`).send({ branch });

  it("gives the manifest's base branch, the local branches and whether it differs from the committed one", async () => {
    // Arrange
    const { id } = newRepo();

    // Act
    const res = await show(id).expect(200);

    // Assert
    expect(baseBranchResponseSchema.parse(res.body)).toEqual({ branch: "main", branches: ["develop", "main"], isUncommitted: false });
  });

  it("rewrites only the key's value, uncommitted, and every reader of the base branch takes it at once", async () => {
    // Arrange
    const { root, id, git } = newRepo();
    // A branch whose diff against develop is empty and against main is not: the entry still names main.
    git("checkout", "-q", "-b", "tags", "develop");
    writeFileSync(join(root, "b.txt"), "b\n");
    git("add", "--", "b.txt");
    git("commit", "-q", "-m", "feat: b");
    git("checkout", "-q", "main");
    git("branch", "-f", "develop", "tags");
    const entry = { worktree: "tags", path: `${root}/.claude/worktrees/tags`, branch: "tags", baseBranch: "main", sha: "a1b2c3d", subject: "feat: b", body: "", files: ["b.txt"], changelog: null, blueprint: null, readyAt: "2026-01-01T10:00:00.000Z", status: "ready", reason: null };
    mkdirSync(join(root, ".git", "selo", "landings"), { recursive: true });
    writeFileSync(join(root, ".git", "selo", "landings", "tags.json"), JSON.stringify(entry));

    // Act
    const res = await save(id, "develop").expect(200);
    const projects = projectsResponseSchema.parse((await request(ctx.app).get("/v1/projects").expect(200)).body).projects;
    const files = prFilesResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/landings/tags/files`).expect(200)).body);

    // Assert
    expect(baseBranchResponseSchema.parse(res.body)).toEqual({ branch: "develop", branches: ["develop", "main", "tags"], isUncommitted: true });
    expect(readFileSync(join(root, "selo.yaml"), "utf8")).toBe(MANIFEST.replace("base_branch: main", "base_branch: develop"));
    expect(git("status", "--porcelain", "--", "selo.yaml")).toBe("M selo.yaml");
    expect(projects.find((p) => p.id === id)?.baseBranch).toBe("develop");
    expect(files.files).toEqual([]);
  });

  it("refuses a branch the repository does not have, the manifest untouched", async () => {
    // Arrange
    const { root, id } = newRepo();

    // Act
    const res = await save(id, "release/9");

    // Assert
    expect(res.status).toBe(400);
    expect(readFileSync(join(root, "selo.yaml"), "utf8")).toBe(MANIFEST);
  });

  it("refuses to read or write when the base checkout has no selo.yaml", async () => {
    // Arrange
    const { id } = newRepo({ withManifest: false });

    // Act
    const read = await show(id);
    const written = await save(id, "develop");

    // Assert
    expect([read.status, read.body.code]).toEqual([409, "manifest_missing"]);
    expect([written.status, written.body.code]).toEqual([409, "manifest_missing"]);
  });

  it("answers 404 for a project the export does not list", async () => {
    // Act
    const res = await show("nowhere");

    // Assert
    expect(res.status).toBe(404);
  });
});
