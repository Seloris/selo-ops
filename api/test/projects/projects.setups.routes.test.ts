import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, type Stats, writeFileSync } from "node:fs";
import { stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { type BackgroundJob, LaunchError } from "../../src/features/launches/launches.launcher.js";
import { projectSetupsResponseSchema, resumedProjectSetupSchema } from "../../src/features/projects/projects.schema.js";
import { createProjectSetupService } from "../../src/features/projects/projects.setups.js";
import { createGitDiffReader } from "../../src/features/sessions/sessions.git.js";
import { createAppSettingsRepository } from "../../src/features/settings/settings.repository.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import type { SessionFile } from "../../src/features/sessions/sessions.export.js";
import { buildProjectFile, buildRun, buildRunningStatusFile, buildSessionFile, rootKeyOf } from "../factories.js";
import { createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

// `project` BR-76, BR-77: the adds followed step by step and a stopped setup resumed; real folders and git, a fake launcher.

const slash = (path: string) => path.replace(/\\/g, "/");
// Never the person's git configuration: an identity of the test's own, no global nor system file.
const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.com", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.com" };
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim();
const commitAll = (cwd: string) => {
  git(cwd, "add", ".");
  git(cwd, "commit", "-q", "-m", "chore(tooling): selo setup");
};
// A selo-feed install whose scan lists nothing.
const seloFeed = (() => {
  const path = mkdtempSync(join(tmpdir(), "selo-ops-selo-feed-"));
  mkdirSync(join(path, "scripts"));
  writeFileSync(join(path, "scripts", "ops.mjs"), "");
  return path;
})();
const NEXT_ID = "7e3a5c10-4d7c-4e28-b6f1-2a8c0d9e7f53";

// A loaded machine takes over `waitFor`'s own second to reach the launch; given up on, it would hold its folder for the tests after.
const SLOW_START = { timeout: 10_000 };

describe("the adds followed", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let folder: string;
  let id: string;

  beforeAll(async () => {
    ctx = await createTestContext({ replyStopPoll: { intervalMs: 5, attempts: 20, settleMs: 0 } });
  });

  // The app's usage cache lives for the whole file: each test reads on a day of its own.
  let day = 0;
  beforeEach(async () => {
    await ctx.reset();
    day += 1;
    ctx.clock.set(new Date(Date.UTC(2026, 0, day)).toISOString());
    ctx.prerequisites.install("selo-flow");
    ctx.prerequisites.install("selo-feed", seloFeed);
    folder = join(realpathSync.native(ctx.code.dir), "app");
    id = rootKeyOf(folder);
    await cli(true);
  });

  const now = () => ctx.clock.now().toISOString();
  const later = (minutes: number) => ctx.clock.set(new Date(ctx.clock.now().getTime() + minutes * 60_000).toISOString());
  const cli = (isOn: boolean) => request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: isOn } }).expect(200);
  const add = (body: object = {}) => request(ctx.app).post("/v1/projects").send({ path: folder, kind: "new", mode: "attached", isAutoMode: false, ...body });
  const addAgain = (body: object = {}) => add({ kind: "existing", ...body });
  const resume = (body: object = { isAutoMode: false }, setupId = id) => request(ctx.app).post(`/v1/project-setups/${setupId}/resume`).send(body);
  const remove = (setupId = id) => request(ctx.app).delete(`/v1/project-setups/${setupId}`);
  const setups = async (app = ctx.app) => projectSetupsResponseSchema.parse((await request(app).get("/v1/project-setups").expect(200)).body).setups;
  const statesOf = async () => (await setups())[0]?.steps.map((s) => s.state);
  const refusalOf = (res: request.Response) => [res.status, (res.body as ProblemDetails).code];
  const answer = (sessionId: string | null) => ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-1234", sessionId }));
  const at = (phase: "working" | "awaiting-answer" | "awaiting-commit" | "turn-ended" | "job-done" | "stopped", more: Partial<SessionFile> = {}, question: string | null = null) =>
    ctx.seed.session(buildSessionFile({ sessionId: LAUNCHED_SESSION_ID, root: slash(folder), writtenAt: now(), current: buildRun({ phase, question, since: now(), updatedAt: now() }), ...more }));
  const manifest = () => writeFileSync(join(folder, "selo.yaml"), "name: app\n");
  const list = () => ctx.seed.project(buildProjectFile({ root: slash(folder), manifest: { name: "app" } }));
  // The setup stopped with no manifest, its session gone from the export's open ones: only a new one goes on.
  const stopForGood = async () => {
    at("job-done");
    await request(ctx.app).put(`/v1/sessions/${LAUNCHED_SESSION_ID}/archive`).expect(204);
  };

  describe("GET /v1/project-setups", () => {
    it("gives nothing while nothing is followed", async () => {
      expect(await setups()).toEqual([]);
    });

    it("follows an add from its launch to its dev agent", async () => {
      // Arrange
      let finish: (job: BackgroundJob) => void = () => {};
      ctx.answerLaunch(() => new Promise<BackgroundJob>((resolve) => (finish = resolve)));
      const adding = add().then((res) => res);
      await vi.waitFor(() => expect(ctx.launches).toHaveLength(1), SLOW_START);

      // Act
      const launching = await statesOf();
      finish({ id: "bg-1234", sessionId: LAUNCHED_SESSION_ID });
      const added = await adding;
      const [started] = await setups();
      at("awaiting-answer", {}, "Quel est le nom du projet ?");
      const [asked] = await setups();
      manifest();
      at("awaiting-commit");
      const written = await statesOf();
      commitAll(folder);
      at("job-done");
      const committed = await statesOf();
      list();
      const [listed] = await setups();
      await createAppSettingsRepository(ctx.db).write("devAgents", { [rootKeyOf(slash(folder))]: { sessionId: NEXT_ID, predecessors: [] } });
      const [finished] = await setups();

      // Assert
      expect(added.body).toMatchObject({ outcome: "setup", setupId: id });
      expect(launching).toEqual(["done", "working", "todo", "todo", "todo", "todo"]);
      expect(started).toMatchObject({ id, folder, kind: "setup", mode: "attached", startedAt: now(), session: { id: LAUNCHED_SESSION_ID, state: "starting" }, canResume: false, projectId: null, devAgentId: null });
      expect(started?.steps.map((s) => s.state)).toEqual(["done", "done", "working", "todo", "todo", "todo"]);
      expect(asked).toMatchObject({ session: { state: "awaiting-answer", question: "Quel est le nom du projet ?" }, canResume: false });
      expect(asked?.steps.map((s) => s.state)).toEqual(["done", "done", "waiting", "todo", "todo", "todo"]);
      expect(written).toEqual(["done", "done", "done", "waiting", "todo", "todo"]);
      expect(committed).toEqual(["done", "done", "done", "done", "todo", "todo"]);
      expect(listed?.steps.map((s) => s.state)).toEqual(["done", "done", "done", "done", "done", "todo"]);
      expect(listed?.projectId).toBe(rootKeyOf(slash(folder)));
      expect(finished?.steps.every((s) => s.state === "done")).toBe(true);
      expect(finished?.devAgentId).toBe(NEXT_ID);
    });

    it("reads a detached setup from its selo home alone, a manifest in the other mode being none", async () => {
      // Arrange
      git(ctx.code.folder("app"), "init", "-q", "-b", "trunk");
      manifest();
      commitAll(folder);
      await addAgain({ mode: "detached" }).expect(201);
      const attached = await statesOf();
      // `project` BR-37: its home in a vault, a repository of its own.
      const vault = realpathSync.native(ctx.code.folder("vault"));
      git(vault, "init", "-q", "-b", "main");
      mkdirSync(join(vault, "Artefacts", "app"), { recursive: true });
      writeFileSync(join(vault, "Artefacts", "app", "selo.yaml"), "name: app\n");
      mkdirSync(join(folder, ".git", "selo"), { recursive: true });
      writeFileSync(join(folder, ".git", "selo", "home.json"), JSON.stringify({ vault, folder: "app" }));
      rmSync(join(folder, "selo.yaml"));

      // Act
      const written = await statesOf();
      commitAll(vault);
      const committed = await statesOf();

      // Assert
      expect(attached?.slice(2, 4)).toEqual(["working", "todo"]);
      expect(written?.slice(2, 4)).toEqual(["done", "working"]);
      expect(committed?.slice(2, 4)).toEqual(["done", "done"]);
    });

    it("follows a project only rescanned, its trust asked at its first launch", async () => {
      // Arrange
      git(ctx.code.folder("app"), "init", "-q", "-b", "main");
      manifest();
      commitAll(folder);

      // Act
      const res = await addAgain().expect(201);

      // Assert
      expect(res.body).toMatchObject({ outcome: "rescanned", setupId: id });
      expect((await setups())[0]).toMatchObject({ kind: "rescanned", session: null, canResume: false });
      expect(await statesOf()).toEqual(["done", "deferred", "done", "done", "todo", "todo"]);
    });

    it("follows the session a /clear opened in the folder", async () => {
      // Arrange
      await add().expect(201);
      at("turn-ended", { status: "ended" });
      later(5);
      at("awaiting-answer", { sessionId: NEXT_ID });

      // Act, Assert
      expect((await setups())[0]?.session).toMatchObject({ id: NEXT_ID, state: "awaiting-answer" });
    });

    it("keeps the adds after a restart, and says when the folder is gone", async () => {
      // Arrange
      await add().expect(201);
      const restarted = createProjectSetupService({
        appSettings: createAppSettingsRepository(ctx.db),
        projects: { projectIdOf: () => null },
        sessions: { list: () => Promise.resolve({ sessions: [], projects: [], plugins: [] }), reply: () => Promise.resolve() },
        launches: { assertSetupLaunchable: () => Promise.resolve(), launchSetup: () => Promise.reject(new Error("never")) },
        prerequisites: { assertMet: () => Promise.resolve() },
        git: createGitDiffReader(),
        clock: ctx.clock,
      });

      // Act
      const kept = await restarted.list();
      rmSync(folder, { recursive: true });
      const gone = await statesOf();

      // Assert
      expect(kept.map((s) => s.id)).toEqual([id]);
      expect(gone).toEqual(["stopped", "todo", "todo", "todo", "todo", "todo"]);
      expect(refusalOf(await resume())).toEqual([422, "folder_missing"]);
    });
  });

  describe("the adds of a drive that does not answer", () => {
    it("reads its folder as gone and the others as they are, asking it no second time meanwhile", async () => {
      // Arrange
      await add().expect(201);
      manifest();
      const dead = join(folder, "..", "dead");
      const statOf = vi.fn((path: string) => (path === dead ? new Promise<Stats>(() => {}) : stat(path)));
      const service = createProjectSetupService({
        appSettings: createAppSettingsRepository(ctx.db),
        projects: { projectIdOf: () => null },
        sessions: { list: () => Promise.resolve({ sessions: [], projects: [], plugins: [] }), reply: () => Promise.resolve() },
        launches: { assertSetupLaunchable: () => Promise.resolve(), launchSetup: () => Promise.reject(new Error("never")) },
        prerequisites: { assertMet: () => Promise.resolve() },
        git: createGitDiffReader(),
        clock: ctx.clock,
        statOf,
        answerMs: 200,
      });
      later(1);
      await service.follow(dead, "attached");

      // Act
      await service.list();
      const read = await service.list();

      // Assert
      expect(read.map((s) => [s.folder, s.steps.slice(0, 3).map((step) => step.state)])).toEqual([
        [dead, ["stopped", "todo", "todo"]],
        [folder, ["done", "done", "done"]],
      ]);
      expect(statOf.mock.calls.filter(([path]) => path === dead)).toHaveLength(1);
    });
  });

  describe("POST /v1/projects, an add followed", () => {
    it("leaves nothing of an add refused or whose launch fails", async () => {
      // Arrange
      ctx.answerLaunch(() => Promise.reject(new LaunchError("launch-failed", "Not logged in")));

      // Act
      const failed = await add();
      const refused = await add({ path: "app" });

      // Assert
      expect([failed.status, refused.status]).toEqual([502, 422]);
      expect(await setups()).toEqual([]);
    });

    it("refuses an add of a folder whose setup is under way, and replaces a stopped one", async () => {
      // Arrange
      await add().expect(201);

      // Act
      const starting = await addAgain();
      at("awaiting-answer");
      const waiting = await addAgain();
      at("job-done");
      later(1);
      answer(NEXT_ID);
      const replaced = await addAgain({ mode: "detached" });

      // Assert
      expect(refusalOf(starting)).toEqual([409, "setup_running"]);
      expect(refusalOf(waiting)).toEqual([409, "setup_running"]);
      expect(replaced.status).toBe(201);
      expect(await setups()).toMatchObject([{ id, mode: "detached", startedAt: now(), session: { id: NEXT_ID } }]);
    });

    it("keeps following a stopped setup when the add that would replace it fails", async () => {
      // Arrange
      await add().expect(201);
      at("job-done");
      ctx.answerLaunch(() => Promise.reject(new LaunchError("launch-failed", "Not logged in")));

      // Act
      await addAgain({ mode: "detached" }).expect(502);

      // Assert
      expect(await setups()).toMatchObject([{ id, mode: "attached", session: { id: LAUNCHED_SESSION_ID } }]);
    });

    it("goes on with the same follow when the project of a committed setup is read again", async () => {
      // Arrange
      await add().expect(201);
      manifest();
      commitAll(folder);
      at("job-done");

      // Act
      const res = await addAgain().expect(201);

      // Assert
      expect(res.body).toMatchObject({ outcome: "rescanned", setupId: id });
      expect(await setups()).toMatchObject([{ id, kind: "setup", session: { id: LAUNCHED_SESSION_ID } }]);
    });

    it("forgets at the next add those whose every step is done, and keeps the others", async () => {
      // Arrange
      await add().expect(201);
      at("job-done");
      const other = join(realpathSync.native(ctx.code.dir), "other");
      const third = join(realpathSync.native(ctx.code.dir), "third");
      answer(NEXT_ID);
      await add({ path: other }).expect(201);
      const both = (await setups()).map((s) => s.id).sort();
      manifest();
      commitAll(folder);
      list();
      await createAppSettingsRepository(ctx.db).write("devAgents", { [rootKeyOf(slash(folder))]: { sessionId: NEXT_ID, predecessors: [] } });
      answer(null);

      // Act
      await add({ path: third }).expect(201);

      // Assert
      expect(both).toEqual([id, rootKeyOf(other)].sort());
      expect((await setups()).map((s) => s.id).sort()).toEqual([rootKeyOf(other), rootKeyOf(third)].sort());
    });

    it("keeps the folder and the follow of an add Claude Code does not trust, « Reprendre » refused until trusted, then starting its setup", async () => {
      // Arrange
      ctx.trust.write({ projects: {} });

      // Act
      const refused = await add();
      const [untrusted] = await setups();
      const declined = await resume();
      const isStarted = ctx.launches.length > 0;
      const problem = declined.body as ProblemDetails;
      await request(ctx.app).post(`/v1/refused-folders/${problem.untrusted?.id ?? ""}/trust`).set("Origin", "http://127.0.0.1:5173").expect(204);
      const resumed = await resume();

      // Assert
      expect([refusalOf(refused), refusalOf(declined)]).toEqual([[409, "folder_not_trusted"], [409, "folder_not_trusted"]]);
      expect(problem.untrusted?.root).toBe(slash(folder));
      expect(existsSync(join(folder, ".git"))).toBe(true);
      expect(untrusted?.steps.map((s) => s.state)).toEqual(["done", "waiting", "todo", "todo", "todo", "todo"]);
      expect(untrusted?.canResume).toBe(true);
      expect(isStarted).toBe(false);
      expect(resumed.body).toEqual({ outcome: "started", sessionId: LAUNCHED_SESSION_ID });
      expect(await statesOf()).toEqual(["done", "done", "working", "todo", "todo", "todo"]);
    });

    it("goes on with the add itself once trusted, one follow for the folder", async () => {
      // Arrange
      ctx.trust.write({ projects: {} });
      const refused = await add();
      await request(ctx.app).post(`/v1/refused-folders/${(refused.body as ProblemDetails).untrusted?.id ?? ""}/trust`).set("Origin", "http://127.0.0.1:5173").expect(204);

      // Act
      await addAgain().expect(201);

      // Assert
      expect((await setups()).map((s) => s.id)).toEqual([id]);
      expect(await statesOf()).toEqual(["done", "done", "working", "todo", "todo", "todo"]);
    });
  });

  describe("POST /v1/project-setups/{id}/resume", () => {
    it("resumes the setup's own session while it takes a reply, then refuses a second time", async () => {
      // Arrange
      await add().expect(201);
      at("turn-ended");
      const [stopped] = await setups();

      // Act
      const res = await resume();
      const again = await resume();

      // Assert
      expect(stopped).toMatchObject({ canResume: true });
      expect(stopped?.steps[2]).toEqual({ step: "setup", state: "stopped" });
      expect(res.status).toBe(200);
      expect(resumedProjectSetupSchema.parse(res.body)).toEqual({ outcome: "resumed", sessionId: LAUNCHED_SESSION_ID });
      expect(ctx.resumes.map((r) => r.sessionId)).toEqual([LAUNCHED_SESSION_ID]);
      expect(ctx.launches).toHaveLength(1);
      expect(refusalOf(again)).toEqual([409, "setup_running"]);
      expect(await statesOf()).toEqual(["done", "done", "working", "todo", "todo", "todo"]);
    });

    it("resumes a session stopped with only its commit left", async () => {
      // Arrange
      await add().expect(201);
      manifest();
      at("turn-ended");

      // Act, Assert
      expect((await setups())[0]).toMatchObject({ canResume: true });
      expect((await resume()).body).toEqual({ outcome: "resumed", sessionId: LAUNCHED_SESSION_ID });
    });

    it("starts a new setup in the same folder and mode once its session is gone", async () => {
      // Arrange
      git(ctx.code.folder("app"), "init", "-q", "-b", "main");
      await addAgain({ mode: "detached" }).expect(201);
      await stopForGood();
      later(10);
      answer(NEXT_ID);

      // Act
      const res = await resume({ isAutoMode: true });

      // Assert
      expect(resumedProjectSetupSchema.parse(res.body)).toEqual({ outcome: "started", sessionId: NEXT_ID });
      expect(ctx.launches[1]).toMatchObject({ cwd: folder, command: "/selo-flow:setup detached", isAutoMode: true });
      expect(ctx.resumes).toEqual([]);
      expect(await setups()).toMatchObject([{ id, startedAt: now(), session: { id: NEXT_ID } }]);
    });

    it("starts one session for two clicks at once", async () => {
      // Arrange
      await add().expect(201);
      await stopForGood();
      let finish: (job: BackgroundJob) => void = () => {};
      ctx.answerLaunch(() => new Promise<BackgroundJob>((resolve) => (finish = resolve)));

      // Act
      const first = resume().then((res) => res);
      await vi.waitFor(() => expect(ctx.launches).toHaveLength(2), SLOW_START);
      const second = await resume();
      const added = await addAgain();
      finish({ id: "bg-1234", sessionId: NEXT_ID });

      // Assert
      expect((await first).status).toBe(200);
      expect(refusalOf(second)).toEqual([409, "setup_running"]);
      expect(refusalOf(added)).toEqual([409, "setup_running"]);
      expect(refusalOf(await resume())).toEqual([409, "setup_running"]);
      expect(ctx.launches).toHaveLength(2);
    });

    it("refuses while the setup starts, works or waits for the person, and once it is done", async () => {
      // Arrange
      await add().expect(201);
      const refusals: unknown[] = [refusalOf(await resume())];

      // Act
      for (const phase of ["working", "awaiting-answer", "awaiting-commit"] as const) {
        at(phase);
        refusals.push(refusalOf(await resume()));
      }
      at("turn-ended");
      ctx.seed.running(buildRunningStatusFile({ sessionId: LAUNCHED_SESSION_ID, kind: "bg", jobId: "bg-1234", status: "idle", startedAt: ctx.clock.now().getTime() }));
      refusals.push(refusalOf(await resume()));
      manifest();
      commitAll(folder);
      const done = await resume();

      // Assert
      expect(refusals).toEqual(Array.from({ length: 5 }, () => [409, "setup_running"]));
      expect(refusalOf(done)).toEqual([409, "setup_done"]);
      expect([ctx.launches.length, ctx.resumes.length]).toEqual([1, 0]);
    });

    it("refuses with only the commit left and no session to go on with", async () => {
      // Arrange
      await add().expect(201);
      manifest();
      await stopForGood();

      // Act
      const [view] = await setups();
      const res = await resume();

      // Assert
      expect(view?.steps[3]).toEqual({ step: "commit", state: "stopped" });
      expect(view?.canResume).toBe(false);
      expect(refusalOf(res)).toEqual([409, "commit_left"]);
      expect(ctx.launches).toHaveLength(1);
    });

    it("refuses while « Lancer les sessions en CLI » is off, a session kept or gone", async () => {
      // Arrange
      await add().expect(201);
      at("turn-ended");
      await cli(false);

      // Act
      const kept = await resume();
      await stopForGood();
      const gone = await resume();

      // Assert
      expect([refusalOf(kept), refusalOf(gone)]).toEqual([[409, "cli_launch_off"], [409, "cli_launch_off"]]);
      expect([ctx.launches.length, ctx.resumes.length]).toEqual([1, 0]);
    });

    it("starts no new setup while a prerequisite is missing, a session that takes a reply going on without it", async () => {
      // Arrange
      await add().expect(201);
      ctx.prerequisites.answerGit({ hasEmail: false });
      at("turn-ended");

      // Act
      const replied = await resume();
      await stopForGood();
      const refused = await resume();

      // Assert
      expect(replied.status).toBe(200);
      expect(refusalOf(refused)).toEqual([409, "prerequisites_missing"]);
      expect(ctx.launches).toHaveLength(1);
      expect((await setups())[0]?.canResume).toBe(true);
    });

    it("asks the quota before a new setup unless the person overrides it", async () => {
      // Arrange
      await add().expect(201);
      await stopForGood();
      // Past the usage cache the add filled.
      later(10);
      ctx.answerUsage(() => Promise.resolve({ fiveHour: { utilization: 95, resetsAt: new Date(ctx.clock.now().getTime() + 3_600_000).toISOString() }, sevenDay: null }));
      answer(NEXT_ID);

      // Act
      const near = await resume();
      const overridden = await resume({ isAutoMode: false, isQuotaOverride: true });

      // Assert
      expect(refusalOf(near)).toEqual([409, "quota_near"]);
      expect(overridden.status).toBe(200);
    });

    it("leaves the add as it was when the new setup does not start", async () => {
      // Arrange
      await add().expect(201);
      await stopForGood();
      later(10);
      const before = await setups();
      ctx.answerLaunch(() => Promise.reject(new LaunchError("launch-failed", "Not logged in")));

      // Act
      const res = await resume();

      // Assert
      expect(refusalOf(res)).toEqual([502, "launch_failed"]);
      expect(await setups()).toEqual(before);
    });

    it("refuses an add not followed and an invalid body", async () => {
      expect((await resume(undefined, "nowhere")).status).toBe(404);
      expect((await resume({})).status).toBe(400);
      expect((await resume({ isAutoMode: false, command: "/x" })).status).toBe(400);
    });
  });

  describe("DELETE /v1/project-setups/{id}", () => {
    it("forgets the add alone, twice the same, and never brings it back once its launch ends", async () => {
      // Arrange
      let finish: (job: BackgroundJob) => void = () => {};
      ctx.answerLaunch(() => new Promise<BackgroundJob>((resolve) => (finish = resolve)));
      const adding = add().then((res) => res);
      await vi.waitFor(() => expect(ctx.launches).toHaveLength(1), SLOW_START);

      // Act
      const first = await remove();
      finish({ id: "bg-1234", sessionId: LAUNCHED_SESSION_ID });
      const added = await adding;
      const second = await remove();

      // Assert
      expect([first.status, added.status, second.status]).toEqual([204, 201, 204]);
      expect(await setups()).toEqual([]);
      expect(existsSync(join(folder, ".git"))).toBe(true);
      expect(ctx.stops).toEqual([]);
    });
  });
});
