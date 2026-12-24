import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { parseWorktrees } from "../../src/features/projects/projects.cleanup.js";
import { sessionLandings } from "../../src/features/sessions/sessions.table.js";
import { cleanupPreviewSchema, cleanupResultSchema } from "../../src/features/projects/projects.schema.js";
import { buildExportSheet, buildProjectFile, buildSessionFile, rootKeyOf } from "../factories.js";
import { createTestContext, initRepository } from "../setup.js";

// `workbench` FR-59, `project` BR-16: the worktrees whose work landed, listed and removed with their branches. A real
// repository and real worktrees: git's record and refusals are what these routes rely on.

const slash = (path: string) => path.replace(/\\/g, "/");

describe("worktree cleanup routes", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  // A base checkout on main and its worktrees under .claude/worktrees/{name}, each on branch wt-{name}.
  const newRepo = (name: string) => {
    const root = slash(ctx.code.folder(name));
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
    initRepository(root);
    const commit = (cwd: string, subject: string, file: string, content: string) => {
      writeFileSync(join(cwd, file), content);
      execFileSync("git", ["add", "--", file], { cwd });
      execFileSync("git", ["commit", "-q", "-m", subject], { cwd });
    };
    commit(root, "chore: start", "a.txt", "1\n");
    const worktree = (wt: string) => {
      const path = `${root}/.claude/worktrees/${wt}`;
      git("worktree", "add", "-q", "-b", `wt-${wt}`, path, "main");
      return path;
    };
    ctx.seed.project(buildProjectFile({ root, baseBranch: "main", sheets: [buildExportSheet()] }));
    return { root, id: rootKeyOf(root), git, commit, worktree };
  };

  const preview = async (id: string) => {
    const res = await request(ctx.app).get(`/v1/projects/${id}/worktrees/cleanup`);
    expect(res.status).toBe(200);
    return cleanupPreviewSchema.parse(res.body).worktrees;
  };

  it("lists a merged worktree and a squash-landed one, not one whose work is not on the base branch", async () => {
    // Arrange
    const repo = newRepo("ledger");
    repo.worktree("merged");
    const landed = repo.worktree("landed");
    repo.commit(landed, "feat(home): tags", "b.txt", "tags\n");
    // The landing's squash commit: the same subject on main.
    repo.commit(repo.root, "feat(home): tags", "b.txt", "tags\n");
    const open = repo.worktree("open");
    repo.commit(open, "feat(home): due dates", "c.txt", "due\n");

    // Act
    const worktrees = await preview(repo.id);

    // Assert
    expect(worktrees.map(({ worktree, branch, skip }) => ({ worktree, branch, skip }))).toEqual([
      { worktree: "landed", branch: "wt-landed", skip: null },
      { worktree: "merged", branch: "wt-merged", skip: null },
    ]);
    expect(worktrees.every((w) => w.sizeBytes > 0)).toBe(true);
  });

  it("skips a worktree with uncommitted changes, a live session or a landing entry, with its reason", async () => {
    // Arrange
    const repo = newRepo("ledger");
    const dirty = repo.worktree("dirty");
    writeFileSync(join(dirty, "new.txt"), "draft\n");
    const busy = repo.worktree("busy");
    ctx.seed.session(buildSessionFile({ root: busy, status: "live" }));
    const ended = repo.worktree("ended");
    ctx.seed.session(buildSessionFile({ root: ended, status: "ended" }));
    const queued = repo.worktree("queued");
    const landings = join(repo.root, ".git", "selo", "landings");
    mkdirSync(landings, { recursive: true });
    writeFileSync(join(landings, "queued.json"), JSON.stringify({ worktree: "queued", path: queued, branch: "wt-queued", baseBranch: "main", sha: "abcdef1", subject: "feat(home): x", readyAt: "2026-11-30T10:00:00Z", status: "ready" }));

    // Act
    const worktrees = await preview(repo.id);

    // Assert
    expect(Object.fromEntries(worktrees.map((w) => [w.worktree, w.skip]))).toEqual({ busy: "live_session", dirty: "uncommitted", ended: null, queued: "merge_queue" });
  });

  it("removes the worktrees named and still removable, then their branches, and says the space freed", async () => {
    // Arrange
    const repo = newRepo("ledger");
    const merged = repo.worktree("merged");
    const dirty = repo.worktree("dirty");
    writeFileSync(join(dirty, "new.txt"), "draft\n");
    const open = repo.worktree("open");
    repo.commit(open, "feat(home): due dates", "c.txt", "due\n");
    const size = (await preview(repo.id)).find((w) => w.worktree === "merged")?.sizeBytes;

    // Act
    const res = await request(ctx.app).post(`/v1/projects/${repo.id}/worktrees/cleanup`).send({ worktrees: ["merged", "dirty", "open"] });

    // Assert
    expect(res.status).toBe(200);
    const result = cleanupResultSchema.parse(res.body);
    expect(result.removed).toEqual([{ worktree: "merged", sizeBytes: size }]);
    expect(result.freedBytes).toBe(size);
    expect(result.failed).toEqual([
      { worktree: "dirty", reason: "uncommitted", message: null },
      { worktree: "open", reason: "not_cleanable", message: null },
    ]);
    expect(existsSync(merged)).toBe(false);
    expect(existsSync(dirty)).toBe(true);
    expect(repo.git("branch", "--list", "wt-merged")).toBe("");
    expect(repo.git("branch", "--list", "wt-open")).not.toBe("");
  });

  it("does not list a worktree whose commit shares a landed subject but not its content, nor one made outside .claude/worktrees", async () => {
    // Arrange
    const repo = newRepo("ledger");
    const reworked = repo.worktree("reworked");
    repo.commit(reworked, "feat(home): tags", "b.txt", "tags, reworked\n");
    repo.commit(repo.root, "feat(home): tags", "b.txt", "tags\n");
    repo.git("worktree", "add", "-q", "-b", "by-hand", `${repo.root}/elsewhere`, "main");

    // Act
    const worktrees = await preview(repo.id);

    // Assert
    expect(worktrees).toEqual([]);
  });

  it("lists the worktrees of a train that changed one file, each landed with the other's change, and not before its landing is recorded", async () => {
    // Arrange
    const repo = newRepo("ledger");
    repo.commit(repo.root, "chore: list", "list.txt", "a\nb\nc\nd\ne\n");
    const [tags, sizes] = [repo.worktree("tags"), repo.worktree("sizes")];
    repo.commit(tags, "feat(home): tags", "list.txt", "A\nb\nc\nd\ne\n");
    repo.commit(sizes, "feat(home): sizes", "list.txt", "a\nb\nc\nd\nE\n");
    repo.commit(repo.root, "feat(home): tags", "list.txt", "A\nb\nc\nd\ne\n");
    repo.commit(repo.root, "feat(home): sizes", "list.txt", "A\nb\nc\nd\nE\n");
    const minutes = (n: number) => new Date(Date.now() + n * 60_000);
    ctx.seed.session(buildSessionFile({ sessionId: "land-1", root: repo.root, status: "ended", writtenAt: minutes(1).toISOString() }));
    const before = await preview(repo.id);
    await ctx.db.insert(sessionLandings).values([tags, sizes].map((path, i) => ({ sessionId: "land-1", worktree: ["tags", "sizes"][i]!, worktreePath: path, sha: repo.git("rev-parse", "--short", `wt-${["tags", "sizes"][i]!}`), subject: `feat(home): ${["tags", "sizes"][i]!}`, linkedAt: minutes(-1) })));

    // Act
    const after = await preview(repo.id);

    // Assert
    expect(before.map((w) => w.worktree)).toEqual(["tags"]);
    expect(after.map((w) => [w.worktree, w.skip])).toEqual([["sizes", null], ["tags", null]]);
  });

  it("lists a worktree whose changelog fragment its landing folded, not one whose fragment is gone without its entry", async () => {
    // Arrange
    const repo = newRepo("ledger");
    mkdirSync(join(repo.root, ".planning"));
    repo.commit(repo.root, "docs: changelog", ".planning/changelog.md", "# Changelog\n");
    for (const [name, landed] of [["folded", "- Ajouté — folded.\n"], ["lost", "- Ajouté — Autre chose.\n"]] as const) {
      const path = repo.worktree(name);
      mkdirSync(join(path, ".planning", "changelog.d"), { recursive: true });
      writeFileSync(join(path, `${name}.txt`), "work\n");
      execFileSync("git", ["add", "--", `${name}.txt`], { cwd: path });
      repo.commit(path, `feat(home): ${name}`, `.planning/changelog.d/${name}.md`, `- Ajouté — ${name}.\n`);
      writeFileSync(join(repo.root, `${name}.txt`), "work\n");
      repo.git("add", "--", `${name}.txt`);
      repo.commit(repo.root, `feat(home): ${name}`, ".planning/changelog.md", `# Changelog\n\n${landed}`);
    }

    // Act
    const worktrees = await preview(repo.id);

    // Assert
    expect(worktrees.map((w) => w.worktree)).toEqual(["folded"]);
  });

  it("removes a squash-landed worktree and its branch, a stale Claude Code lock lifted, and skips one a live lock holds", async () => {
    // Arrange
    const repo = newRepo("ledger");
    const landed = repo.worktree("landed");
    repo.commit(landed, "feat(home): tags", "b.txt", "tags\n");
    repo.commit(repo.root, "feat(home): tags", "b.txt", "tags\n");
    repo.git("worktree", "lock", "--reason", "claude session landed (pid 999999999)", landed);
    const held = repo.worktree("held");
    repo.git("worktree", "lock", "--reason", `claude session held (pid ${String(process.pid)})`, held);

    // Act
    const res = await request(ctx.app).post(`/v1/projects/${repo.id}/worktrees/cleanup`).send({ worktrees: ["landed", "held"] });

    // Assert
    expect(res.status).toBe(200);
    const result = cleanupResultSchema.parse(res.body);
    expect(result.removed.map((w) => w.worktree)).toEqual(["landed"]);
    expect(result.failed).toEqual([{ worktree: "held", reason: "live_session", message: null }]);
    expect(existsSync(landed)).toBe(false);
    expect(repo.git("branch", "--list", "wt-landed")).toBe("");
    expect(existsSync(held)).toBe(true);
  });

  // `project` BR-18: Selo Ops' own pass, its tick run by hand.
  describe("own pass", () => {
    const save = (autoCleanup: boolean) => request(ctx.app).patch("/v1/settings").send({ seloOps: { autoCleanup } }).expect(200);

    it("removes the worktrees « Nettoyer » would, with their branches, keeps the others, and shows its result on the project", async () => {
      // Arrange
      const repo = newRepo("ledger");
      const merged = repo.worktree("merged");
      const dirty = repo.worktree("dirty");
      writeFileSync(join(dirty, "new.txt"), "draft\n");
      const busy = repo.worktree("busy");
      ctx.seed.session(buildSessionFile({ root: busy, status: "live" }));
      const open = repo.worktree("open");
      repo.commit(open, "feat(home): due dates", "c.txt", "due\n");

      // Act
      await ctx.app.worktreeSweep().tick();

      // Assert
      expect(existsSync(merged)).toBe(false);
      expect(repo.git("branch", "--list", "wt-merged")).toBe("");
      expect([dirty, busy, open].map(existsSync)).toEqual([true, true, true]);
      expect(repo.git("branch", "--list", "wt-open")).not.toBe("");
      const projects = await request(ctx.app).get("/v1/projects");
      const project = (projects.body as { projects: { id: string; autoCleanup: unknown }[] }).projects.find((p) => p.id === repo.id);
      expect(project?.autoCleanup).toMatchObject({ removedCount: 1, at: "2026-01-01T00:00:00.000Z" });
    });

    it("removes an empty folder git lists as no worktree once unchanged for an hour, never a younger one, one that holds something nor one a session is open in", async () => {
      // Arrange
      const repo = newRepo("ledger");
      const now = ctx.clock.now().getTime() / 1000;
      const folder = (name: string, ageMinutes: number, file?: string) => {
        const path = `${repo.root}/.claude/worktrees/${name}`;
        mkdirSync(path, { recursive: true });
        if (file !== undefined) writeFileSync(join(path, file), "kept\n");
        utimesSync(path, now - ageMinutes * 60, now - ageMinutes * 60);
        return path;
      };
      const [empty, young, full, open] = [folder("empty", 60), folder("young", 1), folder("full", 120, "notes.txt"), folder("open", 120)] as const;
      ctx.seed.session(buildSessionFile({ root: open, status: "live" }));

      // Act
      await ctx.app.worktreeSweep().tick();

      // Assert
      expect([empty, young, full, open].map(existsSync)).toEqual([false, true, true, true]);
    });

    it("removes nothing while its switch is off, and waits 10 minutes before the project's next pass", async () => {
      // Arrange
      const repo = newRepo("ledger");
      const first = repo.worktree("first");
      await save(false);
      const sweep = ctx.app.worktreeSweep();

      // Act
      await sweep.tick();
      const keptWhileOff = existsSync(first);
      await save(true);
      await sweep.tick();
      const second = repo.worktree("second");
      ctx.clock.set("2026-01-01T00:09:00.000Z");
      await sweep.tick();
      const keptBefore = existsSync(second);
      ctx.clock.set("2026-01-01T00:10:00.000Z");
      await sweep.tick();

      // Assert
      expect(keptWhileOff).toBe(true);
      expect(existsSync(first)).toBe(false);
      expect(keptBefore).toBe(true);
      expect(existsSync(second)).toBe(false);
    });
  });

  it("refuses a list that is not worktree names", async () => {
    // Arrange
    const repo = newRepo("ledger");

    // Act
    const res = await request(ctx.app).post(`/v1/projects/${repo.id}/worktrees/cleanup`).send({ worktrees: ["../etc"] });

    // Assert
    expect(res.status).toBe(400);
  });

  it("reads a worktree's branch and lock from git's porcelain list", () => {
    // Act
    const listed = parseWorktrees("worktree C:/r\nHEAD 1\nbranch refs/heads/main\n\nworktree C:/r/w\nHEAD 2\nbranch refs/heads/wt-w\nlocked claude session w (pid 12)\n\nworktree C:/r/d\nHEAD 3\ndetached\n");

    // Assert
    expect(listed).toEqual([
      { path: "C:/r", head: "1", branch: "main", lock: null },
      { path: "C:/r/w", head: "2", branch: "wt-w", lock: "claude session w (pid 12)" },
      { path: "C:/r/d", head: "3", branch: null, lock: null },
    ]);
  });
});
