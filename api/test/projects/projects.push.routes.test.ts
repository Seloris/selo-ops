import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createServer as createTcpServer, type AddressInfo, type Socket } from "node:net";
import { join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createProjectPushService } from "../../src/features/projects/projects.push.js";
import { createTestContext, initRepository } from "../setup.js";
import { markingSeloFeed, newProject, ORIGIN } from "./projects.push.fixture.js";

// `workbench` FR-86 to FR-88, `project` BR-80 to BR-82. Git processes on real repositories: slower than a route test.
describe("project push routes", { timeout: 60_000 }, () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  describe("the state", () => {
    it("counts the base branch's commits, whatever branch is checked out and whatever a worktree holds", async () => {
      // Arrange
      const p = newProject(ctx);
      p.commit("feat: one");
      p.commit("feat: two");
      p.git("worktree", "add", "-q", "-b", "wt-landed", `${p.root}/.claude/worktrees/landed`, "main");
      p.git("switch", "-q", "-c", "side");
      p.commit("feat: aside");

      // Act & Assert
      expect(await p.state()).toEqual({ branch: "main", remote: "origin", count: 2, isRunning: false, reason: null, detail: null });
    });

    it("says there is nothing to push", async () => {
      const p = newProject(ctx);
      expect(await p.state()).toMatchObject({ count: 0, reason: "nothing_to_push" });
    });

    it("says there is no remote, then no such branch", async () => {
      const alone = newProject(ctx, "alone", { withRemote: false });
      expect(await alone.state()).toMatchObject({ remote: null, count: null, reason: "no_remote" });
      const p = newProject(ctx);
      p.git("branch", "-m", "main", "trunk");
      expect(await p.state()).toMatchObject({ branch: "main", count: null, reason: "branch_missing" });
    });

    it("names the tracked branch of another name, and takes a local one tracked as no remote", async () => {
      const p = newProject(ctx, "ledger", { baseBranch: "develop" });
      p.git("config", "branch.develop.remote", "origin");
      p.git("config", "branch.develop.merge", "refs/heads/main");
      expect(await p.state()).toMatchObject({ branch: "develop", reason: "upstream_other_name", detail: "main" });
      p.git("config", "branch.develop.remote", ".");
      p.commit("feat: one");
      expect(await p.state()).toMatchObject({ remote: "origin", count: 1, reason: null });
    });

    it("pushes to the remote the branch tracks, and to none once that remote is gone", async () => {
      const p = newProject(ctx);
      p.git("remote", "rename", "origin", "upstream");
      p.git("config", "branch.main.remote", "upstream");
      p.git("config", "branch.main.merge", "refs/heads/main");
      p.commit("feat: one");
      expect(await p.state()).toMatchObject({ remote: "upstream", count: 1, reason: null });
      p.git("config", "branch.main.remote", "gone");
      expect(await p.state()).toMatchObject({ remote: null, reason: "no_remote" });
    });

    it("says git failed, for several push addresses and for no repository", async () => {
      const p = newProject(ctx);
      p.git("remote", "set-url", "--add", "--push", "origin", "https://me:s3cret@example.com/a.git");
      p.git("remote", "set-url", "--add", "--push", "origin", "https://me:s3cret@example.com/b.git");
      const state = await p.state();
      expect(state).toMatchObject({ reason: "git_failed", detail: "The remote origin has several push addresses" });
      rmSync(join(p.root, ".git"), { recursive: true, force: true });
      expect((await p.state()).reason).toBe("git_failed");
    });

    it("answers 404 for a project not listed", async () => {
      await request(ctx.app).get("/v1/projects/none/push").expect(404);
      await request(ctx.app).get("/v1/projects/none/push/preview").expect(404);
    });
  });

  describe("the preview", () => {
    it("lists the commits newest first, and writes nothing", async () => {
      // Arrange
      const p = newProject(ctx);
      p.commit("feat: un « début »");
      const head = p.commit("feat: two\ttabs");
      const refs = p.git("for-each-ref");

      // Act
      const preview = await p.preview();

      // Assert
      expect(preview).toMatchObject({ branch: "main", commit: head, remote: "origin", address: p.remote, remoteCommit: p.start, count: 2 });
      expect(preview.commits.map((c) => c.subject)).toEqual(["feat: two\ttabs", "feat: un « début »"]);
      expect(head.startsWith(preview.commits[0]?.shortSha ?? "-")).toBe(true);
      expect(p.git("for-each-ref")).toBe(refs);
    });

    it("lists the newest 200 and counts them all", async () => {
      const p = newProject(ctx);
      const stream = Array.from({ length: 205 }, (_, i) => `commit refs/heads/main\ncommitter Test <test@example.com> ${String(1_800_000_000 + i)} +0000\ndata ${String(`c${String(i)}`.length)}\nc${String(i)}\n${i === 0 ? `from ${p.start}\n` : ""}\n`).join("");
      execFileSync("git", ["fast-import", "--quiet"], { cwd: p.root, input: stream });
      const { count, commits } = await p.preview();
      expect([count, commits.length, commits[0]?.subject]).toEqual([205, 200, "c204"]);
    });

    it("reads the remote itself, not what was last known of it", async () => {
      // Arrange: pushed from elsewhere, the tracking ref left behind.
      const p = newProject(ctx);
      const one = p.commit("feat: one");
      p.commit("feat: two");
      p.inRemote("fetch", "-q", p.root, "main");
      p.inRemote("update-ref", "refs/heads/main", one);

      // Act & Assert
      expect((await p.state()).count).toBe(2);
      expect(await p.preview()).toMatchObject({ remoteCommit: one, count: 1 });
    });

    it("gives a branch the remote lacks the commits none of its branches holds", async () => {
      const p = newProject(ctx, "ledger", { baseBranch: "develop" });
      p.commit("feat: one");
      p.inRemote("update-ref", "-d", "refs/heads/develop");
      expect(await p.preview()).toMatchObject({ branch: "develop", remoteCommit: null, count: 1 });
    });

    it("has nothing to push when the remote lacks the branch but its other branches hold every commit", async () => {
      // Arrange
      const p = newProject(ctx, "ledger", { baseBranch: "develop" });
      const shown = { branch: "develop", commit: p.start, remote: "origin", address: p.remote, remoteCommit: null };
      p.inRemote("update-ref", "-d", "refs/heads/develop");
      const refs = p.refsOfRemote();

      // Act & Assert
      expect(refs).toBe(`refs/heads/main ${p.start}`);
      expect((await p.asked().expect(409)).body).toMatchObject({ code: "nothing_to_push" });
      expect((await p.push(shown).expect(409)).body).toMatchObject({ code: "nothing_to_push" });
      expect(p.refsOfRemote()).toBe(refs);
    });

    it("gives an empty remote every commit, a stale record of it aside", async () => {
      const p = newProject(ctx);
      p.commit("feat: one");
      rmSync(p.remote, { recursive: true, force: true });
      p.git("init", "-q", "--bare", p.remote);
      expect(await p.preview()).toMatchObject({ remoteCommit: null, count: 2 });
      await p.push(await p.shown()).expect(200);
      expect(p.remoteHead()).toBe(p.git("rev-parse", "main"));
    });

    it("refuses when the remote has a commit the branch lacks, or already holds the branch", async () => {
      const p = newProject(ctx);
      expect((await p.asked().expect(409)).body).toMatchObject({ code: "nothing_to_push" });
      p.commit("feat: one");
      p.commitInRemote(p.start);
      expect((await p.asked().expect(409)).body).toMatchObject({ code: "remote_ahead" });
    });

    it("says the remote's folder is gone", async () => {
      const p = newProject(ctx);
      p.commit("feat: one");
      rmSync(p.remote, { recursive: true, force: true });
      expect((await p.asked().expect(502)).body).toMatchObject({ code: "remote_unreachable" });
    });

    it("refuses any remote but a folder in « local only », its credentials never answered", async () => {
      const p = newProject(ctx);
      p.commit("feat: one");
      p.git("remote", "set-url", "origin", "https://me:s3cret@127.0.0.1:9/a.git");
      const res = await p.asked().expect(502);
      expect(res.body).toMatchObject({ code: "git_failed", pushOutput: ["fatal: transport 'https' not allowed"] });
      expect(res.text).not.toContain("s3cret");
    });
  });

  describe("the push", () => {
    it("sends the confirmed commit alone: not one made meanwhile, no tag, no other branch, no companion", async () => {
      // Arrange
      const p = newProject(ctx);
      for (const [key, value] of [["push.followTags", "true"], ["push.recurseSubmodules", "on-demand"], ["push.gpgSign", "true"], ["remote.origin.mirror", "true"], ["remote.origin.push", "+refs/heads/*:refs/heads/*"]] as const) p.git("config", key, value);
      p.commit("feat: one");
      const head = p.commit("feat: two");
      p.git("tag", "-a", "v1", "-m", "v1");
      p.git("branch", "other");
      p.git("switch", "-q", "-c", "side");
      writeFileSync(join(p.root, "draft.txt"), "draft\n");
      const companion = join(p.root, ".selo");
      p.git("init", "-q", companion);
      initRepository(companion);
      execFileSync("git", ["commit", "-q", "--allow-empty", "-m", "docs: selo"], { cwd: companion });
      execFileSync("git", ["clone", "-q", "--bare", companion, `${p.root}-companion.git`]);
      execFileSync("git", ["remote", "add", "origin", `${p.root}-companion.git`], { cwd: companion });
      execFileSync("git", ["commit", "-q", "--allow-empty", "-m", "docs: more"], { cwd: companion });
      const companionBefore = execFileSync("git", ["rev-parse", "main"], { cwd: `${p.root}-companion.git`, encoding: "utf8" });
      // The project's own hook runs, and a commit lands on the branch while it does.
      p.hook(join(p.root, ".git"), "pre-push", `git update-ref refs/heads/main "$(git commit-tree -p main -m 'feat: later' 'main^{tree}')"`);
      const config = readFileSync(join(p.root, ".git", "config"), "utf8");
      ctx.prerequisites.install("selo-feed", markingSeloFeed());

      // Act
      const res = await p.push(await p.shown());

      // Assert
      expect([res.status, res.body]).toEqual([200, { branch: "main", remote: "origin", count: 2 }]);
      expect(p.refsOfRemote()).toBe(`refs/heads/main ${head}`);
      expect(p.git("log", "-1", "--format=%s", "main")).toBe("feat: later");
      expect(p.git("rev-parse", "--abbrev-ref", "HEAD")).toBe("side");
      expect(p.git("status", "--porcelain", "draft.txt")).toBe("?? draft.txt");
      expect(readFileSync(join(p.root, ".git", "config"), "utf8")).toBe(config);
      expect(execFileSync("git", ["rev-parse", "main"], { cwd: `${p.root}-companion.git`, encoding: "utf8" })).toBe(companionBefore);
      expect(existsSync(join(p.root, "scanned.txt"))).toBe(true);
      expect(await p.state()).toMatchObject({ count: 1, isRunning: false });
    });

    it("creates the branch on the remote, then has nothing left to push, a replayed push included", async () => {
      const p = newProject(ctx, "ledger", { baseBranch: "develop" });
      p.commit("feat: one");
      p.inRemote("update-ref", "-d", "refs/heads/develop");
      const shown = await p.shown();
      await p.push(shown).expect(200);
      expect(p.remoteHead("develop")).toBe(shown.commit);
      expect((await p.state()).reason).toBe("nothing_to_push");
      expect((await p.push(shown).expect(409)).body).toMatchObject({ code: "nothing_to_push" });
    });

    it.each([
      ["a new commit on the branch", (p: ReturnType<typeof newProject>) => void p.commit("feat: later")],
      ["another address", (p: ReturnType<typeof newProject>) => {
        p.git("clone", "-q", "--bare", p.remote, `${p.root}-other.git`);
        p.git("remote", "set-url", "origin", `${p.root}-other.git`);
      }],
      ["a remote that moved on", (p: ReturnType<typeof newProject>) => {
        p.inRemote("fetch", "-q", p.root, "main");
        p.inRemote("update-ref", "refs/heads/main", p.git("rev-parse", "main~1"));
      }],
      ["a branch gone from the remote", (p: ReturnType<typeof newProject>) => void p.inRemote("update-ref", "-d", "refs/heads/main")],
    ])("asks again after %s", async (_name, change) => {
      // Arrange
      const p = newProject(ctx);
      p.commit("feat: one");
      p.commit("feat: two");
      const shown = await p.shown();
      change(p);
      const before = p.refsOfRemote();

      // Act & Assert
      expect((await p.push(shown).expect(409)).body).toMatchObject({ code: "push_changed" });
      expect(p.refsOfRemote()).toBe(before);
    });

    it("refuses what the person was not shown: another branch, another remote", async () => {
      const p = newProject(ctx);
      p.commit("feat: one");
      const shown = await p.shown();
      for (const other of [{ branch: "side" }, { remote: "upstream" }, { address: "C:/elsewhere.git" }, { commit: p.start }]) {
        expect((await p.push({ ...shown, ...other }).expect(409)).body).toMatchObject({ code: "push_changed" });
      }
      expect(p.remoteHead()).toBe(p.start);
    });

    it("refuses a remote ahead, before the push and while it goes", async () => {
      // Arrange
      const p = newProject(ctx);
      p.commit("feat: one");
      const shown = await p.shown();
      const elsewhere = p.inRemote("-c", "user.name=Other", "-c", "user.email=other@example.com", "commit-tree", "-p", p.start, "-m", "feat: elsewhere", `${p.start}^{tree}`);

      // Act: the project's hook stands for another person's push.
      p.hook(join(p.root, ".git"), "pre-push", `env -u GIT_DIR git --git-dir='${p.remote}' update-ref refs/heads/main ${elsewhere}`);
      const during = await p.push(shown);
      const after = await p.push(shown);

      // Assert
      expect([during.status, (during.body as { code: string }).code]).toEqual([409, "remote_ahead"]);
      expect([after.status, (after.body as { code: string }).code]).toEqual([409, "remote_ahead"]);
      expect(p.remoteHead()).toBe(elsewhere);
    });

    it("shows why the project's own hook refused", async () => {
      const p = newProject(ctx);
      p.commit("feat: one");
      p.hook(join(p.root, ".git"), "pre-push", "echo 'lint: 2 errors'\necho 'fix them first' >&2\nexit 1");
      const { body } = await p.push(await p.shown()).expect(502);
      expect(body).toMatchObject({ code: "hook_refused" });
      expect((body as { pushOutput: string[] }).pushOutput.join("\n")).toContain("fix them first");
      expect(p.remoteHead()).toBe(p.start);
    });

    it("tells a protected branch from another refusal of the remote, with its last lines", async () => {
      const p = newProject(ctx);
      p.commit("feat: one");
      const shown = await p.shown();
      p.hook(p.remote, "pre-receive", "echo 'GitLab: You are not allowed to push code to protected branches on this project.'\nexit 1");
      expect((await p.push(shown).expect(502)).body).toMatchObject({ code: "branch_protected", pushOutput: ["GitLab: You are not allowed to push code to protected branches on this project."] });
      p.hook(p.remote, "pre-receive", "echo 'no ticket in the message'\nexit 1");
      expect((await p.push(shown).expect(502)).body).toMatchObject({ code: "push_rejected", pushOutput: ["no ticket in the message"] });
      expect(p.remoteHead()).toBe(p.start);
    });

    it("runs one push of a project at a time, said to every window", async () => {
      // Arrange
      const p = newProject(ctx);
      p.commit("feat: one");
      const shown = await p.shown();
      p.hook(join(p.root, ".git"), "pre-push", `while [ ! -f '${p.root}/go.txt' ]; do sleep 0.1; done`);

      // Act
      const first = p.push(shown).then((r) => r);
      await expect.poll(async () => (await p.state()).isRunning, { timeout: 10_000 }).toBe(true);
      const second = await p.push(shown);
      writeFileSync(join(p.root, "go.txt"), "");

      // Assert
      expect([second.status, (second.body as { code: string }).code]).toEqual([409, "push_running"]);
      expect((await first).status).toBe(200);
      expect((await p.state()).isRunning).toBe(false);
    });

    it("refuses while a landing of the project runs, or starts while the remote is asked", async () => {
      // Arrange
      const p = newProject(ctx);
      p.commit("feat: one");
      const shown = await p.shown();
      const answers = [true, false, true, false, false];
      const service = createProjectPushService({ projects: { baseOf: () => ({ root: p.root, baseBranch: "main" }) }, isLandingRunning: () => Promise.resolve(answers.shift() ?? false), scanner: { scan: () => Promise.reject(new Error("no scan")) }, ownRoot: p.root, reach: { reach: "local-only" } });

      // Act & Assert
      await expect(service.push(p.id, shown)).rejects.toMatchObject({ status: 409, code: "landing_running" });
      expect(answers).toHaveLength(4);
      await expect(service.push(p.id, shown)).rejects.toMatchObject({ status: 409, code: "landing_running" });
      expect(answers).toHaveLength(2);
      expect(p.remoteHead()).toBe(p.start);
      // Then goes, a scan that fails changing nothing.
      await expect(service.push(p.id, shown)).resolves.toEqual({ branch: "main", remote: "origin", count: 1 });
    });

    it("needs a page of Selo Ops, and every value it showed", async () => {
      const p = newProject(ctx);
      p.commit("feat: one");
      const shown = await p.shown();
      await request(ctx.app).post(p.path).send(shown).expect(403);
      await request(ctx.app).post(p.path).set("Origin", "https://evil.example").send(shown).expect(403);
      for (const key of Object.keys(shown)) await p.push({ ...shown, [key]: undefined }).expect(400);
      await p.push({ ...shown, commit: "HEAD" }).expect(400);
      await p.push({ ...shown, force: true }).expect(400);
      await request(ctx.app).post("/v1/projects/none/push").set("Origin", ORIGIN).send(shown).expect(404);
      expect(p.remoteHead()).toBe(p.start);
    });
  });

  describe("an API of another reach", () => {
    it("ends a push given up on with all it started", async () => {
      // Arrange
      const slow = await createTestContext({ pushReach: { reach: "local-only", pushTimeoutMs: 3000 } });
      const p = newProject(slow);
      p.commit("feat: one");
      const shown = await p.shown();
      p.hook(join(p.root, ".git"), "pre-push", `touch '${p.root}/started.txt'\nsleep 6\ntouch '${p.root}/survived.txt'`);

      // Act
      const res = await p.push(shown);

      // Assert
      expect([res.status, (res.body as { code: string }).code]).toEqual([504, "push_timeout"]);
      expect(existsSync(join(p.root, "started.txt"))).toBe(true);
      await new Promise((resolve) => setTimeout(resolve, 5000));
      expect(existsSync(join(p.root, "survived.txt"))).toBe(false);
      expect(p.remoteHead()).toBe(p.start);
      expect((await p.state()).isRunning).toBe(false);
    });

    it("never pushes from a worktree of Selo Ops, and does from its base checkout", async () => {
      const own = await createTestContext({ pushReach: { reach: "base-checkout" } });
      const p = newProject(own);
      p.commit("feat: one");
      const shown = { branch: "main", commit: p.git("rev-parse", "main"), remote: "origin", address: p.remote, remoteCommit: p.start };
      const ownRoot = own.code.folder("selo-ops");
      writeFileSync(join(ownRoot, ".git"), "gitdir: C:/elsewhere\n");
      expect(await p.state()).toMatchObject({ count: null, reason: "push_unavailable" });
      expect((await p.asked().expect(409)).body).toMatchObject({ code: "push_unavailable" });
      expect((await p.push(shown).expect(409)).body).toMatchObject({ code: "push_unavailable" });
      expect(p.remoteHead()).toBe(p.start);
      rmSync(join(ownRoot, ".git"));
      initRepository(ownRoot);
      await p.push(shown).expect(200);
      expect(p.remoteHead()).toBe(shown.commit);
    });

    it("says a remote that never answers cannot be reached, and frees the project", async () => {
      // Arrange
      const own = await createTestContext({ pushReach: { reach: "base-checkout", askTimeoutMs: 1500 } });
      initRepository(own.code.folder("selo-ops"));
      const p = newProject(own);
      p.commit("feat: one");
      const sockets: Socket[] = [];
      const server = createTcpServer((socket) => sockets.push(socket.on("error", () => undefined)));
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const address = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/a.git`;
      // No helper of the machine's own is ever started.
      p.git("config", "credential.helper", "");
      p.git("remote", "set-url", "origin", address);

      try {
        // Act
        const asked = await p.asked();
        const pushed = await p.push({ branch: "main", commit: p.git("rev-parse", "main"), remote: "origin", address, remoteCommit: p.start });

        // Assert
        for (const res of [asked, pushed]) {
          expect(res.status).toBe(502);
          expect(res.body).toMatchObject({ code: "remote_unreachable", detail: "The remote did not answer in time" });
        }
        expect((await p.state()).isRunning).toBe(false);
      } finally {
        sockets.forEach((s) => s.destroy());
        server.close();
      }
    });

    // A server of this machine that asks for credentials: git, its helpers and ssh are left no way to ask the person.
    it("asks the person nothing when the remote wants credentials", async () => {
      // Arrange
      const own = await createTestContext({ pushReach: { reach: "base-checkout" } });
      initRepository(own.code.folder("selo-ops"));
      const p = newProject(own);
      p.commit("feat: one");
      const server = createServer((_req, res) => res.writeHead(401, { "WWW-Authenticate": 'Basic realm="x"' }).end());
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const mark = `${p.root}/helper.txt`;
      p.git("config", "credential.helper", "");
      p.git("config", "--add", "credential.helper", `!f() { echo "$GCM_INTERACTIVE $GIT_TERMINAL_PROMPT $(git config credential.interactive)" > '${mark}'; }; f`);
      p.git("config", "core.askPass", `touch '${p.root}/asked.txt'; echo`);
      p.git("remote", "set-url", "origin", `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/a.git`);

      // Act
      const http = await p.asked();
      server.close();
      writeFileSync(join(p.root, "ssh.sh"), `echo "$@" >> '${p.root}/ssh.txt'\necho 'git@example.invalid: Permission denied (publickey).' >&2\nexit 255\n`);
      p.git("config", "core.sshCommand", `sh '${p.root}/ssh.sh' -i 'my key'`);
      p.git("config", "ssh.variant", "ssh");
      p.git("remote", "set-url", "origin", "git@example.invalid:a.git");
      const ssh = await p.asked();

      // Assert
      expect([http.status, (http.body as { code: string }).code]).toEqual([502, "credentials_refused"]);
      expect(readFileSync(mark, "utf8").trim()).toBe("never 0 false");
      expect(existsSync(join(p.root, "asked.txt"))).toBe(false);
      expect([ssh.status, (ssh.body as { code: string }).code]).toEqual([502, "credentials_refused"]);
      expect(readFileSync(join(p.root, "ssh.txt"), "utf8")).toContain("-i my key -o BatchMode=yes");
    });
  });
});
