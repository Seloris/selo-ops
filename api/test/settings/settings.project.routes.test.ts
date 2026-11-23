import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { projectSettingsSchema } from "../../src/features/settings/settings.schema.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildProjectFile, rootKeyOf } from "../factories.js";
import { createTestContext } from "../setup.js";

// A project's own selo settings: SELO_MODE and SELO_QUESTIONS in its `.claude/settings.local.json` (`settings` BR-08).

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
    ctx.seed.project(buildProjectFile({ root }));
  });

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
    it("reads a missing file as inherited, the defaults standing", async () => {
      // Act
      const settings = await read();

      // Assert
      expect(settings).toMatchObject({
        state: "missing",
        error: null,
        values: { SELO_MODE: null, SELO_QUESTIONS: null },
        inherited: { mode: "manual", questions: "all" },
        effective: { mode: "manual", questions: "all" },
      });
      expect(slash(settings.path)).toBe(`${root}/.claude/settings.local.json`);
    });

    it("takes the project's value over the user file's, the user file's over the default", async () => {
      // Arrange
      ctx.settings.write(JSON.stringify({ env: { SELO_MODE: "supervised", SELO_QUESTIONS: "business" } }));
      writeLocal(JSON.stringify({ env: { SELO_MODE: "auto" } }));

      // Act
      const settings = await read();

      // Assert
      expect(settings.values).toEqual({ SELO_MODE: "auto", SELO_QUESTIONS: null });
      expect(settings.inherited).toEqual({ mode: "supervised", questions: "business" });
      expect(settings.effective).toEqual({ mode: "auto", questions: "business" });
    });

    it("inherits what the user file's old keys stand for", async () => {
      // Arrange
      ctx.settings.write(JSON.stringify({ env: { SELO_COMMIT: "auto", SELO_PILOT: "auto" } }));

      // Act
      const settings = await read();

      // Assert
      expect(settings.inherited).toEqual({ mode: "supervised", questions: "none" });
    });

    it("reads an unknown value as inherited", async () => {
      // Arrange
      ctx.settings.write(JSON.stringify({ env: { SELO_MODE: "turbo" } }));
      writeLocal(JSON.stringify({ env: { SELO_MODE: "fast", SELO_QUESTIONS: "some" } }));

      // Act
      const settings = await read();

      // Assert
      expect(settings.values).toEqual({ SELO_MODE: "fast", SELO_QUESTIONS: "some" });
      expect(settings.effective).toEqual({ mode: "manual", questions: "all" });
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
      expect(settings.effective).toEqual({ mode: "manual", questions: "none" });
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
      const put = await save({ SELO_MODE: "auto", SELO_QUESTIONS: null });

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
      const res = await save({ SELO_MODE: "auto", SELO_QUESTIONS: null });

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
      const res = await save({ SELO_MODE: "auto", SELO_QUESTIONS: null });

      // Assert
      expect(res.status).toBe(200);
      expect(projectSettingsSchema.parse(res.body).warning).toBe("not_ignored");
      expect(localJson()).toEqual({ env: { SELO_MODE: "auto" } });
    });

    it("does not warn when git ignores it", async () => {
      // Arrange
      gitInit();
      writeFileSync(join(root, ".gitignore"), ".claude/settings.local.json");

      // Act
      const res = await save({ SELO_MODE: "auto", SELO_QUESTIONS: null });

      // Assert
      expect(projectSettingsSchema.parse(res.body).warning).toBeNull();
    });

    it("does not warn when git cannot say, outside a repository", async () => {
      // Act
      const res = await save({ SELO_MODE: "auto", SELO_QUESTIONS: null });

      // Assert
      expect(res.status).toBe(200);
      expect(projectSettingsSchema.parse(res.body).warning).toBeNull();
    });

    it("warns on saving a file that already existed when git does not ignore it", async () => {
      // Arrange
      gitInit();
      writeLocal("{}");

      // Act
      const res = await save({ SELO_MODE: "auto", SELO_QUESTIONS: null });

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

  describe("PUT /v1/projects/{id}/settings", () => {
    it("creates a missing file, writing Manuel and Toutes explicitly", async () => {
      // Arrange
      ctx.settings.write(JSON.stringify({ env: { SELO_MODE: "auto", SELO_QUESTIONS: "none" } }));

      // Act
      const res = await save({ SELO_MODE: "manual", SELO_QUESTIONS: "all" });

      // Assert
      expect(res.status).toBe(200);
      expect(localJson()).toEqual({ env: { SELO_MODE: "manual", SELO_QUESTIONS: "all" } });
      expect(projectSettingsSchema.parse(res.body)).toMatchObject({ state: "ok", effective: { mode: "manual", questions: "all" }, inherited: { mode: "auto", questions: "none" } });
    });

    it("removes a key set to inherited and keeps every other key of the file", async () => {
      // Arrange
      writeLocal(JSON.stringify({ permissions: { allow: ["Bash(npm test)"] }, env: { A: "1", SELO_MODE: "auto", SELO_QUESTIONS: "none" } }));

      // Act
      const res = await save({ SELO_MODE: null, SELO_QUESTIONS: "business" });

      // Assert
      expect(res.status).toBe(200);
      expect(localJson()).toEqual({ permissions: { allow: ["Bash(npm test)"] }, env: { A: "1", SELO_QUESTIONS: "business" } });
    });

    it("writes the questions level unforeseen, read back as the effective value", async () => {
      // Act
      const res = await save({ SELO_MODE: null, SELO_QUESTIONS: "unforeseen" });

      // Assert
      expect(res.status).toBe(200);
      expect(localJson()).toEqual({ env: { SELO_QUESTIONS: "unforeseen" } });
      expect(projectSettingsSchema.parse(res.body).effective.questions).toBe("unforeseen");
    });

    it("writes nothing when the file already holds the values", async () => {
      // Arrange
      const content = '{"env":{"SELO_MODE":"auto"},  "x":1}';
      writeLocal(content);

      // Act
      const res = await save({ SELO_MODE: "auto", SELO_QUESTIONS: null });

      // Assert
      expect(res.status).toBe(200);
      expect(readFileSync(localFile(), "utf8")).toBe(content);
    });

    it("returns 409 and writes nothing when the file is unreadable", async () => {
      // Arrange
      writeLocal("{ broken");

      // Act
      const res = await save({ SELO_MODE: "auto", SELO_QUESTIONS: null });

      // Assert
      expect(res.status).toBe(409);
      expect((res.body as ProblemDetails).code).toBe("settings_unreadable");
      expect(readFileSync(localFile(), "utf8")).toBe("{ broken");
    });

    it.each([
      ["an unknown mode", { SELO_MODE: "turbo", SELO_QUESTIONS: null }],
      ["a missing key", { SELO_MODE: "auto" }],
      ["another key", { SELO_MODE: null, SELO_QUESTIONS: null, SELO_ROUTING: "on" }],
      ["the single commit key", { SELO_MODE: null, SELO_QUESTIONS: null, SELO_SINGLE_COMMIT: "on" }],
    ])("returns 400 for %s", async (_case, body) => {
      // Act
      const res = await save(body);

      // Assert
      expect(res.status).toBe(400);
    });

    it("returns 404 for a project the export does not list", async () => {
      // Act
      const res = await save({ SELO_MODE: null, SELO_QUESTIONS: null }, "nope");

      // Assert
      expect(res.status).toBe(404);
    });
  });
});
