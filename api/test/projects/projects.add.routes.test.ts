import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { type BackgroundJob, LaunchError } from "../../src/features/launches/launches.launcher.js";
import { addedProjectSchema, folderCheckSchema } from "../../src/features/projects/projects.schema.js";
import { AppError, type ProblemDetails } from "../../src/shared/errors.js";
import { buildProjectFile, rootKeyOf } from "../factories.js";
import { createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

// `project` BR-30, BR-31: « Ajouter un projet »; real folders and git, a fake launcher, and a selo-feed whose scan writes the
// project file the way the plugin's does.

const slash = (path: string) => path.replace(/\\/g, "/");
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

// A selo-feed install whose `ops.mjs scan {folder}` writes the folder's project file into SELO_OPS_DIR, as the plugin's does.
const SCAN_SCRIPT = `import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const root = process.argv[3].replace(/\\\\/g, "/");
const dir = join(process.env.SELO_OPS_DIR, "projects");
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, root.replace(/[^A-Za-z0-9]/g, "-") + ".json"), JSON.stringify({ schemaVersion: 1, root, repo: root + "/.git", branch: "main", changedCount: 0, manifest: { name: "scanned" } }));
`;
const seloFeed = (() => {
  const path = mkdtempSync(join(tmpdir(), "selo-ops-selo-feed-"));
  mkdirSync(join(path, "scripts"));
  writeFileSync(join(path, "scripts", "ops.mjs"), SCAN_SCRIPT);
  return path;
})();

// A loaded machine takes over `waitFor`'s own second to reach the launch; given up on, it would hold its folder for the tests after.
const SLOW_START = { timeout: 10_000 };

describe("« Ajouter un projet »", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
    ctx.prerequisites.install("selo-flow");
    ctx.prerequisites.install("selo-feed", seloFeed);
  });

  // The long form of the temporary folder: git gives it so.
  const codeDir = () => realpathSync.native(ctx.code.dir);
  const folder = (name: string) => realpathSync.native(ctx.code.folder(name));
  const repo = (name: string) => {
    const path = folder(name);
    git(path, "init", "-q", "-b", "trunk");
    return path;
  };
  const attachedProject = (name: string) => {
    const path = repo(name);
    writeFileSync(join(path, "selo.yaml"), `name: ${name}\n`);
    return path;
  };
  const detachedProject = (name: string) => {
    const path = repo(name);
    mkdirSync(join(path, ".selo"));
    writeFileSync(join(path, ".selo", "selo.yaml"), `name: ${name}\n`);
    return path;
  };
  const turnCliOn = async () => {
    const res = await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } });
    expect(res.status).toBe(200);
  };
  const check = (path: string) => request(ctx.app).get("/v1/projects/folder").query({ path });
  const add = (body: object) => request(ctx.app).post("/v1/projects").send({ kind: "existing", mode: "attached", isAutoMode: false, ...body });
  const codeOf = (res: request.Response) => (res.body as ProblemDetails).code;
  const branchOf = (path: string) => git(path, "symbolic-ref", "HEAD");

  describe("GET /v1/projects/folder", () => {
    it("tells each kind of folder apart", async () => {
      // Arrange
      const paths = {
        missing: join(codeDir(), "nowhere"),
        empty: folder("empty"),
        plain: folder("plain"),
        git: repo("repo"),
        attached: attachedProject("attached"),
        detached: detachedProject("detached"),
        vaulted: repo("vaulted"),
      };
      writeFileSync(join(paths.plain, "notes.txt"), "x");
      // `project` BR-37: its home in a vault, recorded in its git folder.
      const vault = folder("vault");
      mkdirSync(join(vault, "Artefacts", "vaulted"), { recursive: true });
      writeFileSync(join(vault, "Artefacts", "vaulted", "selo.yaml"), "name: vaulted\n");
      mkdirSync(join(paths.vaulted, ".git", "selo"), { recursive: true });
      writeFileSync(join(paths.vaulted, ".git", "selo", "home.json"), JSON.stringify({ vault, folder: "vaulted" }));

      // Act
      const kinds = await Promise.all(Object.values(paths).map(async (path) => folderCheckSchema.parse((await check(path)).body).kind));

      // Assert
      expect(kinds).toEqual(["missing", "empty", "plain", "git", "attached", "detached", "detached"]);
    });

    it("says whether a folder lies in a repository, or would once created", async () => {
      // Arrange
      const inRepo = repo("holder");

      // Act
      const [free, missing, itself] = await Promise.all([check(join(codeDir(), "free")), check(join(inRepo, "apps", "shop")), check(inRepo)]);

      // Assert
      expect(folderCheckSchema.parse(free.body)).toMatchObject({ kind: "missing", isInRepo: false });
      expect(folderCheckSchema.parse(missing.body)).toMatchObject({ kind: "missing", isInRepo: true });
      expect(folderCheckSchema.parse(itself.body)).toMatchObject({ kind: "git", isInRepo: true });
    });

    it("refuses a relative path, a file and a folder whose repository is listed", async () => {
      // Arrange
      const file = join(folder("files"), "a.txt");
      writeFileSync(file, "x");
      const listed = attachedProject("listed");
      ctx.seed.project(buildProjectFile({ root: slash(listed), repo: git(listed, "rev-parse", "--path-format=absolute", "--git-common-dir") }));

      // Act
      const [relative, isFile, isListed] = await Promise.all([check("code/app"), check(file), check(listed)]);

      // Assert
      expect([relative.status, codeOf(relative)]).toEqual([422, "path_not_absolute"]);
      expect([isFile.status, codeOf(isFile)]).toEqual([422, "not_a_folder"]);
      expect([isListed.status, codeOf(isListed)]).toEqual([409, "already_listed"]);
    });
  });

  // No share is contacted: the system refuses the path itself, as it does one that does not answer.
  it.runIf(process.platform === "win32")("says a share or a drive it cannot read is so, checked or added, writing nothing", async () => {
    // Arrange
    await turnCliOn();
    const share = "\\\\?\\UNC\\";
    const drive = [..."QRSTUVWXYZ"].map((letter) => `${letter}:\\`).find((d) => !existsSync(d)) ?? "";

    // Act
    const refused = await Promise.all([check(`${drive}app`), check(share), add({ path: share }), add({ path: `${drive}app`, kind: "new" })]);

    // Assert
    expect(refused.map((res) => [res.status, codeOf(res)])).toEqual(refused.map(() => [403, "folder_unreadable"]));
  });

  describe("POST /v1/projects", () => {
    it("creates a new project's folder, runs git init on main and starts its setup session", async () => {
      // Arrange
      await turnCliOn();
      const path = join(codeDir(), "fresh", "app");

      // Act
      const res = await add({ path, kind: "new", isAutoMode: true });

      // Assert
      expect(res.status).toBe(201);
      expect(addedProjectSchema.parse(res.body)).toEqual({ outcome: "setup", session: { id: "bg-1234", sessionId: LAUNCHED_SESSION_ID, name: "app · setup selo", folder: path }, projectId: null, setupId: rootKeyOf(path) });
      expect(branchOf(path)).toBe("refs/heads/main");
      expect(ctx.launches).toEqual([{ cwd: path, name: "app · setup selo", command: "/selo-flow:setup", isAutoMode: true, model: "opus" }]);
    });

    it("takes an empty folder as a new project", async () => {
      // Arrange
      await turnCliOn();
      const path = folder("empty");

      // Act
      const res = await add({ path, kind: "new" });

      // Assert
      expect(res.status).toBe(201);
      expect(branchOf(path)).toBe("refs/heads/main");
    });

    it("refuses a new project in a folder that is not empty, or asked detached, writing nothing", async () => {
      // Arrange
      await turnCliOn();
      const path = folder("full");
      writeFileSync(join(path, "notes.txt"), "x");

      // Act
      const full = await add({ path, kind: "new" });
      const detached = await add({ path: join(codeDir(), "other"), kind: "new", mode: "detached" });

      // Assert
      expect([full.status, codeOf(full)]).toEqual([422, "folder_not_new"]);
      expect(detached.status).toBe(400);
      expect(readdirSync(path)).toEqual(["notes.txt"]);
      expect(existsSync(join(codeDir(), "other"))).toBe(false);
      expect(ctx.launches).toEqual([]);
    });

    it("refuses a relative path, a file, an absent existing folder and a listed repository, writing nothing", async () => {
      // Arrange
      await turnCliOn();
      const file = join(folder("files"), "a.txt");
      writeFileSync(file, "x");
      const listed = repo("listed");
      ctx.seed.project(buildProjectFile({ root: slash(listed), repo: git(listed, "rev-parse", "--path-format=absolute", "--git-common-dir") }));
      const absent = join(codeDir(), "absent");

      // Act
      const relative = await add({ path: "absent" });
      const isFile = await add({ path: file });
      const missing = await add({ path: absent });
      const isListed = await add({ path: listed });

      // Assert
      expect([relative.status, codeOf(relative)]).toEqual([422, "path_not_absolute"]);
      expect([isFile.status, codeOf(isFile)]).toEqual([422, "not_a_folder"]);
      expect([missing.status, codeOf(missing)]).toEqual([422, "folder_missing"]);
      expect([isListed.status, codeOf(isListed)]).toEqual([409, "already_listed"]);
      expect(existsSync(absent)).toBe(false);
      expect(ctx.launches).toEqual([]);
    });

    it("refuses a new project in an absent folder inside a repository, and an absent one inside a listed repository, writing nothing", async () => {
      // Arrange
      await turnCliOn();
      const outer = repo("outer");
      const nested = join(outer, "sub", "app");
      const listed = attachedProject("listed");
      ctx.seed.project(buildProjectFile({ root: slash(listed), repo: git(listed, "rev-parse", "--path-format=absolute", "--git-common-dir") }));
      const inListed = join(listed, "packages", "new");

      // Act
      const inRepo = await add({ path: nested, kind: "new" });
      const underListed = await add({ path: inListed, kind: "new" });
      const checked = await check(inListed);

      // Assert
      expect([inRepo.status, codeOf(inRepo)]).toEqual([422, "folder_not_new"]);
      expect([underListed.status, codeOf(underListed)]).toEqual([409, "already_listed"]);
      expect([checked.status, codeOf(checked)]).toEqual([409, "already_listed"]);
      expect(existsSync(join(outer, "sub"))).toBe(false);
      expect(existsSync(join(listed, "packages"))).toBe(false);
      expect(ctx.launches).toEqual([]);
    });

    it("refuses an existing subfolder of a listed repository", async () => {
      // Arrange
      await turnCliOn();
      const listed = attachedProject("listed");
      ctx.seed.project(buildProjectFile({ root: slash(listed), repo: git(listed, "rev-parse", "--path-format=absolute", "--git-common-dir") }));
      const sub = join(listed, "web");
      mkdirSync(sub);

      // Act
      const res = await add({ path: sub });

      // Assert
      expect([res.status, codeOf(res)]).toEqual([409, "already_listed"]);
      expect(ctx.launches).toEqual([]);
    });

    it("undoes what it wrote when the setup does not start, so that the same add can be retried", async () => {
      // Arrange
      await turnCliOn();
      const fresh = join(codeDir(), "fresh", "app");
      const empty = folder("empty");
      ctx.answerLaunch(() => Promise.reject(new LaunchError("launch-failed", "Not logged in")));

      // Act
      const failedFresh = await add({ path: fresh, kind: "new" });
      const failedEmpty = await add({ path: empty, kind: "new" });
      ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-1234", sessionId: LAUNCHED_SESSION_ID }));
      const retried = await add({ path: fresh, kind: "new" });

      // Assert
      expect(failedFresh.status).toBeGreaterThanOrEqual(400);
      expect(failedEmpty.status).toBeGreaterThanOrEqual(400);
      expect(existsSync(join(codeDir(), "fresh"))).toBe(true);
      expect(readdirSync(empty)).toEqual([]);
      expect(retried.status).toBe(201);
      expect(branchOf(fresh)).toBe("refs/heads/main");
    });

    it("refuses a second add of a folder while the first runs, starting one setup session", async () => {
      // Arrange
      await turnCliOn();
      const path = join(codeDir(), "twice");
      let finish: (job: BackgroundJob) => void = () => {};
      ctx.answerLaunch(() => new Promise<BackgroundJob>((resolve) => (finish = resolve)));

      // Act
      const first = add({ path, kind: "new" }).then((res) => res);
      await vi.waitFor(() => expect(ctx.launches).toHaveLength(1), SLOW_START);
      const second = await add({ path, kind: "new" });
      finish({ id: "bg-1234", sessionId: LAUNCHED_SESSION_ID });
      const firstRes = await first;
      const replayed = await add({ path, kind: "new" });

      // Assert
      expect([second.status, codeOf(second)]).toEqual([409, "add_in_progress"]);
      expect(firstRes.status).toBe(201);
      expect([replayed.status, codeOf(replayed)]).toEqual([422, "folder_not_new"]);
      expect(ctx.launches).toHaveLength(1);
    });

    it("initialises an existing folder in no repository, then sets it up", async () => {
      // Arrange
      await turnCliOn();
      const path = folder("plain");
      writeFileSync(join(path, "notes.txt"), "x");

      // Act
      const res = await add({ path, mode: "detached" });

      // Assert
      expect(res.status).toBe(201);
      expect(branchOf(path)).toBe("refs/heads/main");
      expect(ctx.launches.map((l) => l.command)).toEqual(["/selo-flow:setup detached"]);
    });

    it("sets up a repository with no selo manifest as it is, in the mode chosen", async () => {
      // Arrange
      await turnCliOn();
      const attached = repo("attached-repo");
      const detached = repo("detached-repo");

      // Act
      const one = await add({ path: attached, mode: "attached" });
      const two = await add({ path: detached, mode: "detached" });

      // Assert
      expect([one.status, two.status]).toEqual([201, 201]);
      expect(ctx.launches.map((l) => [l.cwd, l.command])).toEqual([
        [attached, "/selo-flow:setup"],
        [detached, "/selo-flow:setup detached"],
      ]);
      // Taken as it is: its branch kept.
      expect(branchOf(attached)).toBe("refs/heads/trunk");
    });

    it("converts an attached selo project asked detached through a setup detached session", async () => {
      // Arrange
      await turnCliOn();
      const path = attachedProject("to-detach");

      // Act
      const res = await add({ path, mode: "detached" });

      // Assert
      expect(res.status).toBe(201);
      expect(addedProjectSchema.parse(res.body).outcome).toBe("setup");
      expect(ctx.launches.map((l) => l.command)).toEqual(["/selo-flow:setup detached"]);
    });

    it("rescans a selo project already in the mode chosen, which then lists, with no session and the CLI mode off", async () => {
      // Arrange
      const attached = attachedProject("kept-attached");
      const detached = detachedProject("kept-detached");

      // Act
      const one = await add({ path: attached, mode: "attached" });
      const two = await add({ path: detached, mode: "detached" });

      // Assert
      expect(one.status).toBe(201);
      expect(addedProjectSchema.parse(one.body)).toEqual({ outcome: "rescanned", session: null, projectId: rootKeyOf(slash(attached)), setupId: rootKeyOf(attached) });
      expect(addedProjectSchema.parse(two.body)).toEqual({ outcome: "rescanned", session: null, projectId: rootKeyOf(slash(detached)), setupId: rootKeyOf(detached) });
      expect(ctx.launches).toEqual([]);
    });

    it("never turns a detached project back to attached", async () => {
      // Arrange
      await turnCliOn();
      const path = detachedProject("detached");

      // Act
      const res = await add({ path, mode: "attached" });

      // Assert
      expect([res.status, codeOf(res)]).toEqual([422, "detached_to_attached"]);
      expect(ctx.launches).toEqual([]);
    });

    it("refuses a setup while « Lancer les sessions en CLI » is off, writing nothing", async () => {
      // Arrange
      const path = join(codeDir(), "fresh");
      const plain = folder("plain");

      // Act
      const fresh = await add({ path, kind: "new" });
      const existing = await add({ path: plain });

      // Assert
      expect([fresh.status, codeOf(fresh)]).toEqual([409, "cli_launch_off"]);
      expect([existing.status, codeOf(existing)]).toEqual([409, "cli_launch_off"]);
      expect(existsSync(path)).toBe(false);
      expect(existsSync(join(plain, ".git"))).toBe(false);
    });

    it("refuses a rescan when selo-feed is missing or disabled, the only prerequisite it has", async () => {
      // Arrange
      const path = attachedProject("feed-alone");
      ctx.settings.write(JSON.stringify({ enabledPlugins: { "selo-feed@selo": false } }));

      // Act
      const disabled = await add({ path });
      ctx.seed.plugins(JSON.stringify({ plugins: {} }));
      const missing = await add({ path });
      ctx.prerequisites.install("selo-feed", seloFeed);
      ctx.prerequisites.answerClaude(false);
      ctx.prerequisites.answerGit({ isFound: false, hasName: false, hasEmail: false });
      const feedAlone = await add({ path });

      // Assert
      expect([disabled.status, codeOf(disabled)]).toEqual([409, "prerequisites_missing"]);
      expect([missing.status, codeOf(missing)]).toEqual([409, "prerequisites_missing"]);
      expect(feedAlone.status).toBe(201);
      expect(addedProjectSchema.parse(feedAlone.body).outcome).toBe("rescanned");
    });

    it.each<[string, (c: typeof ctx) => void]>([
      ["Claude Code", (c) => c.prerequisites.answerClaude(false)],
      ["selo-flow", (c) => c.settings.write(JSON.stringify({ enabledPlugins: { "selo-feed@selo": true } }))],
      ["selo-feed", (c) => c.settings.write(JSON.stringify({ enabledPlugins: { "selo-flow@selo": true } }))],
      ["git", (c) => c.prerequisites.answerGit({ isFound: false, hasName: false, hasEmail: false })],
      ["git user.name", (c) => c.prerequisites.answerGit({ hasName: false })],
      ["git user.email", (c) => c.prerequisites.answerGit({ hasEmail: false })],
    ])("refuses a setup lacking %s, no folder nor .git left, then goes once it is there", async (missing, remove) => {
      // Arrange
      await turnCliOn();
      const fresh = join(codeDir(), "fresh", "app");
      const plain = folder("plain");
      remove(ctx);

      // Act
      const asNew = await add({ path: fresh, kind: "new" });
      const asExisting = await add({ path: plain });

      // Assert
      for (const res of [asNew, asExisting]) {
        expect([res.status, codeOf(res)]).toEqual([409, "prerequisites_missing"]);
        expect((res.body as ProblemDetails).detail).toBe(`Missing on this machine: ${missing}`);
      }
      expect(existsSync(join(codeDir(), "fresh"))).toBe(false);
      expect(readdirSync(plain)).toEqual([]);
      expect(ctx.launches).toEqual([]);
      expect(ctx.prerequisites.commands).toEqual([]);

      // Act
      ctx.prerequisites.answerClaude(true);
      ctx.prerequisites.answerGit({});
      ctx.prerequisites.install("selo-flow");
      ctx.prerequisites.install("selo-feed", seloFeed);
      const retried = await add({ path: fresh, kind: "new" });

      // Assert
      expect(retried.status).toBe(201);
    });

    it("refuses a setup whose identity git tells missing once the folder is a repository, no folder nor .git left, then goes", async () => {
      // Arrange
      await turnCliOn();
      const fresh = join(codeDir(), "fresh", "app");
      const plain = folder("plain");
      ctx.prerequisites.answerGit((path) => (path !== null && existsSync(join(path, ".git")) ? { hasEmail: false } : {}));

      // Act
      const refused = [await add({ path: fresh, kind: "new" }), await add({ path: plain })];

      // Assert
      for (const res of refused) expect(res.body).toMatchObject({ status: 409, code: "prerequisites_missing", git: { isFound: true, hasName: true, hasEmail: false } });
      expect(existsSync(join(codeDir(), "fresh"))).toBe(false);
      expect(readdirSync(plain)).toEqual([]);
      expect(ctx.launches).toEqual([]);

      // Act
      ctx.prerequisites.answerGit({});
      const retried = await add({ path: fresh, kind: "new" });

      // Assert
      expect(retried.status).toBe(201);
    });

    it("refuses a setup when git cannot read its configuration, writing nothing", async () => {
      // Arrange
      await turnCliOn();
      const fresh = join(codeDir(), "fresh");
      ctx.prerequisites.answerGit(() => {
        throw new AppError(502, "git_failed", "git could not read its configuration");
      });

      // Act
      const res = await add({ path: fresh, kind: "new" });

      // Assert
      expect([res.status, codeOf(res)]).toEqual([502, "git_failed"]);
      expect(existsSync(fresh)).toBe(false);
      expect(ctx.launches).toEqual([]);
    });

    it("leaves the launch route refusing any folder outside the projects' checkouts", async () => {
      // Arrange
      await turnCliOn();
      const root = slash(ctx.code.repo("ledger-api"));
      ctx.seed.project(buildProjectFile({ root }));
      const outside = folder("outside");

      // Act
      const res = await request(ctx.app).post(`/v1/projects/${rootKeyOf(root)}/sessions`).send({ folder: outside, command: "/selo-flow:setup", title: "setup selo", isAutoMode: false });

      // Assert
      expect(res.status).toBe(400);
      expect(ctx.launches).toEqual([]);
    });
  });
});
