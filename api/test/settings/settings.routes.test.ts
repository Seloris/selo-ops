import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { eq, sql } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_EDITOR, DEFAULT_SOUNDS } from "../../src/features/settings/settings.models.js";
import { settingsSchema } from "../../src/features/settings/settings.schema.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { createTestContext } from "../setup.js";

// The person's selo settings: the SELO_ keys of the env block of Claude Code's user settings file (`settings` BR-01 to BR-04).

describe("settings routes", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  const read = async () => {
    const res = await request(ctx.app).get("/v1/settings");
    expect(res.status).toBe(200);
    return settingsSchema.parse(res.body);
  };
  const save = (body: unknown) => request(ctx.app).patch("/v1/settings").send(body as object);
  const fileJson = () => JSON.parse(ctx.settings.read() ?? "null") as Record<string, unknown>;

  describe("GET /v1/settings", () => {
    it("reads a missing file as every setting at its default", async () => {
      // Act
      const settings = await read();

      // Assert
      expect(settings).toMatchObject({ path: ctx.settings.file, state: "missing", error: null });
      expect(Object.values(settings.values).every((v) => v === null)).toBe(true);
    });

    it("returns the SELO_ values as the file holds them, an unknown one included", async () => {
      // Arrange
      ctx.settings.write(JSON.stringify({ env: { SELO_MODELS: "turbo", SELO_MODEL_REVIEWER: "fable", SELO_ROUTING: "on", SELO_SINGLE_COMMIT: "on", OTHER: "x" } }));

      // Act
      const settings = await read();

      // Assert
      expect(settings.state).toBe("ok");
      expect(settings.values).toMatchObject({ SELO_MODELS: "turbo", SELO_MODEL_REVIEWER: "fable", SELO_ROUTING: "on", SELO_SINGLE_COMMIT: "on", SELO_COMMITS: null, SELO_MERGE: null, SELO_QUESTIONS: null });
      expect(settings.values).not.toHaveProperty("OTHER");
    });

    // `settings` BR-39: absent reads as « Selon Claude Code ».
    it("returns each role's effort as the file holds it, an absent one null and an unknown one kept", async () => {
      // Arrange
      ctx.settings.write(JSON.stringify({ env: { SELO_MODELS: "lean", SELO_EFFORT_PLANNER: "high", SELO_EFFORT_RUNNER: "turbo" } }));

      // Act
      const settings = await read();

      // Assert
      expect(settings.values).toMatchObject({ SELO_EFFORT_PLANNER: "high", SELO_EFFORT_IMPLEMENTER: null, SELO_EFFORT_REVIEWER: null, SELO_EFFORT_RUNNER: "turbo", SELO_EFFORT_EXPLORER: null });
    });

    it("returns the flow settings as the file holds them, an unknown one included", async () => {
      // Arrange
      const shown = { SELO_QUESTIONS: "business", SELO_COMMITS: "auto", SELO_COMMIT_MESSAGE: "long", SELO_WORKTREE: "always", SELO_REVIEW: "always", SELO_CODE_REVIEW: "no", SELO_MERGE: "auto", SELO_REFLECTION: "maybe" };
      ctx.settings.write(JSON.stringify({ env: { ...shown, SELO_TARGET: "develop" } }));

      // Act
      const settings = await read();

      // Assert
      expect(settings.values).toMatchObject(shown);
      // `settings` BR-02: « Branche cible » is a project's alone.
      expect(settings.values).not.toHaveProperty("SELO_TARGET");
    });

    // `settings` BR-09, BR-33: SELO_MODE and the old keys read for the new keys while absent, a default as null; never for
    // « Merge » (BR-35: Selo Ops does not land on them).
    it.each([
      ["no old key", {}, { SELO_COMMITS: null, SELO_MERGE: null, SELO_QUESTIONS: null }],
      ["the landing without a yes", { SELO_LAND: "auto", SELO_COMMIT: "auto" }, { SELO_COMMITS: "auto", SELO_MERGE: null, SELO_QUESTIONS: null }],
      ["the commits without a yes", { SELO_COMMIT: "auto" }, { SELO_COMMITS: "auto", SELO_MERGE: null, SELO_QUESTIONS: null }],
      ["the autonomous pilot", { SELO_PILOT: "auto" }, { SELO_COMMITS: null, SELO_MERGE: null, SELO_QUESTIONS: "none" }],
      ["old keys set to ask", { SELO_COMMIT: "ask", SELO_PILOT: "ask", SELO_LAND: "ask" }, { SELO_COMMITS: null, SELO_MERGE: null, SELO_QUESTIONS: null }],
      ["SELO_MODE manual beside old ones", { SELO_MODE: "manual", SELO_QUESTIONS: "all", SELO_LAND: "auto", SELO_PILOT: "auto" }, { SELO_COMMITS: null, SELO_MERGE: null, SELO_QUESTIONS: "all" }],
      ["SELO_MODE supervised", { SELO_MODE: "supervised" }, { SELO_COMMITS: "auto", SELO_MERGE: null }],
      ["SELO_MODE auto", { SELO_MODE: "auto" }, { SELO_COMMITS: "auto", SELO_MERGE: null }],
      ["SELO_MODE beside a new key", { SELO_MODE: "auto", SELO_COMMITS: "ask" }, { SELO_COMMITS: "ask", SELO_MERGE: null }],
    ])("reads the approvals and questions from %s", async (_case, env, values) => {
      // Arrange
      ctx.settings.write(JSON.stringify({ env }));

      // Act
      const settings = await read();

      // Assert
      expect(settings.values).toMatchObject(values);
      expect(settings.values).not.toHaveProperty("SELO_COMMIT");
      expect(settings.values).not.toHaveProperty("SELO_MODE");
    });

    it("serves the presets, roles, models and efforts", async () => {
      // Act
      const { catalog } = await read();

      // Assert
      expect(catalog.defaultPreset).toBe("standard");
      expect(catalog.presets.find((p) => p.id === "lean")?.models.implementer).toBe("sonnet");
      expect(catalog.roles).toEqual(["planner", "implementer", "reviewer", "runner", "explorer"]);
      expect(catalog.models).toEqual(["opus", "sonnet", "haiku", "fable"]);
      expect(catalog.efforts).toEqual(["low", "medium", "high", "xhigh", "max"]);
    });

    it("reads a file with a BOM", async () => {
      // Arrange
      ctx.settings.write('\uFEFF{"env":{"SELO_MERGE":"auto"}}');

      // Act
      const settings = await read();

      // Assert
      expect(settings.values.SELO_MERGE).toBe("auto");
    });

    it("returns an invalid JSON file as unreadable, with the line and column of the error", async () => {
      // Arrange
      ctx.settings.write('{\n  "model": "opus",\n}');

      // Act
      const settings = await read();

      // Assert
      expect(settings.state).toBe("unreadable");
      expect(settings.error).toEqual({ reason: "json", line: 3, column: 1 });
    });

    it("returns a file whose root is not an object as unreadable", async () => {
      // Arrange
      ctx.settings.write("[]");

      // Act
      const settings = await read();

      // Assert
      expect(settings).toMatchObject({ state: "unreadable", error: { reason: "root" } });
    });

    it("returns a file whose env is not an object as unreadable", async () => {
      // Arrange
      ctx.settings.write('{"env":"SELO_ROUTING=on"}');

      // Act
      const settings = await read();

      // Assert
      expect(settings).toMatchObject({ state: "unreadable", error: { reason: "env" } });
    });
  });

  describe("PATCH /v1/settings", () => {
    it("creates a missing file", async () => {
      // Act
      const res = await save({ SELO_ROUTING: "on" });

      // Assert
      expect(res.status).toBe(200);
      expect(settingsSchema.parse(res.body)).toMatchObject({ state: "ok", values: { SELO_ROUTING: "on" } });
      expect(fileJson()).toEqual({ env: { SELO_ROUTING: "on" } });
    });

    it("keeps every other key of the file and of env, in their order", async () => {
      // Arrange
      ctx.settings.write(JSON.stringify({ model: "opus", env: { A: "1", SELO_MODELS: "lean", B: "2" }, permissions: { allow: ["Bash"] } }));

      // Act
      const res = await save({ SELO_MODEL_REVIEWER: "fable" });

      // Assert
      expect(res.status).toBe(200);
      const file = fileJson();
      expect(file).toEqual({ model: "opus", env: { A: "1", SELO_MODELS: "lean", B: "2", SELO_MODEL_REVIEWER: "fable" }, permissions: { allow: ["Bash"] } });
      expect(Object.keys(file)).toEqual(["model", "env", "permissions"]);
      expect(Object.keys(file.env as object)).toEqual(["A", "SELO_MODELS", "B", "SELO_MODEL_REVIEWER"]);
      expect(ctx.settings.read()).toContain('\n  "model": "opus",\n');
    });

    it("removes the key of a setting brought back to its default", async () => {
      // Arrange
      ctx.settings.write(
        JSON.stringify({ env: { SELO_MODELS: "lean", SELO_ROUTING: "on", SELO_SINGLE_COMMIT: "on", SELO_MODE: "auto", SELO_QUESTIONS: "none", SELO_MODEL_RUNNER: "sonnet", SELO_WORKTREE: "always", SELO_REVIEW: "always", SELO_CODE_REVIEW: "no", SELO_REFLECTION: "off", SELO_COMMIT_MESSAGE: "subject" } }),
      );

      // Act
      const res = await save({ SELO_MODELS: null, SELO_ROUTING: null, SELO_SINGLE_COMMIT: null, SELO_COMMITS: null, SELO_MERGE: null, SELO_QUESTIONS: null, SELO_MODEL_RUNNER: null, SELO_WORKTREE: null, SELO_REVIEW: null, SELO_CODE_REVIEW: null, SELO_REFLECTION: null, SELO_COMMIT_MESSAGE: null });

      // Assert
      expect(res.status).toBe(200);
      expect(fileJson()).toEqual({ env: {} });
    });

    it("writes one commit per work", async () => {
      // Act
      const res = await save({ SELO_SINGLE_COMMIT: "on" });

      // Assert
      expect(res.status).toBe(200);
      expect(settingsSchema.parse(res.body).values).toMatchObject({ SELO_SINGLE_COMMIT: "on" });
      expect(fileJson()).toEqual({ env: { SELO_SINGLE_COMMIT: "on" } });
    });

    it("writes the flow settings but « Branche cible »", async () => {
      // Arrange
      const env = { SELO_QUESTIONS: "business", SELO_COMMITS: "auto", SELO_COMMIT_MESSAGE: "short", SELO_WORKTREE: "always", SELO_REVIEW: "always", SELO_CODE_REVIEW: "open", SELO_MERGE: "auto", SELO_REFLECTION: "propose" } as const;

      // Act
      const res = await save(env);

      // Assert
      expect(res.status).toBe(200);
      expect(settingsSchema.parse(res.body).values).toMatchObject(env);
      expect(fileJson()).toEqual({ env });
    });

    it("writes the questions level unforeseen", async () => {
      // Act
      const res = await save({ SELO_QUESTIONS: "unforeseen" });

      // Assert
      expect(res.status).toBe(200);
      expect(fileJson()).toEqual({ env: { SELO_QUESTIONS: "unforeseen" } });
    });

    it("converts the old keys even when they already stand for the change", async () => {
      // Arrange
      const content = '{"env":{"SELO_COMMIT":"auto"}}';
      ctx.settings.write(content);

      // Act
      const res = await save({ SELO_COMMITS: "auto" });

      // Assert
      expect(res.status).toBe(200);
      expect(fileJson()).toEqual({ env: { SELO_COMMITS: "auto" } });
    });

    it("drops the old keys on the first write, the approvals and questions they stood for written", async () => {
      // Arrange
      ctx.settings.write(JSON.stringify({ env: { A: "1", SELO_COMMIT: "auto", SELO_PILOT: "auto" } }));

      // Act
      const res = await save({ SELO_ROUTING: "on" });

      // Assert
      expect(res.status).toBe(200);
      expect(fileJson()).toEqual({ env: { A: "1", SELO_QUESTIONS: "none", SELO_COMMITS: "auto", SELO_ROUTING: "on" } });
    });

    // `settings` BR-33.
    it.each([
      ["manual", {}],
      ["supervised", { SELO_COMMITS: "auto" }],
      // `settings` BR-35: never SELO_MERGE auto, so that a save never makes Selo Ops land.
      ["auto", { SELO_COMMITS: "auto" }],
    ])("converts SELO_MODE %s on the first write, its non-default values written", async (mode, written) => {
      // Arrange
      ctx.settings.write(JSON.stringify({ env: { A: "1", SELO_MODE: mode } }));

      // Act
      const res = await save({ SELO_ROUTING: "on" });

      // Assert
      expect(res.status).toBe(200);
      expect(fileJson()).toEqual({ env: { A: "1", ...written, SELO_ROUTING: "on" } });
    });

    it("brings approvals the old keys stood for back to their defaults", async () => {
      // Arrange
      ctx.settings.write(JSON.stringify({ env: { SELO_COMMIT: "auto", SELO_LAND: "auto" } }));

      // Act
      const res = await save({ SELO_COMMITS: null, SELO_MERGE: null });

      // Assert
      expect(res.status).toBe(200);
      expect(settingsSchema.parse(res.body).values).toMatchObject({ SELO_COMMITS: null, SELO_MERGE: null, SELO_QUESTIONS: null });
      expect(fileJson()).toEqual({ env: {} });
    });

    it("keeps the new keys over the old ones when both are there", async () => {
      // Arrange
      ctx.settings.write(JSON.stringify({ env: { SELO_COMMITS: "ask", SELO_MODE: "auto", SELO_LAND: "auto", SELO_PILOT: "auto" } }));

      // Act
      await save({ SELO_QUESTIONS: "business" });

      // Assert
      expect(fileJson()).toEqual({ env: { SELO_COMMITS: "ask", SELO_QUESTIONS: "business" } });
    });

    it("keeps a role pinned to its preset's model", async () => {
      // Act
      await save({ SELO_MODEL_PLANNER: "opus" });

      // Assert
      expect(fileJson()).toEqual({ env: { SELO_MODEL_PLANNER: "opus" } });
    });

    it.each(["PLANNER", "IMPLEMENTER", "REVIEWER", "RUNNER", "EXPLORER"])("writes the effort of the role %s, then removes its key back to « Selon Claude Code »", async (role) => {
      // Arrange
      const key = `SELO_EFFORT_${role}`;
      const env = { A: "1", [`SELO_MODEL_${role}`]: "fable" };
      ctx.settings.write(JSON.stringify({ env }));

      // Act
      const saved = await save({ [key]: "xhigh" });
      const written = fileJson();
      const cleared = await save({ [key]: null });

      // Assert
      expect(saved.status).toBe(200);
      expect(settingsSchema.parse(saved.body).values).toMatchObject({ [key]: "xhigh" });
      expect(written).toEqual({ env: { ...env, [key]: "xhigh" } });
      expect(cleared.status).toBe(200);
      expect(fileJson()).toEqual({ env });
    });

    it("leaves an unknown effort when another role's is changed", async () => {
      // Arrange
      ctx.settings.write(JSON.stringify({ env: { SELO_EFFORT_RUNNER: "turbo" } }));

      // Act
      await save({ SELO_EFFORT_PLANNER: "max" });

      // Assert
      expect(fileJson()).toEqual({ env: { SELO_EFFORT_RUNNER: "turbo", SELO_EFFORT_PLANNER: "max" } });
    });

    it("leaves an unknown value when its setting is not changed", async () => {
      // Arrange
      ctx.settings.write(JSON.stringify({ env: { SELO_MODELS: "turbo", SELO_MODEL_EXPLORER: "gpt" } }));

      // Act
      await save({ SELO_COMMITS: "auto" });

      // Assert
      expect(fileJson()).toEqual({ env: { SELO_MODELS: "turbo", SELO_MODEL_EXPLORER: "gpt", SELO_COMMITS: "auto" } });
    });

    it("keeps a key written to the file after it was read", async () => {
      // Arrange
      ctx.settings.write(JSON.stringify({ env: {} }));
      await read();
      ctx.settings.write(JSON.stringify({ theme: "dark", env: { SELO_MERGE: "auto" } }));

      // Act
      await save({ SELO_ROUTING: "on" });

      // Assert
      expect(fileJson()).toEqual({ theme: "dark", env: { SELO_MERGE: "auto", SELO_ROUTING: "on" } });
    });

    it("returns 409 and writes nothing when the file is unreadable", async () => {
      // Arrange
      ctx.settings.write("{ broken");

      // Act
      const res = await save({ SELO_ROUTING: "on" });

      // Assert
      expect(res.status).toBe(409);
      expect((res.body as ProblemDetails).code).toBe("settings_unreadable");
      expect(ctx.settings.read()).toBe("{ broken");
    });

    it.each([
      ["whose root is not an object", "[]"],
      ["whose env is not an object", '{"env":[]}'],
    ])("returns 409 and writes nothing for a file %s", async (_case, content) => {
      // Arrange
      ctx.settings.write(content);

      // Act
      const res = await save({ SELO_ROUTING: "on" });

      // Assert
      expect(res.status).toBe(409);
      expect(ctx.settings.read()).toBe(content);
    });

    it("writes nothing when the file already holds the changes", async () => {
      // Arrange
      const content = '{"env":{"SELO_ROUTING":"on"},  "model":"opus"}';
      ctx.settings.write(content);

      // Act
      const res = await save({ SELO_ROUTING: "on", SELO_MERGE: null });

      // Assert
      expect(res.status).toBe(200);
      expect(ctx.settings.read()).toBe(content);
    });

    it("writes the file back without its BOM", async () => {
      // Arrange
      ctx.settings.write('\uFEFF{"env":{}}');

      // Act
      await save({ SELO_COMMITS: "auto" });

      // Assert
      expect(ctx.settings.read()?.startsWith("{")).toBe(true);
    });

    it("returns 500 with the OS error when the file cannot be read", async () => {
      // Arrange
      mkdirSync(ctx.settings.file);

      // Act
      const res = await save({ SELO_COMMITS: "auto" });
      rmSync(ctx.settings.file, { recursive: true });

      // Assert
      expect(res.status).toBe(500);
      expect((res.body as ProblemDetails).code).toBe("settings_read_failed");
    });

    it.each([
      ["an unknown key", { SELO_OTHER: "x" }],
      ["a model not offered", { SELO_MODEL_RUNNER: "gpt" }],
      ["an effort outside the five levels", { SELO_EFFORT_PLANNER: "turbo" }],
      ["an unknown preset", { SELO_MODELS: "turbo" }],
      ["a default value", { SELO_MODELS: "standard" }],
      ["routing set to off", { SELO_ROUTING: "off" }],
      ["single commit set to off", { SELO_SINGLE_COMMIT: "off" }],
      ["questions set to all", { SELO_QUESTIONS: "all" }],
      ["SELO_MODE, read but no longer written", { SELO_MODE: "auto" }],
      ["commits set to ask", { SELO_COMMITS: "ask" }],
      ["merge set to ask", { SELO_MERGE: "ask" }],
      ["worktree set to never", { SELO_WORKTREE: "never" }],
      ["review set to useful", { SELO_REVIEW: "useful" }],
      ["code review set to its default", { SELO_CODE_REVIEW: "useful" }],
      ["reflection set to notes", { SELO_REFLECTION: "notes" }],
      ["the commit message set to detailed", { SELO_COMMIT_MESSAGE: "detailed" }],
      ["an unknown commit message", { SELO_COMMIT_MESSAGE: "long" }],
      ["the target branch, a project's alone", { SELO_TARGET: "develop" }],
      ["an unknown merge", { SELO_MERGE: "turbo" }],
      ["the old commit key", { SELO_COMMIT: "auto" }],
    ])("returns 400 and writes nothing for %s", async (_case, body) => {
      // Arrange
      ctx.settings.write('{"env":{}}');

      // Act
      const res = await save(body);

      // Assert
      expect(res.status).toBe(400);
      expect(ctx.settings.read()).toBe('{"env":{}}');
    });
  });

  // `settings` BR-38: a key of the file's root, not of `env`.
  describe("outputStyle", () => {
    it.each([
      ["a missing key", {}, null],
      ["a null key as absent", { outputStyle: null }, null],
      ["a style Selo Ops offers", { outputStyle: "Concise" }, "Concise"],
      ["a custom style, as is", { outputStyle: "Diagrams first" }, "Diagrams first"],
      ["an empty value", { outputStyle: "" }, ""],
      ["a value of another type, as JSON", { outputStyle: 5 }, "5"],
    ])("reads %s", async (_case, root, outputStyle) => {
      // Arrange
      ctx.settings.write(JSON.stringify(root));

      // Act
      const settings = await read();

      // Assert
      expect(settings.outputStyle).toBe(outputStyle);
    });

    it("reads a missing and an unreadable file as no style", async () => {
      // Act
      const missing = await read();
      ctx.settings.write("{ broken");
      const unreadable = await read();

      // Assert
      expect(missing.outputStyle).toBeNull();
      expect(unreadable.outputStyle).toBeNull();
    });

    it.each(["Concise", "Explanatory"])("writes %s at the root of a missing file, no env added", async (outputStyle) => {
      // Act
      const res = await save({ outputStyle });

      // Assert
      expect(res.status).toBe(200);
      expect(settingsSchema.parse(res.body).outputStyle).toBe(outputStyle);
      expect(fileJson()).toEqual({ outputStyle });
    });

    it("replaces the style in its place, every other key kept", async () => {
      // Arrange
      ctx.settings.write(JSON.stringify({ model: "opus", outputStyle: "Diagrams first", env: { A: "1" }, theme: "dark" }));

      // Act
      await save({ outputStyle: "Concise" });

      // Assert
      expect(fileJson()).toEqual({ model: "opus", outputStyle: "Concise", env: { A: "1" }, theme: "dark" });
      expect(Object.keys(fileJson())).toEqual(["model", "outputStyle", "env", "theme"]);
    });

    it("removes the key when set back to the default", async () => {
      // Arrange
      ctx.settings.write(JSON.stringify({ outputStyle: "Concise", theme: "dark" }));

      // Act
      const res = await save({ outputStyle: null });

      // Assert
      expect(settingsSchema.parse(res.body).outputStyle).toBeNull();
      expect(fileJson()).toEqual({ theme: "dark" });
    });

    it("removes a null key when set to the default", async () => {
      // Arrange
      ctx.settings.write('{"outputStyle":null,"theme":"dark"}');

      // Act
      await save({ outputStyle: null });

      // Assert
      expect(fileJson()).toEqual({ theme: "dark" });
    });

    it("keeps a style Selo Ops does not know when another setting is saved", async () => {
      // Arrange
      ctx.settings.write(JSON.stringify({ outputStyle: "Diagrams first" }));

      // Act
      const res = await save({ SELO_ROUTING: "on" });

      // Assert
      expect(settingsSchema.parse(res.body).outputStyle).toBe("Diagrams first");
      expect(fileJson()).toEqual({ outputStyle: "Diagrams first", env: { SELO_ROUTING: "on" } });
    });

    it("is written with a key of env in one save", async () => {
      // Act
      await save({ outputStyle: "Concise", SELO_ROUTING: "on" });

      // Assert
      expect(fileJson()).toEqual({ outputStyle: "Concise", env: { SELO_ROUTING: "on" } });
    });

    it.each([
      ["the style it already holds", '{"outputStyle":"Concise",  "x":1}', "Concise"],
      ["no style, already absent", '{"x":1,  "y":2}', null],
    ])("writes nothing for %s", async (_case, content, outputStyle) => {
      // Arrange
      ctx.settings.write(content);

      // Act
      const res = await save({ outputStyle });

      // Assert
      expect(res.status).toBe(200);
      expect(ctx.settings.read()).toBe(content);
    });

    it("converts the old keys on its save, the first that writes the file (settings BR-09)", async () => {
      // Arrange
      ctx.settings.write(JSON.stringify({ env: { SELO_PILOT: "auto" } }));

      // Act
      await save({ outputStyle: "Concise" });

      // Assert
      expect(fileJson()).toEqual({ env: { SELO_QUESTIONS: "none" }, outputStyle: "Concise" });
    });

    it.each(["{ broken", "[]", '{"env":[]}'])("returns 409 and writes nothing when the file is unreadable: %s", async (content) => {
      // Arrange
      ctx.settings.write(content);

      // Act
      const res = await save({ outputStyle: "Concise" });

      // Assert
      expect(res.status).toBe(409);
      expect((res.body as ProblemDetails).code).toBe("settings_unreadable");
      expect(ctx.settings.read()).toBe(content);
    });

    it.each(["default", "concise", "Learning", "", 5])("returns 400 and writes nothing for %s", async (outputStyle) => {
      // Act
      const res = await save({ outputStyle });

      // Assert
      expect(res.status).toBe(400);
      expect(ctx.settings.read()).toBeNull();
    });
  });

  // `settings` BR-05: Selo Ops' own settings, in its database, never in the file.
  describe("seloOps.cliLaunch", () => {
    it("is off by default", async () => {
      // Act
      const settings = await read();

      // Assert
      expect(settings.seloOps).toEqual({ cliLaunch: false, bugMonitor: false, phone: false, whisperProgram: null, whisperModel: null, sessionModel: "opus", orchestratorModel: "default", switchShortcut: null, dashboardShortcut: null, ticketModel: "haiku", autoCleanup: true, sounds: DEFAULT_SOUNDS, editor: DEFAULT_EDITOR, archivedDays: 3, quotaThreshold: 90, vault: null });
    });

    // `settings` BR-36: « Éditeur de code ».
    it("reads « Éditeur de code » at its defaults while never set", async () => {
      // Act / Assert
      expect((await read()).seloOps.editor).toEqual({ theme: "selo-ops", fontSize: 13, tabSize: "project", isWordWrap: false, hasMinimap: true, diff: "side-by-side", keys: "vscode", isFormatOnValidate: true });
    });

    it("saves « Éditeur de code » whole in Selo Ops' data and reads it back, the file left untouched", async () => {
      // Arrange
      ctx.settings.write('{"env":{}}');
      const editor = { theme: "monokai" as const, fontSize: 20, tabSize: 4 as const, isWordWrap: true, hasMinimap: false, diff: "inline" as const, keys: "vim" as const, isFormatOnValidate: false };

      // Act
      const res = await save({ seloOps: { editor } });

      // Assert
      expect(res.status).toBe(200);
      expect((await read()).seloOps.editor).toEqual(editor);
      expect(ctx.settings.read()).toBe('{"env":{}}');
    });

    it.each([
      ["a text size under 11", { fontSize: 10 }],
      ["a text size over 20", { fontSize: 21 }],
      ["a tab of 3", { tabSize: 3 }],
      ["an unknown theme", { theme: "solarized" }],
      ["an unknown key", { font: "Fira" }],
    ])("refuses « Éditeur de code » with %s, nothing written", async (_case, change) => {
      // Act
      const res = await save({ seloOps: { editor: { ...DEFAULT_EDITOR, ...change } } });

      // Assert
      expect(res.status).toBe(400);
      expect((await read()).seloOps.editor).toEqual(DEFAULT_EDITOR);
    });

    it("reads a kept value that no longer reads as one of « Éditeur de code »'s as its own default, the others kept", async () => {
      // Arrange
      await ctx.db.insert(appSettings).values({ key: "editor", value: { ...DEFAULT_EDITOR, theme: "retired-theme", fontSize: 16 } });

      // Act / Assert
      expect((await read()).seloOps.editor).toEqual({ ...DEFAULT_EDITOR, fontSize: 16 });
    });

    // `settings` BR-18: « Archivées récentes ».
    it("saves « Archivées récentes » in whole days from 0 to 365 and refuses any other", async () => {
      // Act
      const saved = await save({ seloOps: { archivedDays: 10 } });
      const refused = await Promise.all([-1, 366, 1.5].map((archivedDays) => save({ seloOps: { archivedDays } })));

      // Assert
      expect(settingsSchema.parse(saved.body).seloOps.archivedDays).toBe(10);
      expect(refused.map((r) => r.status)).toEqual([400, 400, 400]);
      expect((await read()).seloOps.archivedDays).toBe(10);
    });

    // `settings` BR-19: « Seuil de quota ».
    it("saves « Seuil de quota » in whole percents from 1 to 100 and refuses any other", async () => {
      // Act
      const saved = await save({ seloOps: { quotaThreshold: 75 } });
      const refused = await Promise.all([0, 101, 80.5].map((quotaThreshold) => save({ seloOps: { quotaThreshold } })));

      // Assert
      expect(settingsSchema.parse(saved.body).seloOps.quotaThreshold).toBe(75);
      expect(refused.map((r) => r.status)).toEqual([400, 400, 400]);
      expect((await read()).seloOps.quotaThreshold).toBe(75);
    });

    // `settings` BR-17: « Sons ».
    it("saves « Sons » whole in Selo Ops' data and reads it back, the file left untouched", async () => {
      // Arrange
      ctx.settings.write('{"env":{}}');
      const sounds = { ...DEFAULT_SOUNDS, volume: 30, quiet: true, review: { on: false, sound: "bell" as const } };

      // Act
      const res = await save({ seloOps: { sounds } });

      // Assert
      expect(res.status).toBe(200);
      expect(settingsSchema.parse(res.body).seloOps.sounds).toEqual(sounds);
      expect((await read()).seloOps.sounds).toEqual(sounds);
      expect(ctx.settings.read()).toBe('{"env":{}}');
    });

    it("refuses « Sons » with an unknown sound or a volume above 100 with 400", async () => {
      // Act
      const unknown = await save({ seloOps: { sounds: { ...DEFAULT_SOUNDS, waiting: { on: true, sound: "siren" } } } });
      const loud = await save({ seloOps: { sounds: { ...DEFAULT_SOUNDS, volume: 101 } } });

      // Assert
      expect(unknown.status).toBe(400);
      expect(loud.status).toBe(400);
      expect((await read()).seloOps.sounds).toEqual(DEFAULT_SOUNDS);
    });

    // `settings` BR-15 retired, ticket #233: « Forcer pilot en fastlane » is gone.
    it("refuses forceFastlane, a setting no longer kept", async () => {
      // Act
      const res = await save({ seloOps: { forceFastlane: true } });

      // Assert
      expect(res.status).toBe(400);
    });

    // `settings` BR-20: « Nettoyer les worktrees mergés automatiquement ».
    it("reads « Nettoyer les worktrees mergés automatiquement » on while never set, and saves it off then on in Selo Ops' data", async () => {
      // Arrange
      ctx.settings.write('{"env":{}}');

      // Act
      const initial = await read();
      const off = await save({ seloOps: { autoCleanup: false } });
      const on = await save({ seloOps: { autoCleanup: true } });

      // Assert
      expect(initial.seloOps.autoCleanup).toBe(true);
      expect(settingsSchema.parse(off.body).seloOps.autoCleanup).toBe(false);
      expect(settingsSchema.parse(on.body).seloOps.autoCleanup).toBe(true);
      expect(ctx.settings.read()).toBe('{"env":{}}');
    });

    // `settings` BR-14: « Modèle de saisie ».
    it("saves « Modèle de saisie » in Selo Ops' data, and refuses a model other than haiku or sonnet with 400", async () => {
      // Act
      const saved = await save({ seloOps: { ticketModel: "sonnet" } });
      const refused = await save({ seloOps: { ticketModel: "opus" } });

      // Assert
      expect(settingsSchema.parse(saved.body).seloOps.ticketModel).toBe("sonnet");
      expect(refused.status).toBe(400);
      expect((await read()).seloOps.ticketModel).toBe("sonnet");
    });

    it("is saved in Selo Ops' data and read back, the file left untouched", async () => {
      // Arrange
      ctx.settings.write('{"env":{}}');

      // Act
      const res = await save({ seloOps: { cliLaunch: true } });

      // Assert
      expect(res.status).toBe(200);
      expect(settingsSchema.parse(res.body).seloOps.cliLaunch).toBe(true);
      expect((await read()).seloOps.cliLaunch).toBe(true);
      expect(ctx.settings.read()).toBe('{"env":{}}');
    });

    it("is turned off again", async () => {
      // Arrange
      await save({ seloOps: { cliLaunch: true } });

      // Act
      await save({ seloOps: { cliLaunch: false } });

      // Assert
      expect((await read()).seloOps.cliLaunch).toBe(false);
    });

    it("is saved beside an unreadable file", async () => {
      // Arrange
      ctx.settings.write("{ broken");

      // Act
      const res = await save({ seloOps: { cliLaunch: true } });

      // Assert
      expect(res.status).toBe(200);
      expect(settingsSchema.parse(res.body)).toMatchObject({ state: "unreadable", seloOps: { cliLaunch: true } });
      expect(ctx.settings.read()).toBe("{ broken");
    });

    it("is not saved when the SELO_ keys saved with it are refused", async () => {
      // Arrange
      ctx.settings.write("{ broken");

      // Act
      const res = await save({ SELO_ROUTING: "on", seloOps: { cliLaunch: true } });

      // Assert
      expect(res.status).toBe(409);
      expect((await read()).seloOps.cliLaunch).toBe(false);
    });

    it("returns 400 for an unknown key of seloOps", async () => {
      // Act
      const res = await save({ seloOps: { other: true } });

      // Assert
      expect(res.status).toBe(400);
    });
  });

  // `bug-monitor` BR-02, `settings` BR-05: « Moniteur de bugs », off by default, in Selo Ops' database.
  describe("seloOps.bugMonitor", () => {
    it("is saved, read back and turned off again, the file left untouched", async () => {
      // Arrange
      ctx.settings.write('{"env":{}}');

      // Act
      const on = await save({ seloOps: { cliLaunch: true, bugMonitor: true } });
      const readOn = await read();
      await save({ seloOps: { bugMonitor: false } });

      // Assert
      expect(on.status).toBe(200);
      expect(settingsSchema.parse(on.body).seloOps).toMatchObject({ cliLaunch: true, bugMonitor: true });
      expect(readOn.seloOps.bugMonitor).toBe(true);
      expect((await read()).seloOps).toMatchObject({ cliLaunch: true, bugMonitor: false });
      expect(ctx.settings.read()).toBe('{"env":{}}');
    });

    it("is saved beside an unreadable file", async () => {
      // Arrange
      ctx.settings.write("{ broken");

      // Act
      const res = await save({ seloOps: { bugMonitor: true } });

      // Assert
      expect(res.status).toBe(200);
      expect(settingsSchema.parse(res.body)).toMatchObject({ state: "unreadable", seloOps: { bugMonitor: true } });
    });
  });

  // `settings` BR-05: the « Vérificateur » worker is gone, its switch and its data with it.
  describe("the worker removed", () => {
    const stored = async (key: string) => (await ctx.db.select().from(appSettings).where(eq(appSettings.key, key)))[0]?.value;

    it("refuses the worker switch of before", async () => {
      // Act
      const res = await save({ seloOps: { workerCheck: true } });

      // Assert
      expect(res.status).toBe(400);
    });

    it("leaves no worker row nor worker runs table once migrated", async () => {
      // Arrange
      await ctx.db.insert(appSettings).values([{ key: "worker", value: { sessionId: null, events: [] } }, { key: "workerCheck", value: true }]);
      const migrations = fileURLToPath(new URL("../../drizzle/", import.meta.url));
      const file = readdirSync(migrations).find((f) => f.endsWith("_drop_worker_settings.sql"));

      // Act
      await ctx.db.execute(sql.raw(readFileSync(join(migrations, file ?? "missing.sql"), "utf8")));

      // Assert
      expect(await stored("worker")).toBeUndefined();
      expect(await stored("workerCheck")).toBeUndefined();
      const tables = await ctx.db.execute(sql`SELECT 1 FROM information_schema.tables WHERE table_name = 'worker_runs'`);
      expect(tables.rows).toHaveLength(0);
    });
  });

  // `settings` BR-07: the program and the model of « Dictée », full paths of existing files, in Selo Ops' database.
  describe("seloOps.whisperProgram and seloOps.whisperModel", () => {
    const dir = mkdtempSync(join(tmpdir(), "selo-whisper-"));
    const program = join(dir, "whisper-cli.exe");
    const model = join(dir, "ggml-custom.bin");
    writeFileSync(program, "");
    writeFileSync(model, "");
    const stored = async (key: string) => (await ctx.db.select().from(appSettings).where(eq(appSettings.key, key)))[0]?.value;

    it("are saved trimmed and returned by GET, the file left untouched", async () => {
      // Arrange
      ctx.settings.write('{"env":{}}');

      // Act
      const res = await save({ seloOps: { whisperProgram: `  ${program}  `, whisperModel: model } });

      // Assert
      expect(res.status).toBe(200);
      expect(settingsSchema.parse(res.body).seloOps).toMatchObject({ whisperProgram: program, whisperModel: model });
      expect((await read()).seloOps).toMatchObject({ whisperProgram: program, whisperModel: model });
      expect([await stored("whisperProgram"), await stored("whisperModel")]).toEqual([program, model]);
      expect(ctx.settings.read()).toBe('{"env":{}}');
    });

    it("are removed by null, one at a time", async () => {
      // Arrange
      await save({ seloOps: { whisperProgram: program, whisperModel: model } });

      // Act
      const res = await save({ seloOps: { whisperModel: null } });

      // Assert
      expect(res.status).toBe(200);
      expect((await read()).seloOps).toMatchObject({ whisperProgram: program, whisperModel: null });
      expect(await stored("whisperModel")).toBeUndefined();
    });

    it("returns 400 naming a path to no file, nothing saved, not even the file's keys", async () => {
      // Arrange
      ctx.settings.write('{"env":{}}');
      const gone = join(dir, "missing.bin");

      // Act
      const res = await save({ SELO_COMMITS: "auto", seloOps: { whisperProgram: program, whisperModel: gone } });

      // Assert
      expect(res.status).toBe(400);
      expect((res.body as ProblemDetails).errors).toEqual({ "body.seloOps.whisperModel": [`File not found: ${gone}`] });
      expect((await read()).seloOps).toMatchObject({ whisperProgram: null, whisperModel: null });
      expect(ctx.settings.read()).toBe('{"env":{}}');
    });

    it.each([
      ["relative", "whisper-cli.exe"],
      ["a folder", dir],
      ["blank", "   "],
      ["over 500 characters", join(dir, "k".repeat(501))],
      ["not a string", 42],
    ])("returns 400 for a path %s", async (_case, whisperProgram) => {
      // Act
      const res = await save({ seloOps: { whisperProgram } });

      // Assert
      expect(res.status).toBe(400);
      expect(Object.keys((res.body as ProblemDetails).errors ?? {})).toEqual(["body.seloOps.whisperProgram"]);
      expect((await read()).seloOps.whisperProgram).toBeNull();
    });

    it("refuses the OpenAI key of before", async () => {
      // Act
      const res = await save({ seloOps: { openaiKey: "sk-test-key" } });

      // Assert
      expect(res.status).toBe(400);
    });

    it("leaves no OpenAI key once migrated", async () => {
      // Arrange
      await ctx.db.insert(appSettings).values({ key: "openaiKey", value: "sk-old-key" });
      const migrations = fileURLToPath(new URL("../../drizzle/", import.meta.url));
      const file = readdirSync(migrations).find((f) => f.endsWith("_drop_openai_key.sql"));

      // Act
      await ctx.db.execute(sql.raw(readFileSync(join(migrations, file ?? "missing.sql"), "utf8")));

      // Assert
      expect(await stored("openaiKey")).toBeUndefined();
    });
  });

  // `settings` BR-13: the combination that swaps the Dashboard Projet and the session, in Selo Ops' database.
  describe("seloOps.switchShortcut", () => {
    const stored = async () => (await ctx.db.select().from(appSettings).where(eq(appSettings.key, "switchShortcut")))[0]?.value;

    it("is saved, read back and removed by null, the file left untouched", async () => {
      // Arrange
      ctx.settings.write('{"env":{}}');

      // Act
      const saved = await save({ seloOps: { switchShortcut: "Alt+Shift+S" } });
      const shown = await read();
      const removed = await save({ seloOps: { switchShortcut: null } });

      // Assert
      expect(saved.status).toBe(200);
      expect(shown.seloOps.switchShortcut).toBe("Alt+Shift+S");
      expect(removed.status).toBe(200);
      expect((await read()).seloOps.switchShortcut).toBeNull();
      expect(await stored()).toBeUndefined();
      expect(ctx.settings.read()).toBe('{"env":{}}');
    });

    it.each(["Tab", "Shift+Tab", "Ctrl+Z", "Alt+/", "Ctrl+Escape", "Ctrl+Enter", "Ctrl+Control", "Ctrl+", "Shift+Ctrl+S", "Ctrl+Tab", "Ctrl+z"])("refuses %s, nothing saved", async (combo) => {
      // Act
      const res = await save({ seloOps: { switchShortcut: combo } });

      // Assert
      expect(res.status).toBe(400);
      expect(await stored()).toBeUndefined();
    });
  });

  // `settings` BR-16: the combination that opens the last Dashboard Projet, in Selo Ops' database.
  describe("seloOps.dashboardShortcut", () => {
    const stored = async () => (await ctx.db.select().from(appSettings).where(eq(appSettings.key, "dashboardShortcut")))[0]?.value;

    it("is saved, read back and removed by null, the file left untouched", async () => {
      // Arrange
      ctx.settings.write('{"env":{}}');

      // Act
      const saved = await save({ seloOps: { dashboardShortcut: "Alt+D" } });
      const shown = await read();
      const removed = await save({ seloOps: { dashboardShortcut: null } });

      // Assert
      expect(saved.status).toBe(200);
      expect(shown.seloOps.dashboardShortcut).toBe("Alt+D");
      expect(shown.seloOps.switchShortcut).toBeNull();
      expect(removed.status).toBe(200);
      expect((await read()).seloOps.dashboardShortcut).toBeNull();
      expect(await stored()).toBeUndefined();
      expect(ctx.settings.read()).toBe('{"env":{}}');
    });

    it.each(["D", "Shift+D", "Ctrl+Z", "Ctrl+Enter", "Ctrl+D", "Ctrl+d"])("refuses %s, nothing saved", async (combo) => {
      // Act
      const res = await save({ seloOps: { dashboardShortcut: combo } });

      // Assert
      expect(res.status).toBe(400);
      expect(await stored()).toBeUndefined();
    });

    it("accepts Ctrl+Tab, the swap's default", async () => {
      // Act
      const res = await save({ seloOps: { dashboardShortcut: "Ctrl+Tab" } });

      // Assert
      expect(res.status).toBe(200);
      expect(await stored()).toBe("Ctrl+Tab");
    });
  });

  // `session` BR-32, `settings` BR-06: the phone mode in `remote.json` of the export's folder, always with the hook's longest wait.
  describe("seloOps.phone", () => {
    it("reads the phone mode from remote.json, with no delay", async () => {
      // Arrange
      ctx.seed.remote(JSON.stringify({ schemaVersion: 1, phone: true, at: "2026-01-01T00:00:00.000Z", waitSeconds: 180 }));

      // Act
      const { seloOps } = await read();

      // Assert
      expect(seloOps.phone).toBe(true);
      expect(seloOps).not.toHaveProperty("waitSeconds");
    });

    it("writes the phone mode off with the wait of 86370 s, over a delay saved before", async () => {
      // Arrange
      ctx.seed.remote(JSON.stringify({ schemaVersion: 1, phone: true, at: "2026-01-01T00:00:00.000Z", waitSeconds: 60 }));
      ctx.clock.set("2026-11-17T10:00:00.000Z");

      // Act
      const res = await save({ seloOps: { phone: false } });

      // Assert
      expect(res.status).toBe(200);
      expect(ctx.written.remote()).toEqual({ schemaVersion: 1, phone: false, at: "2026-11-17T10:00:00.000Z", waitSeconds: 86370 });
      expect(ctx.written.names()).toEqual(["remote.json"]);
      expect((await read()).seloOps.phone).toBe(false);
    });

    it("creates remote.json, the folder created, when it is absent", async () => {
      // Arrange
      ctx.clock.set("2026-11-17T10:00:00.000Z");

      // Act
      const res = await save({ seloOps: { phone: true } });

      // Assert
      expect(res.status).toBe(200);
      expect(ctx.written.remote()).toEqual({ schemaVersion: 1, phone: true, at: "2026-11-17T10:00:00.000Z", waitSeconds: 86370 });
    });

    it("returns 400 for a delay and writes nothing", async () => {
      // Arrange
      ctx.settings.write('{"env":{}}');

      // Act
      const res = await save({ SELO_ROUTING: "on", seloOps: { cliLaunch: true, waitSeconds: 180 } });

      // Assert
      expect(res.status).toBe(400);
      expect(ctx.written.remote()).toBeNull();
      expect(ctx.settings.read()).toBe('{"env":{}}');
      expect((await read()).seloOps.cliLaunch).toBe(false);
    });

    it("rewrites an unreadable remote.json with the phone mode saved", async () => {
      // Arrange
      ctx.seed.remote("{ not json");
      ctx.clock.set("2026-11-17T10:00:00.000Z");

      // Act
      const res = await save({ seloOps: { phone: true } });

      // Assert
      expect(res.status).toBe(200);
      expect(ctx.written.remote()).toEqual({ schemaVersion: 1, phone: true, at: "2026-11-17T10:00:00.000Z", waitSeconds: 86370 });
    });

    it("saves it beside an unreadable settings file", async () => {
      // Arrange
      ctx.settings.write("{ broken");

      // Act
      const res = await save({ seloOps: { phone: false } });

      // Assert
      expect(res.status).toBe(200);
      expect(settingsSchema.parse(res.body)).toMatchObject({ state: "unreadable", seloOps: { phone: false } });
      expect(ctx.written.remote()).toMatchObject({ phone: false, waitSeconds: 86370 });
      expect(ctx.settings.read()).toBe("{ broken");
    });

    it("writes nothing when the SELO_ keys saved with it are refused", async () => {
      // Arrange
      ctx.settings.write("{ broken");

      // Act
      const res = await save({ SELO_ROUTING: "on", seloOps: { phone: false } });

      // Assert
      expect(res.status).toBe(409);
      expect(ctx.written.remote()).toBeNull();
    });
  });
});
