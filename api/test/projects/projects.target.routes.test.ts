import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { landingCommandOf } from "../../src/features/launches/launches.prompt.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildProjectFile, rootKeyOf } from "../factories.js";
import { createTestContext } from "../setup.js";

// `settings` BR-31: a work lands on its target branch only from a checkout of the project that holds that branch.

const TARGET = "feat/user/daniel";
const slash = (path: string) => path.replace(/\\/g, "/");

describe("landing on a target branch", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let root: string;
  let id: string;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
    root = slash(ctx.code.repo("kookiz", "develop"));
    id = rootKeyOf(root);
    ctx.seed.project(buildProjectFile({ root, branch: "develop", baseBranch: "develop", manifest: { name: "kookiz" } }));
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
  });

  const write = (path: string, text: string) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  };
  const pathOf = (worktree: string) => `${root}/.claude/worktrees/${worktree}`;
  // A « Prêt » entry and git's record of its worktree.
  const entry = (worktree: string, baseBranch: string, readyAt = "2026-12-14T10:00:00.000Z") => {
    write(join(root, ".git", "worktrees", worktree, "gitdir"), `${pathOf(worktree)}/.git\n`);
    // selo records the target on the work's branch; the base, by default, it leaves unset.
    if (baseBranch !== "develop") appendFileSync(join(root, ".git", "config"), `[branch "fix/${worktree}"]\n\tseloTarget = ${baseBranch}\n`);
    write(join(root, ".git", "selo", "landings", `${worktree}.json`), JSON.stringify({ worktree, path: pathOf(worktree), branch: `fix/${worktree}`, baseBranch, sha: "a1b2c3d", subject: `fix(menu): ${worktree}`, readyAt, status: "ready" }));
  };
  // The checkout that has the target checked out, a worktree of the project the export lists.
  const targetCheckout = () => {
    const folder = slash(ctx.code.worktree(root, "daniel", TARGET));
    ctx.seed.project(buildProjectFile({ root: folder, repo: `${root}/.git`, branch: TARGET, baseBranch: "develop" }));
    return folder;
  };
  const launch = (worktree: string) => request(ctx.app).post(`/v1/projects/${id}/landings/${worktree}/launch`);
  const train = (worktrees: string[]) => request(ctx.app).post(`/v1/projects/${id}/landings/train`).send({ worktrees });

  it("launches the landing in the checkout holding the target, its request naming the target and skipping the project's own steps", async () => {
    // Arrange
    entry("allergens", TARGET);
    const folder = targetCheckout();

    // Act
    const res = await launch("allergens");

    // Assert
    expect(res.status).toBe(201);
    expect(ctx.launches.map((l) => [slash(l.cwd), l.command])).toEqual([[folder, landingCommandOf("allergens", TARGET)]]);
    expect(landingCommandOf("allergens", TARGET)).not.toContain("land.mjs before");
  });

  it("launches a landing on the base in the base checkout, with the project's own steps", async () => {
    // Arrange
    entry("allergens", "develop");

    // Act
    const res = await launch("allergens");

    // Assert
    expect(res.status).toBe(201);
    expect(ctx.launches.map((l) => [slash(l.cwd), l.command])).toEqual([[root, landingCommandOf("allergens")]]);
  });

  it("refuses it in French when no checkout holds the target, starting nothing", async () => {
    // Arrange
    entry("allergens", TARGET);

    // Act
    const res = await launch("allergens");

    // Assert
    expect(res.status).toBe(409);
    expect(res.body as ProblemDetails).toMatchObject({ code: "target_not_checked_out", detail: `Aucun dossier de kookiz n'a ${TARGET} d'extraite.` });
    expect(ctx.launches).toEqual([]);
  });

  it("refuses an entry whose branch is no branch name, before looking for its checkout, starting nothing", async () => {
    // Arrange
    entry("allergens", "feat;$(rm)");

    // Act
    const res = await launch("allergens");

    // Assert
    expect(res.status).toBe(409);
    expect((res.body as ProblemDetails).code).toBe("landing_branch_invalid");
    expect(ctx.launches).toEqual([]);
  });

  it("refuses a train whose works go to different branches", async () => {
    // Arrange
    entry("allergens", TARGET);
    entry("prices", "develop");
    targetCheckout();

    // Act
    const res = await train(["allergens", "prices"]);

    // Assert
    expect(res.status).toBe(409);
    expect((res.body as ProblemDetails).code).toBe("landing_targets_differ");
    expect(ctx.launches).toEqual([]);
  });

  it("lands on its own the next entry while the oldest's target is checked out nowhere, and never launches that one", async () => {
    // Arrange
    await request(ctx.app).put(`/v1/projects/${id}/settings`).send({ SELO_MERGE: "auto" }).expect(200);
    entry("allergens", TARGET, "2026-12-14T09:00:00.000Z");
    entry("prices", "develop", "2026-12-14T10:00:00.000Z");

    // Act
    await ctx.app.autoLanding().tick();

    // Assert
    expect(ctx.launches.map((l) => l.command)).toEqual([landingCommandOf("prices")]);
  });

  it("lands on its own the next entry while the oldest's branch is no branch name", async () => {
    // Arrange
    await request(ctx.app).put(`/v1/projects/${id}/settings`).send({ SELO_MERGE: "auto" }).expect(200);
    entry("allergens", "feat;$(rm)", "2026-12-14T09:00:00.000Z");
    entry("prices", "develop", "2026-12-14T10:00:00.000Z");

    // Act
    await ctx.app.autoLanding().tick();

    // Assert
    expect(ctx.launches.map((l) => l.command)).toEqual([landingCommandOf("prices")]);
  });
});
