import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ExportRun, ExportStepByStep, ExportStepFile } from "../../src/features/sessions/sessions.export.js";
import { createSessionLinkRepository } from "../../src/features/sessions/sessions.repository.js";
import { STEP_FILE_MAX, sessionsListSchema, stepFileSchema, type SessionRow as Session } from "../../src/features/sessions/sessions.schema.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildProjectFile, buildRun, buildSessionFile } from "../factories.js";
import { createTestContext } from "../setup.js";

// `session` BR-96 to BR-100: a step-by-step session's plan and steps read from the export, and the person's word sent as
// replies (a fake launcher here: the replies are recorded resumes, never `claude`).

const ID = "4f5a6b7c-8d9e-4f0a-8b1c-2d3e4f5a6b7c";
const TEST = "api/test/todo.routes.test.ts";
const CODE = "api/src/todo.ts";
const slash = (path: string) => path.replace(/\\/g, "/");
const sha = (text: string) => createHash("sha256").update(text).digest("hex");

const planFile = (n: number, path: string, overrides: Partial<ExportStepFile> = {}): ExportStepFile => ({
  n, path, component: "api", test: path.includes("/test/"), kind: "new", line: `File ${String(n)}`, state: "upcoming", feedbacks: 0, edited: false, added: false, ...overrides,
});
const mark = (step: ExportStepByStep["step"], overrides: Partial<ExportStepByStep["plan"]> = {}): ExportStepByStep => ({
  step,
  file: "C:/code/.git/selo/steps/todo.json",
  plan: {
    lane: "fastlane",
    stage: null,
    files: [planFile(1, TEST, { state: step === "plan" ? "upcoming" : "current" }), planFile(2, CODE, { kind: "changed" })],
    reused: [{ path: "api/src/db/schema.ts", line: "read, unchanged" }],
    current: step === "file" ? 1 : null,
    version: 1,
    change: null,
    ...overrides,
  },
  at: "2026-12-19T10:00:00.000Z",
});

describe("step-by-step sessions", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let root: string;

  beforeAll(async () => {
    ctx = await createTestContext({ replyStopPoll: { intervalMs: 10, attempts: 5 } });
  });

  beforeEach(async () => {
    await ctx.reset();
    root = slash(ctx.code.folder("todo-app"));
    ctx.seed.project(buildProjectFile({ root }));
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
  });

  // A CLI session of the export whose current run ended on `step`; `runs` before it when given.
  const session = async (phase: ExportRun["phase"], step: ExportStepByStep | undefined, { runs = [], run = {} }: { runs?: ExportRun[]; run?: Partial<ExportRun> } = {}) => {
    const current = buildRun({ phase, flow: "fastlane", skill: "fastlane", request: "/selo-flow:fastlane add a due date --step-by-step", ...(step === undefined ? {} : { stepByStep: step }), ...run });
    ctx.seed.session(buildSessionFile({ sessionId: ID, root, current, runs: [...runs, current] }));
    await createSessionLinkRepository(ctx.db).saveMany([{ sessionId: ID, origin: "cli", jobId: "bg-4f5a", bridgeSessionId: null, desktopSessionId: null }]);
    return current;
  };
  const write = (path: string, content: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  };
  const one = async (): Promise<Session> => sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body).sessions.find((s) => s.id === ID)!;
  const post = (what: string, body: object) => request(ctx.app).post(`/v1/sessions/${ID}/step/${what}`).send(body);
  const codeOf = (res: request.Response) => (res.body as ProblemDetails).code;
  const prompts = () => ctx.resumes.map((r) => r.prompt);

  describe("GET /v1/sessions", () => {
    it.each([
      ["plan", "plan"],
      ["file", "file"],
      ["change", "change"],
    ] as const)("reads a turn ended on its %s as waiting on it, « à traiter » (`session` BR-97)", async (step, wait) => {
      // Arrange
      await session("turn-ended", mark(step));

      // Act
      const s = await one();

      // Assert
      expect(s.state).toBe("turn-ended");
      expect(s.stepByStep).toMatchObject({ wait, step, lane: "fastlane", version: 1 });
      expect(s.attention).toEqual({ kind: "step", isRead: false });
    });

    it("gives the plan's files, the files reused and the current one", async () => {
      // Arrange
      await session("turn-ended", mark("file"));

      // Act
      const s = await one();

      // Assert
      expect(s.stepByStep?.current).toBe(1);
      expect(s.stepByStep?.files.map((f) => [f.n, f.path, f.isTest, f.kind, f.state])).toEqual([[1, TEST, true, "new", "current"], [2, CODE, false, "changed", "upcoming"]]);
      expect(s.stepByStep?.reused).toEqual([{ path: "api/src/db/schema.ts", line: "read, unchanged" }]);
      expect(s.stepByStep?.change).toBeNull();
    });

    it("reads a plan change with its reason, its files and its new plan", async () => {
      // Arrange
      const change = { before: 2, reason: "A helper is missing", added: ["api/src/date.ts"], removed: [], renamed: [], files: [planFile(1, TEST), planFile(2, "api/src/date.ts", { added: true }), planFile(3, CODE)] };
      await session("turn-ended", mark("change", { current: null, change }));

      // Act
      const s = await one();

      // Assert
      expect(s.stepByStep?.change).toMatchObject({ before: 2, reason: "A helper is missing", added: ["api/src/date.ts"] });
      expect(s.stepByStep?.change?.files.map((f) => [f.n, f.isAdded])).toEqual([[1, false], [2, true], [3, false]]);
    });

    it("waits on nothing while it works, once done, nor once archived", async () => {
      // Arrange / Act
      await session("working", mark("file"));
      const working = await one();
      await session("turn-ended", mark("done", { current: null }));
      const done = await one();
      await session("turn-ended", mark("plan"));
      await request(ctx.app).put(`/v1/sessions/${ID}/archive`).expect(204);
      const archived = await one();

      // Assert
      expect(working.stepByStep?.wait).toBeNull();
      expect(working.attention).toBeNull();
      expect(done.stepByStep).toMatchObject({ wait: null, step: "done" });
      expect(done.attention).toBeNull();
      expect(archived.stepByStep?.wait).toBeNull();
    });

    it("reads no step-by-step on a session that never marked a step", async () => {
      // Arrange
      await session("turn-ended", undefined);

      // Act / Assert
      expect((await one()).stepByStep).toBeNull();
    });

    it("keeps waiting on the last mark through a turn answered aside, the request still the launch's", async () => {
      // Arrange
      const marked = buildRun({ phase: "turn-ended", since: "2026-12-19T09:00:00.000Z", request: "/selo-flow:fastlane add a due date --step-by-step", stepByStep: mark("file") });
      await session("turn-ended", undefined, { runs: [marked], run: { since: "2026-12-19T10:30:00.000Z", request: "Step-by-step: feedback on file 1 (api/test/todo.routes.test.ts): « Plus court »." } });

      // Act
      const s = await one();

      // Assert
      expect(s.stepByStep?.wait).toBe("file");
      expect(s.request).toBe("/selo-flow:fastlane add a due date --step-by-step");
    });

    it("drops a plan file the export cannot read, the run kept", async () => {
      // Arrange
      await session("turn-ended", { step: "plan", file: "x", plan: "not a plan", at: "2026-12-19T10:00:00.000Z" } as unknown as ExportStepByStep);

      // Act / Assert
      expect((await one()).stepByStep).toBeNull();
    });

    it("reads its step read once the person marks the run read (`session` BR-61)", async () => {
      // Arrange
      const run = await session("turn-ended", mark("plan"));

      // Act
      await request(ctx.app).post(`/v1/sessions/${ID}/attention/read`).send({ runId: run.id, stamps: [] }).expect(204);

      // Assert
      expect((await one()).attention).toEqual({ kind: "step", isRead: true });
    });
  });

  describe("GET /v1/sessions/{id}/step/file", () => {
    it("gives the current file as on disk, its hash, and no base for a new file", async () => {
      // Arrange
      write(TEST, "it('works')\n");
      await session("turn-ended", mark("file"));

      // Act
      const res = await request(ctx.app).get(`/v1/sessions/${ID}/step/file`);

      // Assert
      expect(res.status).toBe(200);
      expect(stepFileSchema.parse(res.body)).toEqual({ n: 1, path: TEST, kind: "new", version: 1, content: "it('works')\n", hash: sha("it('works')\n"), base: null, seen: null });
    });

    it("gives a changed file's committed version as its base", async () => {
      // Arrange
      const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
      git("init", "-q", "-b", "main");
      git("config", "user.email", "test@example.com");
      git("config", "user.name", "Test");
      git("config", "commit.gpgsign", "false");
      git("config", "core.autocrlf", "false");
      write(CODE, "export const a = 1;\n");
      git("add", ".");
      git("commit", "-q", "-m", "init");
      write(CODE, "export const a = 2;\n");
      await session("turn-ended", mark("file", { current: 2 }));

      // Act
      const res = await request(ctx.app).get(`/v1/sessions/${ID}/step/file`);

      // Assert
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ n: 2, kind: "changed", content: "export const a = 2;\n", base: "export const a = 1;\n" });
    });

    it("gives the version shown before a feedback as « Depuis ta lecture » (sessions-live FR-226)", async () => {
      // Arrange
      write(TEST, "v1\n");
      await session("turn-ended", mark("file"));
      await request(ctx.app).get(`/v1/sessions/${ID}/step/file`).expect(200);
      write(TEST, "v2\n");
      await session("turn-ended", mark("file", { version: 2 }));

      // Act
      const res = await request(ctx.app).get(`/v1/sessions/${ID}/step/file`);

      // Assert
      expect(res.body).toMatchObject({ version: 2, content: "v2\n", seen: { version: 1, content: "v1\n" } });
    });

    it("refuses a session waiting on no file, and a plan's path out of the folder", async () => {
      // Arrange
      await session("turn-ended", mark("plan"));
      const onPlan = await request(ctx.app).get(`/v1/sessions/${ID}/step/file`);
      await session("turn-ended", mark("file", { files: [planFile(1, "../outside.ts", { state: "current" })] }));

      // Act
      const outside = await request(ctx.app).get(`/v1/sessions/${ID}/step/file`);

      // Assert
      expect([onPlan.status, codeOf(onPlan)]).toEqual([409, "step_not_waiting"]);
      expect([outside.status, codeOf(outside)]).toEqual([409, "step_file_outside"]);
    });
  });

  describe("POST /v1/sessions/{id}/step/validate", () => {
    it("validates the plan with a reply asking for file 1 (`session` BR-97)", async () => {
      // Arrange
      const run = await session("turn-ended", mark("plan"));

      // Act
      const res = await post("validate", { runId: run.id });

      // Assert
      expect(res.status).toBe(204);
      expect(prompts()).toEqual([`Step-by-step: plan validated. Write file 1 (${TEST}) next (file).`]);
    });

    it("validates a plan revised mid-way on its first file not validated (`session` BR-99)", async () => {
      // Arrange
      const files = [planFile(1, TEST, { state: "validated" }), planFile(2, "api/src/task.ts", { added: true }), planFile(3, CODE)];
      const run = await session("turn-ended", mark("plan", { files }));

      // Act
      await post("validate", { runId: run.id }).expect(204);

      // Assert
      expect(prompts()).toEqual(["Step-by-step: plan validated. Write file 2 (api/src/task.ts) next (file)."]);
    });

    it("asks after a reopened file for the first file not validated, else done (`session` BR-99)", async () => {
      // Arrange
      write(TEST, "a\n");
      const reopened = [planFile(1, TEST, { state: "current" }), planFile(2, CODE, { state: "validated" }), planFile(3, "api/src/b.ts")];
      const run = await session("turn-ended", mark("file", { files: reopened, current: 1 }));
      await post("validate", { runId: run.id, file: { path: TEST, hash: sha("a\n") } }).expect(204);
      const allDone = [planFile(1, TEST, { state: "current" }), planFile(2, CODE, { state: "validated" })];
      const last = await session("turn-ended", mark("file", { files: allDone, current: 1 }));

      // Act
      await post("validate", { runId: last.id, file: { path: TEST, hash: sha("a\n") } }).expect(204);

      // Assert
      expect(prompts()).toEqual([
        `Step-by-step: file 1 validated (${TEST}). Write file 3 (api/src/b.ts) next (file).`,
        `Step-by-step: file 1 validated (${TEST}). It was the last file: mark done, then go on as the lane does.`,
      ]);
    });

    it("validates a file read as it is, asking for the next one, nothing written", async () => {
      // Arrange
      write(TEST, "it('works')\n");
      const run = await session("turn-ended", mark("file"));

      // Act
      const res = await post("validate", { runId: run.id, file: { path: TEST, hash: sha("it('works')\n") } });

      // Assert
      expect(res.status).toBe(204);
      expect(prompts()).toEqual([`Step-by-step: file 1 validated (${TEST}). Write file 2 (${CODE}) next (file).`]);
      expect(readFileSync(join(root, TEST), "utf8")).toBe("it('works')\n");
    });

    it("writes the person's edits, then names them and asks to format with « Formater à la validation » on (`session` BR-98)", async () => {
      // Arrange
      write(CODE, "const a=1\n");
      const run = await session("turn-ended", mark("file", { current: 2, files: [planFile(1, TEST, { state: "validated" }), planFile(2, CODE, { kind: "changed", state: "current" })] }));

      // Act
      const res = await post("validate", { runId: run.id, file: { path: CODE, hash: sha("const a=1\n"), content: "const a = 2;\n" } });

      // Assert
      expect(res.status).toBe(204);
      expect(readFileSync(join(root, CODE), "utf8")).toBe("const a = 2;\n");
      expect(prompts()).toEqual([
        `Step-by-step: file 2 validated (${CODE}). The person edited it: it is on disk as they left it; keep their edits as they are, never rewrite them (edited: true). Format that file alone with the project's own formatter; leave it as it is when the project has none. It was the last file: mark done, then go on as the lane does.`,
      ]);
    });

    it("asks no format with « Formater à la validation » off", async () => {
      // Arrange
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { editor: { theme: "selo-ops", fontSize: 13, tabSize: "project", isWordWrap: false, hasMinimap: true, diff: "side-by-side", keys: "vscode", isFormatOnValidate: false } } }).expect(200);
      write(TEST, "a\n");
      const run = await session("turn-ended", mark("file"));

      // Act
      await post("validate", { runId: run.id, file: { path: TEST, hash: sha("a\n"), content: "b\n" } }).expect(204);

      // Assert
      expect(prompts()[0]).not.toContain("formatter");
      expect(prompts()[0]).toContain("edited: true");
    });

    it("takes a validation again once its edits are on disk, its reply having failed", async () => {
      // Arrange
      write(TEST, "b\n");
      const run = await session("turn-ended", mark("file"));

      // Act
      const res = await post("validate", { runId: run.id, file: { path: TEST, hash: sha("a\n"), content: "b\n" } });

      // Assert
      expect(res.status).toBe(204);
      expect(prompts()[0]).toContain("edited: true");
    });

    it.each([
      ["another file than the one it waits on", { path: CODE, hash: sha("a\n"), content: "x\n" }, "step_file_not_current"],
      ["a file changed on disk since it was shown", { path: TEST, hash: sha("older\n"), content: "x\n" }, "step_file_changed"],
      ["a file changed on disk, validated as read", { path: TEST, hash: sha("older\n") }, "step_file_changed"],
    ])("refuses %s, nothing written nor sent", async (_case, file, code) => {
      // Arrange
      write(TEST, "a\n");
      const run = await session("turn-ended", mark("file"));

      // Act
      const res = await post("validate", { runId: run.id, file });

      // Assert
      expect([res.status, codeOf(res)]).toEqual([409, code]);
      expect(readFileSync(join(root, TEST), "utf8")).toBe("a\n");
      expect(ctx.resumes).toEqual([]);
    });

    it("refuses a file's validation without its file with 400", async () => {
      // Arrange
      const run = await session("turn-ended", mark("file"));

      // Act / Assert
      expect((await post("validate", { runId: run.id })).status).toBe(400);
    });

    it("refuses a path that leads out of the session's folder", async () => {
      // Arrange
      const run = await session("turn-ended", mark("file", { files: [planFile(1, "../outside.ts", { state: "current" })] }));

      // Act
      const res = await post("validate", { runId: run.id, file: { path: "../outside.ts", hash: sha("a"), content: "x" } });

      // Assert
      expect([res.status, codeOf(res)]).toEqual([409, "step_file_outside"]);
    });

    it("refuses a file reached through a link inside the folder that leads out of it", async () => {
      // Arrange
      const outside = slash(ctx.code.folder("elsewhere"));
      writeFileSync(join(outside, "x.ts"), "a\n");
      symlinkSync(outside, join(root, "link"), "junction");
      const run = await session("turn-ended", mark("file", { files: [planFile(1, "link/x.ts", { state: "current" })] }));

      // Act
      const shown = await request(ctx.app).get(`/v1/sessions/${ID}/step/file`);
      const res = await post("validate", { runId: run.id, file: { path: "link/x.ts", hash: sha("a\n"), content: "x\n" } });

      // Assert
      expect([shown.status, codeOf(shown)]).toEqual([409, "step_file_outside"]);
      expect([res.status, codeOf(res)]).toEqual([409, "step_file_outside"]);
      expect(readFileSync(join(outside, "x.ts"), "utf8")).toBe("a\n");
    });

    it("writes edits of a file over 100 KB, the step routes taking a body up to the file's bound", async () => {
      // Arrange
      write(TEST, "a\n");
      const run = await session("turn-ended", mark("file"));
      const content = "const x = \"y\";\n".repeat(10_000);

      // Act
      const res = await post("validate", { runId: run.id, file: { path: TEST, hash: sha("a\n"), content } });

      // Assert
      expect(res.status).toBe(204);
      expect(readFileSync(join(root, TEST), "utf8")).toBe(content);
    });

    it("refuses a file over 512 KB, on disk or sent, nothing written", async () => {
      // Arrange
      write(TEST, "a".repeat(STEP_FILE_MAX + 1));
      const run = await session("turn-ended", mark("file"));
      const shown = await request(ctx.app).get(`/v1/sessions/${ID}/step/file`);
      write(TEST, "a\n");

      // Act: under the bound in UTF-16 units, over it in UTF-8 bytes
      const res = await post("validate", { runId: run.id, file: { path: TEST, hash: sha("a\n"), content: "é".repeat(STEP_FILE_MAX / 2 + 1) } });

      // Assert
      expect([shown.status, codeOf(shown)]).toEqual([422, "step_file_too_large"]);
      expect([res.status, codeOf(res)]).toEqual([422, "step_file_too_large"]);
      expect(readFileSync(join(root, TEST), "utf8")).toBe("a\n");
      expect(ctx.resumes).toEqual([]);
    });

    it("refuses a session at work, another run, an archived one", async () => {
      // Arrange
      await session("working", mark("plan"));
      const working = await post("validate", { runId: (await one()).runId });
      const run = await session("turn-ended", mark("plan"));
      const moved = await post("validate", { runId: "run-older" });
      await request(ctx.app).put(`/v1/sessions/${ID}/archive`).expect(204);

      // Act
      const archived = await post("validate", { runId: run.id });

      // Assert
      expect(codeOf(working)).toBe("step_not_waiting");
      expect(codeOf(moved)).toBe("run_changed");
      expect(codeOf(archived)).toBe("step_not_waiting");
      expect(ctx.resumes).toEqual([]);
    });

    it("refuses a validation while a plan change waits", async () => {
      // Arrange
      const run = await session("turn-ended", mark("change"));

      // Act / Assert
      expect(codeOf(await post("validate", { runId: run.id }))).toBe("step_not_waiting");
    });
  });

  describe("POST /v1/sessions/{id}/step/feedback", () => {
    it("sends a feedback on the plan, the person's text quoted (`session` BR-99)", async () => {
      // Arrange
      const run = await session("turn-ended", mark("plan"));

      // Act
      await post("feedback", { runId: run.id, text: "Renomme todo.ts en task.ts" }).expect(204);

      // Assert
      expect(prompts()).toEqual(["Step-by-step: feedback on the plan: « Renomme todo.ts en task.ts ». Answer with the revised plan, to validate again (plan)."]);
    });

    it("sends a feedback on the file with no edits", async () => {
      // Arrange
      write(TEST, "a\n");
      const run = await session("turn-ended", mark("file"));

      // Act
      await post("feedback", { runId: run.id, text: "Plus court" }).expect(204);

      // Assert
      expect(prompts()[0]).toBe(`Step-by-step: feedback on file 1 (${TEST}): « Plus court ».\nRewrite the file with it (version + 1, file); a feedback that renames, removes, adds or reorders files is answered with the revised plan (plan).`);
    });

    it("carries the pending edits as a diff, the file left unwritten (`session` BR-98)", async () => {
      // Arrange
      write(TEST, "one\ntwo\nthree\n");
      const run = await session("turn-ended", mark("file"));

      // Act
      await post("feedback", { runId: run.id, text: "Garde mon renommage", file: { path: TEST, hash: sha("one\ntwo\nthree\n"), content: "one\n2\nthree\n" } }).expect(204);

      // Assert
      expect(readFileSync(join(root, TEST), "utf8")).toBe("one\ntwo\nthree\n");
      expect(prompts()[0]).toContain(`\`\`\`diff\n--- a/${TEST}\n+++ b/${TEST}\n@@ -2,1 +2,1 @@\n-two\n+2\n\`\`\``);
    });

    it("refuses pending edits made on a file changed on disk since", async () => {
      // Arrange
      write(TEST, "new\n");
      const run = await session("turn-ended", mark("file"));

      // Act
      const res = await post("feedback", { runId: run.id, text: "x", file: { path: TEST, hash: sha("old\n"), content: "mine\n" } });

      // Assert
      expect([res.status, codeOf(res)]).toEqual([409, "step_file_changed"]);
      expect(ctx.resumes).toEqual([]);
    });

    it("refuses pending edits whose diff is past a reply's bound, never cut", async () => {
      // Arrange
      write(TEST, "a\n");
      const run = await session("turn-ended", mark("file"));

      // Act
      const res = await post("feedback", { runId: run.id, text: "x", file: { path: TEST, hash: sha("a\n"), content: `${"b".repeat(25_000)}\n` } });

      // Assert
      expect([res.status, codeOf(res)]).toEqual([422, "step_edits_too_large"]);
      expect(readFileSync(join(root, TEST), "utf8")).toBe("a\n");
      expect(ctx.resumes).toEqual([]);
    });
  });

  describe("POST /v1/sessions/{id}/step/change", () => {
    it.each([
      [true, "Step-by-step: plan change accepted. Take the new plan, then write the file you stopped before (file)."],
      [false, "Step-by-step: plan change refused: keep the plan as it was, then write the file you stopped before (file)."],
    ])("answers a plan change, accepted %s (sessions-live FR-227)", async (isAccepted, prompt) => {
      // Arrange
      const run = await session("turn-ended", mark("change"));

      // Act
      await post("change", { runId: run.id, isAccepted }).expect(204);

      // Assert
      expect(prompts()).toEqual([prompt]);
    });

    it("refuses it while no plan change waits", async () => {
      // Arrange
      const run = await session("turn-ended", mark("file"));

      // Act / Assert
      expect(codeOf(await post("change", { runId: run.id, isAccepted: true }))).toBe("step_not_waiting");
    });
  });

  describe("POST /v1/sessions/{id}/step/finish", () => {
    it("lets the session finish alone (`session` BR-100)", async () => {
      // Arrange
      const run = await session("turn-ended", mark("file"));

      // Act
      await post("finish", { runId: run.id }).expect(204);

      // Assert
      expect(prompts()).toEqual(["Step-by-step: finish without me. Write the files left without stopping, the mode off (done), then go on as the lane does."]);
    });

    it("refuses it once the session marked done", async () => {
      // Arrange
      const run = await session("turn-ended", mark("done", { current: null }));

      // Act / Assert
      expect(codeOf(await post("finish", { runId: run.id }))).toBe("step_not_waiting");
    });
  });
});
