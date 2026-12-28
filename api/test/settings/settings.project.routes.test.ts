import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { projectTestBranches } from "../../src/features/projects/projects.table.js";
import { projectSettingsSchema } from "../../src/features/settings/settings.schema.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildProjectFile, rootKeyOf } from "../factories.js";
import { createTestContext } from "../setup.js";

// A project's own selo settings: the ten flow settings in its `.claude/settings.local.json` (`settings` BR-08, BR-32 to BR-34).

const slash = (path: string) => path.replace(/\\/g, "/");

// A file symlink needs Developer Mode or admin rights on Windows; a junction (a folder link) does not.
const canSymlinkFiles = (() => {
  const dir = mkdtempSync(join(tmpdir(), "selo-ops-link-"));
  try {
    writeFileSync(join(dir, "a"), "");
    symlinkSync(join(dir, "a"), join(dir, "b"));
    return true;
  } catch {
    return false;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
})();

describe("project settings routes", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let root: string;
  let projectId: string;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
    root = slash(ctx.code.repo("ledger-api"));
    projectId = rootKeyOf(root);
    ctx.seed.project(buildProjectFile({ root, baseBranch: "main" }));
  });

  const NO_VALUES = { SELO_QUESTIONS: null, SELO_COMMITS: null, SELO_SINGLE_COMMIT: null, SELO_COMMIT_MESSAGE: null, SELO_WORKTREE: null, SELO_REVIEW: null, SELO_CODE_REVIEW: null, SELO_MERGE: null, SELO_TARGET: null, SELO_REFLECTION: null };
  // `settings` BR-32: each setting's default while set nowhere.
  const DEFAULTS = { SELO_QUESTIONS: "all", SELO_COMMITS: "ask", SELO_SINGLE_COMMIT: "off", SELO_COMMIT_MESSAGE: "detailed", SELO_WORKTREE: "never", SELO_REVIEW: "useful", SELO_CODE_REVIEW: "useful", SELO_MERGE: "ask", SELO_TARGET: null, SELO_REFLECTION: "notes" };
  // `settings` BR-33: the former « Merge automatique », as Selo Ops' data held it.
  const automerge = (ids: string[]) => ctx.db.insert(appSettings).values({ key: "automerge", value: ids });
  const automerged = async () => (await ctx.db.select().from(appSettings).where(eq(appSettings.key, "automerge")))[0]?.value;

  const localFile = () => join(root, ".claude", "settings.local.json");
  const writeLocal = (content: string) => {
    mkdirSync(join(root, ".claude"), { recursive: true });
    writeFileSync(localFile(), content);
  };
  const localJson = () => JSON.parse(readFileSync(localFile(), "utf8")) as Record<string, unknown>;
  const read = async (id = projectId) => {
    const res = await request(ctx.app).get(`/v1/projects/${id}/settings`);
    expect(res.status).toBe(200);
    return projectSettingsSchema.parse(res.body);
  };
  const save = (body: unknown, id = projectId) => request(ctx.app).put(`/v1/projects/${id}/settings`).send(body as object);

  describe("GET /v1/projects/{id}/settings", () => {
    it("reads a missing file as inherited, the defaults standing, the choice « Fonctionnel + dev »", async () => {
      // Act
      const settings = await read();

      // Assert
      expect(settings).toMatchObject({ state: "missing", error: null, values: NO_VALUES, inherited: DEFAULTS, effective: DEFAULTS, choice: "functionalDev" });
      expect(slash(settings.path)).toBe(`${root}/.claude/settings.local.json`);
    });

    it("takes each project value over the user file's, the user file's over the default", async () => {
      // Arrange
      ctx.settings.write(JSON.stringify({ env: { SELO_QUESTIONS: "business", SELO_WORKTREE: "always", SELO_REVIEW: "always" } }));
      writeLocal(JSON.stringify({ env: { SELO_QUESTIONS: "none", SELO_CODE_REVIEW: "no", SELO_TARGET: " develop ", SELO_REFLECTION: "off" } }));

      // Act
      const settings = await read();

      // Assert
      expect(settings.values).toEqual({ ...NO_VALUES, SELO_QUESTIONS: "none", SELO_CODE_REVIEW: "no", SELO_TARGET: " develop ", SELO_REFLECTION: "off" });
      expect(settings.inherited).toEqual({ ...DEFAULTS, SELO_QUESTIONS: "business", SELO_WORKTREE: "always", SELO_REVIEW: "always" });
      expect(settings.effective).toEqual({ ...DEFAULTS, SELO_QUESTIONS: "none", SELO_WORKTREE: "always", SELO_REVIEW: "always", SELO_CODE_REVIEW: "no", SELO_TARGET: "develop", SELO_REFLECTION: "off" });
    });

    it.each([
      ["SELO_QUESTIONS", ["none", "unforeseen", "business", "all"]],
      ["SELO_COMMITS", ["auto", "ask"]],
      ["SELO_SINGLE_COMMIT", ["on", "off"]],
      ["SELO_COMMIT_MESSAGE", ["subject", "short", "detailed"]],
      ["SELO_WORKTREE", ["always", "never"]],
      ["SELO_REVIEW", ["useful", "always"]],
      ["SELO_CODE_REVIEW", ["no", "open", "useful", "always"]],
      ["SELO_MERGE", ["auto", "ask"]],
      ["SELO_REFLECTION", ["notes", "propose", "off"]],
    ] as const)("reads each value of %s from the project's file", async (key, levels) => {
      for (const level of levels) {
        // Arrange
        writeLocal(JSON.stringify({ env: { [key]: level } }));

        // Act
        const settings = await read();

        // Assert
        expect(settings.effective[key]).toBe(level);
      }
    });

    // `settings` BR-32: as the selo plugin reads the merged env, the project's file laid over the user file.
    it("reads an unknown or empty value as its default over the user file's, as the plugin does, a bad branch as the base", async () => {
      // Arrange
      ctx.settings.write(JSON.stringify({ env: { SELO_QUESTIONS: "none", SELO_WORKTREE: "always", SELO_COMMIT_MESSAGE: "short", SELO_TARGET: "develop" } }));
      writeLocal(JSON.stringify({ env: { SELO_QUESTIONS: "some", SELO_WORKTREE: "", SELO_TARGET: "--force", SELO_SINGLE_COMMIT: "yes", SELO_COMMIT_MESSAGE: "long" } }));

      // Act
      const settings = await read();

      // Assert
      expect(settings.values).toMatchObject({ SELO_QUESTIONS: "some", SELO_TARGET: "--force" });
      expect(settings.effective).toEqual(DEFAULTS);
    });

    it("inherits what the user file's SELO_MODE and old keys stand for", async () => {
      // Arrange
      ctx.settings.write(JSON.stringify({ env: { SELO_COMMIT: "auto", SELO_PILOT: "auto" } }));

      // Act
      const settings = await read();

      // Assert
      expect(settings.inherited).toEqual({ ...DEFAULTS, SELO_QUESTIONS: "none", SELO_COMMITS: "auto" });
    });

    // `settings` BR-33.
    it.each([
      ["manual", { SELO_COMMITS: "ask", SELO_MERGE: "ask" }],
      ["supervised", { SELO_COMMITS: "auto", SELO_MERGE: "ask" }],
      // `settings` BR-35: « Merge » reads « Je le lance » whatever SELO_MODE: Selo Ops does not land on it.
      ["auto", { SELO_COMMITS: "auto", SELO_MERGE: "ask" }],
      ["turbo", { SELO_COMMITS: "ask", SELO_MERGE: "ask" }],
    ] as const)("reads the project's SELO_MODE %s for « Commits » and « Merge » while neither file holds them", async (mode, levels) => {
      // Arrange
      ctx.settings.write(JSON.stringify({ env: { SELO_MODE: "auto" } }));
      writeLocal(JSON.stringify({ env: { SELO_MODE: mode } }));

      // Act
      const settings = await read();

      // Assert
      expect(settings.values).toMatchObject(levels);
      expect(settings.effective).toMatchObject(levels);
    });

    it("reads the project's SELO_MODE per file, over the new keys of the user file", async () => {
      // Arrange
      ctx.settings.write(JSON.stringify({ env: { SELO_COMMITS: "auto", SELO_MERGE: "auto" } }));
      writeLocal(JSON.stringify({ env: { SELO_MODE: "manual" } }));

      // Act
      const settings = await read();

      // Assert
      expect(settings.values).toMatchObject({ SELO_COMMITS: "ask", SELO_MERGE: "ask" });
      expect(settings.effective).toMatchObject({ SELO_COMMITS: "ask", SELO_MERGE: "ask" });
    });

    // A user save converts the user's SELO_MODE auto; the project's SELO_MODE manual still holds.
    it("keeps the project's SELO_MODE manual after a user save converts the user's SELO_MODE auto", async () => {
      // Arrange
      ctx.settings.write(JSON.stringify({ env: { SELO_MODE: "auto" } }));
      writeLocal(JSON.stringify({ env: { SELO_MODE: "manual" } }));
      const before = await read();

      // Act
      await request(ctx.app).patch("/v1/settings").send({ SELO_QUESTIONS: "none" }).expect(200);
      const after = await read();

      // Assert
      expect(before.effective).toMatchObject({ SELO_COMMITS: "ask", SELO_MERGE: "ask" });
      expect(after.effective).toMatchObject({ SELO_COMMITS: "ask", SELO_MERGE: "ask" });
      expect(after.inherited).toMatchObject({ SELO_COMMITS: "auto", SELO_MERGE: "ask" });
    });

    it("shows « Merge » as « Je le lance » under the user file's SELO_MODE auto alone, as Selo Ops will not land", async () => {
      // Arrange
      ctx.settings.write(JSON.stringify({ env: { SELO_MODE: "auto" } }));

      // Act
      const settings = await read();

      // Assert
      expect(settings.inherited).toMatchObject({ SELO_COMMITS: "auto", SELO_MERGE: "ask" });
      expect(settings.effective).toMatchObject({ SELO_COMMITS: "auto", SELO_MERGE: "ask" });
      expect(settings.choice).toBe("functionalDev");
    });

    it("reads the former « Merge automatique » as « Seul quand rien n'attend » while neither file holds SELO_MERGE", async () => {
      // Arrange
      await automerge([projectId]);
      writeLocal(JSON.stringify({ env: { SELO_MODE: "manual" } }));

      // Act
      const settings = await read();

      // Assert
      expect(settings.values).toMatchObject({ SELO_COMMITS: "ask", SELO_MERGE: "auto" });
      expect(settings.effective.SELO_MERGE).toBe("auto");
    });

    it("leaves the former « Merge automatique » aside once a file holds SELO_MERGE", async () => {
      // Arrange
      await automerge([projectId]);
      ctx.settings.write(JSON.stringify({ env: { SELO_MERGE: "ask" } }));

      // Act
      const settings = await read();

      // Assert
      expect(settings.values.SELO_MERGE).toBeNull();
      expect(settings.effective.SELO_MERGE).toBe("ask");
    });

    // `settings` BR-34: « Revue » read from the effective « Relecture du code », never stored.
    it.each([
      ["functional", {}, { SELO_CODE_REVIEW: "no" }],
      ["functionalDev", {}, { SELO_CODE_REVIEW: "useful" }],
      ["functionalDev", {}, {}],
      ["custom", {}, { SELO_CODE_REVIEW: "open" }],
      ["custom", {}, { SELO_CODE_REVIEW: "always" }],
      ["functional", { SELO_CODE_REVIEW: "no" }, {}],
      ["functionalDev", { SELO_CODE_REVIEW: "no" }, { SELO_CODE_REVIEW: "useful" }],
      ["functional", {}, { SELO_CODE_REVIEW: "no", SELO_MERGE: "auto", SELO_QUESTIONS: "none" }],
    ] as const)("reads the choice %s from the effective « Relecture du code »", async (choice, user, project) => {
      // Arrange
      ctx.settings.write(JSON.stringify({ env: user }));
      writeLocal(JSON.stringify({ env: project }));

      // Act
      const settings = await read();

      // Assert
      expect(settings.choice).toBe(choice);
    });

    it("returns an unreadable file with its error, the inherited values effective", async () => {
      // Arrange
      ctx.settings.write(JSON.stringify({ env: { SELO_QUESTIONS: "none" } }));
      writeLocal("{ broken");

      // Act
      const settings = await read();

      // Assert
      expect(settings.state).toBe("unreadable");
      expect(settings.error).toMatchObject({ reason: "json" });
      expect(settings.effective).toEqual({ ...DEFAULTS, SELO_QUESTIONS: "none" });
    });

    it("returns 404 for a project the export does not list", async () => {
      // Act
      const res = await request(ctx.app).get("/v1/projects/nope/settings");

      // Assert
      expect(res.status).toBe(404);
    });
  });

  describe("symbolic links (settings BR-10)", () => {
    const outside = () => {
      const dir = mkdtempSync(join(tmpdir(), "selo-ops-outside-"));
      writeFileSync(join(dir, "settings.local.json"), '{"keep":true}');
      return dir;
    };

    it.skipIf(!canSymlinkFiles)("refuses a linked project file with settings_symlink, reading and writing, the target untouched", async () => {
      // Arrange
      const dir = outside();
      mkdirSync(join(root, ".claude"), { recursive: true });
      symlinkSync(join(dir, "settings.local.json"), localFile());

      // Act
      const got = await request(ctx.app).get(`/v1/projects/${projectId}/settings`);
      const put = await save({ SELO_MERGE: "auto" });

      // Assert
      expect(got.status).toBe(409);
      expect((got.body as ProblemDetails).code).toBe("settings_symlink");
      expect(put.status).toBe(409);
      expect((put.body as ProblemDetails).code).toBe("settings_symlink");
      expect(readFileSync(join(dir, "settings.local.json"), "utf8")).toBe('{"keep":true}');
      rmSync(dir, { recursive: true, force: true });
    });

    it("refuses a project file under a linked .claude folder, the target untouched", async () => {
      // Arrange
      const dir = outside();
      symlinkSync(dir, join(root, ".claude"), "junction");

      // Act
      const got = await request(ctx.app).get(`/v1/projects/${projectId}/settings`);
      const res = await save({ SELO_MERGE: "auto" });

      // Assert
      expect(got.status).toBe(409);
      expect((got.body as ProblemDetails).code).toBe("settings_symlink");
      expect(res.status).toBe(409);
      expect((res.body as ProblemDetails).code).toBe("settings_symlink");
      expect(readFileSync(join(dir, "settings.local.json"), "utf8")).toBe('{"keep":true}');
      rmSync(join(root, ".claude"), { recursive: true, force: true });
      rmSync(dir, { recursive: true, force: true });
    });
  });

  describe("git ignore (settings BR-10)", () => {
    const gitInit = () => {
      rmSync(join(root, ".git"), { recursive: true, force: true });
      execFileSync("git", ["init", "-q"], { cwd: root });
      // The machine's own global ignore list stays out of the test.
      writeFileSync(join(root, ".git", "no-excludes"), "");
      execFileSync("git", ["config", "core.excludesFile", join(root, ".git", "no-excludes")], { cwd: root });
    };

    it("creates the file and warns when git does not ignore it", async () => {
      // Arrange
      gitInit();

      // Act
      const res = await save({ SELO_MERGE: "auto" });

      // Assert
      expect(res.status).toBe(200);
      expect(projectSettingsSchema.parse(res.body).warning).toBe("not_ignored");
      expect(localJson()).toEqual({ env: { SELO_MERGE: "auto" } });
    });

    it("does not warn when git ignores it", async () => {
      // Arrange
      gitInit();
      writeFileSync(join(root, ".gitignore"), ".claude/settings.local.json");

      // Act
      const res = await save({ SELO_MERGE: "auto" });

      // Assert
      expect(projectSettingsSchema.parse(res.body).warning).toBeNull();
    });

    it("does not warn when git cannot say, outside a repository", async () => {
      // Act
      const res = await save({ SELO_MERGE: "auto" });

      // Assert
      expect(res.status).toBe(200);
      expect(projectSettingsSchema.parse(res.body).warning).toBeNull();
    });

    it("warns on saving a file that already existed when git does not ignore it", async () => {
      // Arrange
      gitInit();
      writeLocal("{}");

      // Act
      const res = await save({ SELO_MERGE: "auto" });

      // Assert
      expect(projectSettingsSchema.parse(res.body).warning).toBe("not_ignored");
    });

    it("warns on reading an existing file git does not ignore", async () => {
      // Arrange
      gitInit();
      writeLocal("{}");

      // Act
      const settings = await read();

      // Assert
      expect(settings.warning).toBe("not_ignored");
    });

    it("does not warn on reading a file git ignores", async () => {
      // Arrange
      gitInit();
      writeFileSync(join(root, ".gitignore"), ".claude/settings.local.json");
      writeLocal("{}");

      // Act
      const settings = await read();

      // Assert
      expect(settings.warning).toBeNull();
    });

    it("does not warn on reading a missing file", async () => {
      // Arrange
      gitInit();

      // Act
      const settings = await read();

      // Assert
      expect(settings.warning).toBeNull();
    });
  });

  // `settings` BR-38: a key of the file's root, not of `env`.
  describe("outputStyle", () => {
    it.each([
      ["nothing set", {}, {}, { value: null, inherited: "default" }],
      ["the user file's style", { outputStyle: "Concise" }, {}, { value: null, inherited: "Concise" }],
      ["null keys as absent", { outputStyle: null }, { outputStyle: null }, { value: null, inherited: "default" }],
      ["an empty user style as the default", { outputStyle: "" }, {}, { value: null, inherited: "default" }],
      ["the project's own beside the user's", { outputStyle: "Concise" }, { outputStyle: "default" }, { value: "default", inherited: "Concise" }],
      ["custom styles, as they are", { outputStyle: "Mine" }, { outputStyle: "Learning" }, { value: "Learning", inherited: "Mine" }],
    ])("reads %s", async (_case, user, project, outputStyle) => {
      // Arrange
      ctx.settings.write(JSON.stringify(user));
      writeLocal(JSON.stringify(project));

      // Act
      const settings = await read();

      // Assert
      expect(settings.outputStyle).toEqual(outputStyle);
    });

    it.each(["Concise", "default", "Explanatory"])("saves %s at the root of a missing file, no env added, the user file untouched", async (outputStyle) => {
      // Arrange
      const user = '{"outputStyle":"Concise"}';
      ctx.settings.write(user);

      // Act
      const res = await save({ outputStyle });

      // Assert
      expect(res.status).toBe(200);
      expect(localJson()).toEqual({ outputStyle });
      expect(projectSettingsSchema.parse(res.body).outputStyle).toEqual({ value: outputStyle, inherited: "Concise" });
      expect(ctx.settings.read()).toBe(user);
    });

    it("removes the key set to inherited, every other key kept", async () => {
      // Arrange
      writeLocal(JSON.stringify({ permissions: { allow: ["Bash"] }, outputStyle: "Mine", env: { A: "1" } }));

      // Act
      const res = await save({ outputStyle: null });

      // Assert
      expect(localJson()).toEqual({ permissions: { allow: ["Bash"] }, env: { A: "1" } });
      expect(projectSettingsSchema.parse(res.body).outputStyle.value).toBeNull();
    });

    it("removes a null key when set to inherited", async () => {
      // Arrange
      writeLocal('{"outputStyle":null,"env":{"A":"1"}}');

      // Act
      await save({ outputStyle: null });

      // Assert
      expect(localJson()).toEqual({ env: { A: "1" } });
    });

    it("keeps a style Selo Ops does not know when another setting is saved", async () => {
      // Arrange
      writeLocal(JSON.stringify({ outputStyle: "Mine" }));

      // Act
      await save({ SELO_MERGE: "auto" });

      // Assert
      expect(localJson()).toEqual({ outputStyle: "Mine", env: { SELO_MERGE: "auto" } });
    });

    it("converts the former « Merge automatique » on its save, as any other (settings BR-33)", async () => {
      // Arrange
      await automerge([projectId]);

      // Act
      const res = await save({ outputStyle: "Concise" });

      // Assert
      expect(localJson()).toEqual({ env: { SELO_MERGE: "auto" }, outputStyle: "Concise" });
      expect(projectSettingsSchema.parse(res.body).effective.SELO_MERGE).toBe("auto");
      expect(await automerged()).toEqual([]);
    });

    it("returns 409 and writes nothing when the file is unreadable", async () => {
      // Arrange
      writeLocal("{ broken");

      // Act
      const res = await save({ outputStyle: "Concise" });

      // Assert
      expect(res.status).toBe(409);
      expect(readFileSync(localFile(), "utf8")).toBe("{ broken");
    });

    it("refuses a project file under a linked .claude folder, the target untouched (settings BR-10)", async () => {
      // Arrange
      const dir = mkdtempSync(join(tmpdir(), "selo-ops-outside-"));
      writeFileSync(join(dir, "settings.local.json"), '{"keep":true}');
      symlinkSync(dir, join(root, ".claude"), "junction");

      // Act
      const res = await save({ outputStyle: "Concise" });

      // Assert
      expect(res.status).toBe(409);
      expect((res.body as ProblemDetails).code).toBe("settings_symlink");
      expect(readFileSync(join(dir, "settings.local.json"), "utf8")).toBe('{"keep":true}');
      rmSync(join(root, ".claude"), { recursive: true, force: true });
      rmSync(dir, { recursive: true, force: true });
    });

    it.each(["concise", "Mine", "", 5])("returns 400 for %s", async (outputStyle) => {
      // Act
      const res = await save({ outputStyle });

      // Assert
      expect(res.status).toBe(400);
    });
  });

  // `settings` BR-42.
  it("turns « Archivage des sessions mergées » on, then off, in the project's file alone, off by default whatever the user file holds", async () => {
    // Arrange
    ctx.settings.write(JSON.stringify({ env: { SELO_AUTO_ARCHIVE: "on" } }));
    writeLocal(JSON.stringify({ env: { MINE: "1" } }));

    // Act
    const before = await read();
    const on = await save({ SELO_AUTO_ARCHIVE: "on" });
    const held = localJson();
    const other = await save({ SELO_REVIEW: "always" });
    const off = await save({ SELO_AUTO_ARCHIVE: null, SELO_REVIEW: null });
    const wrong = await save({ SELO_AUTO_ARCHIVE: "yes" });

    // Assert
    expect([before, on.body, other.body, off.body].map((b) => projectSettingsSchema.parse(b).isAutoArchiveOn)).toEqual([false, true, true, false]);
    expect(held).toEqual({ env: { MINE: "1", SELO_AUTO_ARCHIVE: "on" } });
    expect(localJson()).toEqual({ env: { MINE: "1" } });
    expect(wrong.status).toBe(400);
  });

  // `settings` BR-41.
  describe("« File de test »", () => {
    const install = (version: string) => ctx.seed.plugins(JSON.stringify({ plugins: { "selo-flow@selo": [{ installPath: "C:/selo-flow", version, scope: "user" }] } }));
    const underTest = (branch: string, state: "testing" | "merging" | "merge-failed") => ctx.db.insert(projectTestBranches).values({ projectId, branch, state, since: ctx.clock.now() });
    const checkout = (branch: string) => writeFileSync(join(root, ".git", "HEAD"), `ref: refs/heads/${branch}\n`);

    it("is off by default, the user file's value never read", async () => {
      // Arrange
      ctx.settings.write(JSON.stringify({ env: { SELO_TEST_QUEUE: "on" } }));

      // Act, Assert
      expect((await read()).isTestQueueOn).toBe(false);
    });

    it("is turned on, then off, in the project's file alone, its other keys kept", async () => {
      // Arrange
      install("3.28.0");
      ctx.settings.write(JSON.stringify({ env: { KEEP: "1" } }));
      writeLocal(JSON.stringify({ permissions: {}, env: { MINE: "1" } }));

      // Act
      const on = await save({ SELO_TEST_QUEUE: "on" });
      const held = localJson();
      const off = await save({ SELO_TEST_QUEUE: null });

      // Assert
      expect(projectSettingsSchema.parse(on.body).isTestQueueOn).toBe(true);
      expect(held).toEqual({ permissions: {}, env: { MINE: "1", SELO_TEST_QUEUE: "on" } });
      expect(projectSettingsSchema.parse(off.body).isTestQueueOn).toBe(false);
      expect(localJson()).toEqual({ permissions: {}, env: { MINE: "1" } });
      expect(ctx.settings.read()).toBe(JSON.stringify({ env: { KEEP: "1" } }));
    });

    it("is refused while the installed selo-flow is too old, or none is installed, nothing written", async () => {
      // Act
      const none = await save({ SELO_TEST_QUEUE: "on" });
      install("3.27.0");
      const old = await save({ SELO_TEST_QUEUE: "on", SELO_REVIEW: "always" });

      // Assert
      expect([none.status, (none.body as ProblemDetails).code]).toEqual([422, "plugin_missing"]);
      expect([old.status, (old.body as ProblemDetails).code]).toEqual([422, "plugin_too_old"]);
      expect((await read()).state).toBe("missing");
    });

    it("leaves a value already on alone whatever the plugin, and every other setting free", async () => {
      // Arrange
      install("3.0.0");
      writeLocal(JSON.stringify({ env: { SELO_TEST_QUEUE: "on" } }));

      // Act, Assert
      expect((await save({ SELO_TEST_QUEUE: "on" })).status).toBe(200);
      expect((await save({ SELO_REVIEW: "always" })).status).toBe(200);
      expect((await read()).isTestQueueOn).toBe(true);
    });

    it.each(["testing", "merging", "merge-failed"] as const)("stays on while a branch is %s", async (state) => {
      // Arrange
      writeLocal(JSON.stringify({ env: { SELO_TEST_QUEUE: "on" } }));
      await underTest("export", state);
      if (state === "testing") checkout("export");

      // Act
      const res = await save({ SELO_TEST_QUEUE: null });

      // Assert
      expect([res.status, (res.body as ProblemDetails).code]).toEqual([409, "branch_under_test"]);
      expect(localJson()).toEqual({ env: { SELO_TEST_QUEUE: "on" } });
    });

    it("is turned off once the checkout was switched away from the branch by hand", async () => {
      // Arrange
      writeLocal(JSON.stringify({ env: { SELO_TEST_QUEUE: "on" } }));
      await underTest("export", "testing");

      // Act, Assert
      expect((await save({ SELO_TEST_QUEUE: null })).status).toBe(200);
    });

    it.each(["off", "", true])("returns 400 for %s", async (value) => {
      // Act, Assert
      expect((await save({ SELO_TEST_QUEUE: value })).status).toBe(400);
    });
  });

  describe("PUT /v1/projects/{id}/settings", () => {
    it.each([
      ["SELO_QUESTIONS", ["none", "unforeseen", "business", "all"]],
      ["SELO_COMMITS", ["auto", "ask"]],
      ["SELO_SINGLE_COMMIT", ["on", "off"]],
      ["SELO_COMMIT_MESSAGE", ["subject", "short", "detailed"]],
      ["SELO_WORKTREE", ["always", "never"]],
      ["SELO_REVIEW", ["useful", "always"]],
      ["SELO_CODE_REVIEW", ["no", "open", "useful", "always"]],
      ["SELO_MERGE", ["auto", "ask"]],
      ["SELO_REFLECTION", ["notes", "propose", "off"]],
      ["SELO_TARGET", ["develop", "release/2.0"]],
    ] as const)("saves each value of %s, a default written explicitly, read back as effective", async (key, levels) => {
      for (const level of levels) {
        // Act
        const res = await save({ [key]: level });

        // Assert
        expect(res.status).toBe(200);
        expect(localJson()).toEqual({ env: { [key]: level } });
        expect(projectSettingsSchema.parse(res.body).effective[key]).toBe(level);
      }
    });

    it("creates a missing file, an explicit default overriding the user file", async () => {
      // Arrange
      ctx.settings.write(JSON.stringify({ env: { SELO_QUESTIONS: "none", SELO_MERGE: "auto" } }));

      // Act
      const res = await save({ SELO_QUESTIONS: "all", SELO_MERGE: "ask" });

      // Assert
      expect(res.status).toBe(200);
      expect(localJson()).toEqual({ env: { SELO_QUESTIONS: "all", SELO_MERGE: "ask" } });
      expect(projectSettingsSchema.parse(res.body)).toMatchObject({ state: "ok", effective: { SELO_QUESTIONS: "all", SELO_MERGE: "ask" }, inherited: { SELO_QUESTIONS: "none", SELO_MERGE: "auto" } });
    });

    it("removes a key set to inherited, leaves a key not given, and keeps every other key of the file", async () => {
      // Arrange
      writeLocal(JSON.stringify({ permissions: { allow: ["Bash(npm test)"] }, env: { A: "1", SELO_WORKTREE: "always", SELO_QUESTIONS: "none", SELO_TARGET: "develop" } }));

      // Act
      const res = await save({ SELO_WORKTREE: null, SELO_TARGET: null, SELO_QUESTIONS: "business" });

      // Assert
      expect(res.status).toBe(200);
      expect(localJson()).toEqual({ permissions: { allow: ["Bash(npm test)"] }, env: { A: "1", SELO_QUESTIONS: "business" } });
    });

    it("writes nothing when the file already holds the values", async () => {
      // Arrange
      const content = '{"env":{"SELO_MERGE":"auto"},  "x":1}';
      writeLocal(content);

      // Act
      const res = await save({ SELO_MERGE: "auto" });

      // Assert
      expect(res.status).toBe(200);
      expect(readFileSync(localFile(), "utf8")).toBe(content);
    });

    // `settings` BR-34: a choice writes « Relecture du code » alone, at once.
    it.each([
      ["functional", "no"],
      ["functionalDev", "useful"],
    ] as const)("writes the choice %s as its « Relecture du code » alone, every other key kept", async (choice, codeReview) => {
      // Arrange
      writeLocal(JSON.stringify({ env: { A: "1", SELO_TARGET: "develop", SELO_MERGE: "auto", SELO_CODE_REVIEW: "always" } }));

      // Act
      const res = await save({ choice });

      // Assert
      expect(res.status).toBe(200);
      expect(localJson()).toEqual({ env: { A: "1", SELO_TARGET: "develop", SELO_MERGE: "auto", SELO_CODE_REVIEW: codeReview } });
      expect(projectSettingsSchema.parse(res.body)).toMatchObject({ choice, effective: { SELO_CODE_REVIEW: codeReview, SELO_MERGE: "auto", SELO_TARGET: "develop" } });
    });

    it("writes the choice even when the user file holds the same « Relecture du code »", async () => {
      // Arrange
      ctx.settings.write(JSON.stringify({ env: { SELO_CODE_REVIEW: "no" } }));

      // Act
      const res = await save({ choice: "functional" });

      // Assert
      expect(localJson()).toEqual({ env: { SELO_CODE_REVIEW: "no" } });
      expect(projectSettingsSchema.parse(res.body).choice).toBe("functional");
    });

    it("turns the choice to « Personnalisé » when a « Relecture du code » given departs from it", async () => {
      // Act
      const res = await save({ choice: "functional", SELO_CODE_REVIEW: "always" });

      // Assert
      expect(localJson()).toEqual({ env: { SELO_CODE_REVIEW: "always" } });
      expect(projectSettingsSchema.parse(res.body).choice).toBe("custom");
    });

    // `settings` BR-33: no choice lost, the effective values the same before and after.
    it("converts the project's SELO_MODE on its first save, for the keys its file does not hold", async () => {
      // Arrange
      ctx.settings.write(JSON.stringify({ env: { SELO_MERGE: "ask" } }));
      writeLocal(JSON.stringify({ env: { A: "1", SELO_MODE: "auto", SELO_COMMITS: "ask" } }));
      const before = await read();

      // Act
      const res = await save({ SELO_QUESTIONS: "none" });

      // Assert
      expect(res.status).toBe(200);
      expect(localJson()).toEqual({ env: { A: "1", SELO_COMMITS: "ask", SELO_MERGE: "ask", SELO_QUESTIONS: "none" } });
      expect(projectSettingsSchema.parse(res.body).effective).toEqual({ ...before.effective, SELO_QUESTIONS: "none" });
    });

    it("converts SELO_MODE even when the keys given are already held", async () => {
      // Arrange
      writeLocal(JSON.stringify({ env: { SELO_MODE: "supervised", SELO_QUESTIONS: "none" } }));

      // Act
      const res = await save({ SELO_QUESTIONS: "none" });

      // Assert
      expect(res.status).toBe(200);
      expect(localJson()).toEqual({ env: { SELO_QUESTIONS: "none", SELO_COMMITS: "auto", SELO_MERGE: "ask" } });
    });

    it("converts the former « Merge automatique » on the project's first save, then clears it", async () => {
      // Arrange
      const other = "other-project";
      await automerge([other, projectId]);

      // Act
      const res = await save({ SELO_QUESTIONS: "none" });

      // Assert
      expect(localJson()).toEqual({ env: { SELO_MERGE: "auto", SELO_QUESTIONS: "none" } });
      expect(projectSettingsSchema.parse(res.body).effective.SELO_MERGE).toBe("auto");
      expect(await automerged()).toEqual([other]);
    });

    it("clears the former « Merge automatique » when « Merge » is set to inherited", async () => {
      // Arrange
      await automerge([projectId]);

      // Act
      const res = await save({ SELO_MERGE: null });

      // Assert
      expect(res.status).toBe(200);
      expect(localJson()).toEqual({ env: {} });
      expect(projectSettingsSchema.parse(res.body).effective.SELO_MERGE).toBe("ask");
      expect(await automerged()).toEqual([]);
      expect((await read()).effective.SELO_MERGE).toBe("ask");
    });

    it("keeps the former « Merge automatique » when the save is refused", async () => {
      // Arrange
      await automerge([projectId]);
      writeLocal("{ broken");

      // Act
      const res = await save({ SELO_QUESTIONS: "none" });

      // Assert
      expect(res.status).toBe(409);
      expect(await automerged()).toEqual([projectId]);
    });

    it("returns 409 and writes nothing when the file is unreadable", async () => {
      // Arrange
      writeLocal("{ broken");

      // Act
      const res = await save({ SELO_MERGE: "auto" });

      // Assert
      expect(res.status).toBe(409);
      expect((res.body as ProblemDetails).code).toBe("settings_unreadable");
      expect(readFileSync(localFile(), "utf8")).toBe("{ broken");
    });

    it.each([
      ["an unknown value", { SELO_MERGE: "turbo" }],
      ["an unknown choice", { choice: "fullAuto" }],
      ["a custom choice", { choice: "custom" }],
      ["SELO_MODE", { SELO_MODE: "auto" }],
      ["another key", { SELO_ROUTING: "on" }],
      ["a branch that is an option", { SELO_TARGET: "--force" }],
      ["a branch with ..", { SELO_TARGET: "a..b" }],
      ["a branch with a space", { SELO_TARGET: "my branch" }],
      ["an empty branch", { SELO_TARGET: "" }],
    ])("returns 400 for %s", async (_case, body) => {
      // Act
      const res = await save(body);

      // Assert
      expect(res.status).toBe(400);
    });

    it("returns 404 for a project the export does not list", async () => {
      // Act
      const res = await save({ SELO_MERGE: null }, "nope");

      // Assert
      expect(res.status).toBe(404);
    });
  });
});
