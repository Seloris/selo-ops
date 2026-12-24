import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BackgroundJob } from "../../src/features/launches/launches.launcher.js";
import { landingsResponseSchema } from "../../src/features/projects/projects.schema.js";
import { createSessionLinkRepository } from "../../src/features/sessions/sessions.repository.js";
import { buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { createTestContext, initRepository } from "../setup.js";

// `project` BR-17: a landing entry « landing » with no landing at work.

const slash = (path: string) => path.replace(/\\/g, "/");
const LANDING_ID = "6d2f8a14-3b7c-4e95-a0d1-c8e4b2f7a936";
const AGAIN_ID = "7e3a5c10-4d7c-4e28-b6f1-2a8c0d9e7f53";

describe("stalled landing entries", () => {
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
    ctx.seed.project(buildProjectFile({ root, baseBranch: "main" }));
    ctx.clock.set("2026-11-23T10:00:00.000Z");
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
  });

  const write = (path: string, text: string) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  };
  const pathOf = (worktree: string) => `${root}/.claude/worktrees/${worktree}`;
  const fileOf = (worktree: string) => join(root, ".git", "selo", "landings", `${worktree}.json`);
  // The entry's file, written now: its time no longer matters (#228).
  const entry = (worktree: string, rec: Record<string, unknown> = {}) => {
    const e = { worktree, path: pathOf(worktree), branch: worktree, baseBranch: "main", sha: "a1b2c3d", subject: "feat(home): tags", body: "", files: [], changelog: null, blueprint: null, readyAt: "2026-11-20T10:00:00.000Z", status: "landing", reason: null, ...rec };
    write(fileOf(worktree), JSON.stringify(e));
  };
  const gitRecord = (worktree: string) => write(join(root, ".git", "worktrees", worktree, "gitdir"), `${pathOf(worktree)}/.git\n`);
  const landings = async () => landingsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/landings`).expect(200)).body).entries;
  const stalls = async () => Object.fromEntries((await landings()).map((e) => [e.worktree, e.stall]));
  const launch = (worktree: string) => request(ctx.app).post(`/v1/projects/${id}/landings/${worktree}/launch`);
  const answer = (sessionId: string) => ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: `bg-${sessionId.slice(0, 4)}`, sessionId }));
  const landingSession = (phase: "working" | "job-done") => ctx.seed.session(buildSessionFile({ sessionId: LANDING_ID, root, writtenAt: "2026-11-23T10:00:00.000Z", current: buildRun({ phase }) }));

  it("reads an entry « landing » with no landing session as interrupted, and launches it as a « Prêt » one, its file left as it is", async () => {
    // Arrange
    gitRecord("tags");
    entry("tags");
    answer(LANDING_ID);
    const before = readFileSync(fileOf("tags"), "utf8");

    // Act
    const stall = await stalls();
    const res = await launch("tags");

    // Assert
    expect(stall).toEqual({ tags: "interrupted" });
    expect(res.status).toBe(201);
    expect(ctx.launches).toHaveLength(1);
    expect(readFileSync(fileOf("tags"), "utf8")).toBe(before);
  });

  // #228: tools-factory's resizable-window, set « landing » by its own worktree session 23 s after its registration, no
  // landing session ever started: « Merging… » on the board, out of « File de merge ».
  it("reads an entry « landing » just written with no landing session as interrupted, its file time ignored, and launches it", async () => {
    // Arrange
    gitRecord("resizable-window");
    entry("resizable-window", { readyAt: new Date(ctx.clock.now().getTime() - 6 * 60_000 - 23_000).toISOString() });
    answer(LANDING_ID);

    // Act
    const stall = await stalls();
    const res = await launch("resizable-window");

    // Assert
    expect(stall).toEqual({ "resizable-window": "interrupted" });
    expect(res.status).toBe(201);
  });

  it("reads « Prêt », « Échec » and orphan entries as never stalled", async () => {
    // Arrange
    for (const name of ["ready", "failed"]) {
      gitRecord(name);
      entry(name, { status: name });
    }
    entry("gone");

    // Act, Assert
    expect(await stalls()).toEqual({ ready: null, failed: null, gone: null });
  });

  it("is under way while the landing session holding its worktree runs, and launched again once that one ended, whatever its commit", async () => {
    // Arrange
    gitRecord("tags");
    entry("tags", { status: "ready" });
    answer(LANDING_ID);
    await launch("tags").expect(201);
    landingSession("working");
    entry("tags");

    // Act
    const running = await stalls();
    const refused = await launch("tags");
    landingSession("job-done");
    const ended = (await landings())[0];
    answer(AGAIN_ID);
    const again = await launch("tags");

    // Assert
    expect(running).toEqual({ tags: null });
    expect(refused.body.code).toBe("landing_not_ready");
    expect(ended).toMatchObject({ stall: "interrupted", isLaunched: false });
    expect(again.status).toBe(201);
  });

  it("is interrupted, and launched again, once the process of its landing session died without its end hook (session BR-23)", async () => {
    // Arrange
    gitRecord("tags");
    entry("tags", { status: "ready" });
    answer(LANDING_ID);
    await launch("tags").expect(201);
    const at = "2026-11-23T09:45:00.000Z";
    ctx.seed.session(buildSessionFile({ sessionId: LANDING_ID, root, status: "live", writtenAt: at, current: buildRun({ phase: "working", updatedAt: at }) }));
    entry("tags");

    // Act
    const stall = await stalls();
    answer(AGAIN_ID);
    const res = await launch("tags");

    // Assert
    expect(stall).toEqual({ tags: "interrupted" });
    expect(res.status).toBe(201);
  });

  it("is under way while its landing session waits for the quota's reset, no other landing started meanwhile (session BR-116)", async () => {
    // Arrange
    for (const name of ["tags", "sizes"]) gitRecord(name);
    entry("tags", { status: "ready" });
    entry("sizes", { sha: "e5f6a7b", status: "ready" });
    answer(LANDING_ID);
    await launch("tags").expect(201);
    const at = ctx.clock.now().toISOString();
    ctx.seed.session(buildSessionFile({ sessionId: LANDING_ID, root, writtenAt: at, status: "ended", close: { ok: false, blockers: ["not-done"] }, current: buildRun({ phase: "stopped", error: "rate_limit", updatedAt: at }) }));
    await createSessionLinkRepository(ctx.db).saveMany([{ sessionId: LANDING_ID, origin: "cli", jobId: "bg-6d2f", bridgeSessionId: null, desktopSessionId: null }]);
    entry("tags");
    await ctx.watch().tick();

    // Act
    const during = await stalls();
    const other = await launch("sizes");

    // Assert
    expect(during).toMatchObject({ tags: null });
    expect([other.status, other.body.code]).toEqual([409, "landing_running"]);
  });

  it("is under way while its landing session starts, another worktree's entry interrupted meanwhile, its launch refused with 409 landing_running", async () => {
    // Arrange
    for (const name of ["tags", "sizes"]) gitRecord(name);
    entry("tags");
    entry("sizes", { sha: "e5f6a7b" });
    let started: ((job: BackgroundJob) => void) | null = null;
    ctx.answerLaunch(() => new Promise<BackgroundJob>((resolve) => (started = resolve)));
    const starting = launch("tags").then((res) => res.status);
    await vi.waitFor(() => expect(started).not.toBeNull());

    // Act
    const during = await stalls();
    const other = await launch("sizes");
    (started as unknown as (job: BackgroundJob) => void)({ id: "bg-6d2f", sessionId: LANDING_ID });

    // Assert
    expect(during).toEqual({ tags: null, sizes: "interrupted" });
    expect([other.status, other.body.code]).toEqual([409, "landing_running"]);
    expect(await starting).toBe(201);
  });

  it("lands with a release train", async () => {
    // Arrange
    for (const name of ["tags", "sizes"]) gitRecord(name);
    entry("tags");
    entry("sizes", { sha: "e5f6a7b", status: "ready" });
    answer(LANDING_ID);

    // Act
    const res = await request(ctx.app).post(`/v1/projects/${id}/landings/train`).send({ worktrees: ["tags", "sizes"] });

    // Assert
    expect(res.status).toBe(201);
  });

  it("is never landed again once its work is on the base branch, squashed, its changelog fragment folded", async () => {
    // Arrange
    const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
    const add = (cwd: string, file: string, text: string) => {
      write(join(cwd, file), text);
      git(cwd, "add", "--", file);
    };
    initRepository(root);
    add(root, ".planning/changelog.md", "# Changelog\n");
    git(root, "commit", "-q", "-m", "chore: start");
    git(root, "worktree", "add", "-q", "-b", "tags", pathOf("tags"), "main");
    add(pathOf("tags"), "b.txt", "tags\n");
    add(pathOf("tags"), ".planning/changelog.d/tags.md", "- Ajouté — Filtre par tag.\n");
    git(pathOf("tags"), "commit", "-q", "-m", "feat(home): tags");
    entry("tags", { sha: git(pathOf("tags"), "rev-parse", "--short", "HEAD") });
    const before = await stalls();
    // The landing's squash: the same file, the fragment folded into the changelog.
    add(root, "b.txt", "tags\n");
    add(root, ".planning/changelog.md", "# Changelog\n\n## 0.2 — 2026-11-23\n\n- Ajouté — Filtre par tag.\n");
    git(root, "commit", "-q", "-m", "feat(home): tags");

    // git's answer is kept 30 s.
    ctx.clock.set("2026-11-23T10:00:30.000Z");

    // Act
    const after = await stalls();
    const res = await launch("tags");

    // Assert
    expect([before, after]).toEqual([{ tags: "interrupted" }, { tags: "on_base" }]);
    expect([res.status, res.body.code]).toEqual([409, "landing_on_base"]);
    expect(ctx.launches).toEqual([]);
  });
});
