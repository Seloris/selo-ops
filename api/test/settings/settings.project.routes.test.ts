import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { projectSettingsSchema } from "../../src/features/settings/settings.schema.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildProjectFile, rootKeyOf } from "../factories.js";
import { createTestContext } from "../setup.js";

// A project's own selo settings: SELO_MODE and SELO_QUESTIONS in its `.claude/settings.local.json` (`settings` BR-08).

const slash = (path: string) => path.replace(/\\/g, "/");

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
