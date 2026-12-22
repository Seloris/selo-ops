import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { eq, sql } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ExportGuidedFile, ExportGuidedReview, ExportRun } from "../../src/features/sessions/sessions.export.js";
import { createSessionLinkRepository } from "../../src/features/sessions/sessions.repository.js";
import { GUIDED_FILE_MAX, guidedReviewFileSchema, sessionsListSchema, type SessionRow as Session } from "../../src/features/sessions/sessions.schema.js";
import { sessionFileReadings } from "../../src/features/sessions/sessions.table.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildProjectFile, buildRun, buildSessionFile } from "../factories.js";
import { createAppSettingsRepository } from "../../src/features/settings/settings.repository.js";
import { createTestContext } from "../setup.js";

// `session` BR-96 to BR-100: a session's guided review read from the export, what the person read kept by Selo Ops, and
// their word sent as replies (a fake launcher here: the replies are recorded resumes, never `claude`).

const ID = "4f5a6b7c-8d9e-4f0a-8b1c-2d3e4f5a6b7c";
const CODE = "api/src/todo.ts";
const TEST = "api/test/todo.routes.test.ts";
const slash = (path: string) => path.replace(/\\/g, "/");
const sha = (text: string | Buffer) => createHash("sha256").update(text).digest("hex");
const REQUEST = "/selo-flow:fastlane add a due date --guided-review";

const listed = (path: string, overrides: Partial<ExportGuidedFile> = {}): ExportGuidedFile => ({ path, from: null, component: "api", test: path.includes("/test/"), kind: "new", line: `What ${path} does`, answer: null, ...overrides });
const mark = (step: "open" | "done" = "open", list: Partial<ExportGuidedReview["list"]> = {}, at = "2020-01-01T10:00:00.000Z"): ExportGuidedReview => ({
  step,
  file: "C:/code/.git/selo/guided-reviews/todo.json",
  list: { lane: "fastlane", base: null, checks: { tests: { ok: true, line: "api 12 tests" }, browser: null }, files: [listed(CODE), listed(TEST)], ...list },
  at,
});

describe("guided reviews", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let root: string;
  let runs = 0;

  beforeAll(async () => {
    ctx = await createTestContext({ replyStopPoll: { intervalMs: 10, attempts: 5 } });
  });

  beforeEach(async () => {
    await ctx.reset();
    root = slash(ctx.code.folder("todo-app"));
    ctx.seed.project(buildProjectFile({ root }));
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
    write(CODE, "one\ntwo\nthree\n");
    write(TEST, "it('works')\n");
  });

  // A CLI session of the export whose current run is a new one, marked or not; `before` its earlier runs.
  const session = async (phase: ExportRun["phase"], review: ExportGuidedReview | undefined, { before = [], run = {} }: { before?: ExportRun[]; run?: Partial<ExportRun> } = {}) => {
    const current = buildRun({ id: `run-${String(++runs)}`, phase, flow: "fastlane", skill: "fastlane", request: REQUEST, ...(review === undefined ? {} : { guidedReview: review }), ...run });
    ctx.seed.session(buildSessionFile({ sessionId: ID, root, current, runs: [...before, current] }));
    await createSessionLinkRepository(ctx.db).saveMany([{ sessionId: ID, origin: "cli", jobId: "bg-4f5a", bridgeSessionId: null, desktopSessionId: null }]);
    return current;
  };
  const write = (path: string, content: string | Buffer) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  };
  const disk = (path: string) => readFileSync(join(root, path), "utf8");
  const url = (what: string) => `/v1/sessions/${ID}/guided-review/${what}`;
  const one = async (): Promise<Session> => sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body).sessions.find((s) => s.id === ID)!;
  const stateOf = async (path: string) => (await one()).guidedReview?.files.find((f) => f.path === path)?.state;
  const read = (path: string) => request(ctx.app).get(url("file")).query({ path });
  const shown = (path: string, content?: string) => ({ path, hash: sha(readFileSync(join(root, path))), ...(content === undefined ? {} : { content }) });
  const validate = async (path: string, content?: string) => request(ctx.app).post(url("validate")).send({ runId: (await one()).runId, file: shown(path, content) });
  const comment = async (path: string, text: string, content?: string) => request(ctx.app).put(url("comment")).send({ runId: (await one()).runId, text, file: shown(path, content) });
  const act = async (what: "comments/send" | "finish" | "finish-alone") => request(ctx.app).post(url(what)).send({ runId: (await one()).runId });
  const refusal = (res: request.Response) => [res.status, (res.body as ProblemDetails).code];
  const prompts = () => ctx.resumes.map((r) => r.prompt);
  const rows = () => ctx.db.select().from(sessionFileReadings).where(eq(sessionFileReadings.sessionId, ID));

  describe("GET /v1/sessions", () => {
    it("reads a turn ended on its open review as waiting on it, « à traiter », its files to read (`session` BR-97)", async () => {
      // Arrange
      await session("turn-ended", mark());

      // Act
      const s = await one();

      // Assert
      expect(s.state).toBe("turn-ended");
      expect(s.guidedReview).toMatchObject({ isWaiting: true, isResuming: false, lane: "fastlane", checks: { tests: { isOk: true, line: "api 12 tests" }, browser: null } });
      expect(s.guidedReview?.files.map((f) => [f.path, f.isTest, f.kind, f.state, f.isEdited, f.comment])).toEqual([[CODE, false, "new", "to-read", false, null], [TEST, true, "new", "to-read", false, null]]);
      expect(s.attention).toEqual({ kind: "guided-review", isRead: false });
    });

    it("waits on nothing while the session works", async () => {
      // Arrange
      await session("working", mark());

      // Act
      const s = await one();

      // Assert
      expect(s.guidedReview?.isWaiting).toBe(false);
      expect(s.attention).toBeNull();
    });

    it("reads no review without a mark, once done, nor on a list the export cannot read", async () => {
      // Arrange / Act
      await session("turn-ended", undefined);
      const none = await one();
      await session("turn-ended", mark("done"));
      const done = await one();
      await session("turn-ended", { ...mark(), list: "not a list" } as unknown as ExportGuidedReview);
      const broken = await one();

      // Assert
      expect([none.guidedReview, done.guidedReview, broken.guidedReview]).toEqual([null, null, null]);
      expect(done.attention).toBeNull();
    });

    it("reads a session of « Dev pas à pas » as an ordinary one, its request still the launch's", async () => {
      // Arrange
      const stepByStep = { step: "file", file: "x.json", plan: { files: [] }, at: "2026-12-19T10:00:00.000Z" };
      const first = { ...buildRun({ since: "2026-12-19T09:00:00.000Z", request: "/selo-flow:fastlane add a due date --step-by-step" }), stepByStep } as ExportRun;
      await session("turn-ended", undefined, { before: [first], run: { since: "2026-12-19T10:30:00.000Z", request: "Step-by-step: file 1 validated.", ...({ stepByStep } as object) } });

      // Act
      const s = await one();

      // Assert
      expect(s).toMatchObject({ state: "turn-ended", guidedReview: null, attention: null, request: "/selo-flow:fastlane add a due date --step-by-step" });
    });

    it("keeps the review through a turn answered aside, a reply never the session's request", async () => {
      // Arrange
      const first = buildRun({ phase: "turn-ended", since: "2026-12-19T09:00:00.000Z", request: REQUEST, guidedReview: mark() });
      await session("turn-ended", undefined, { before: [first], run: { since: "2026-12-19T10:30:00.000Z", request: "Guided review: comments on 1 file." } });

      // Act
      const s = await one();

      // Assert
      expect(s.guidedReview?.isWaiting).toBe(true);
      expect(s.request).toBe(REQUEST);
    });

    it("reads its review read once the person marks the run read (`session` BR-61)", async () => {
      // Arrange
      const run = await session("turn-ended", mark());

      // Act
      await request(ctx.app).post(`/v1/sessions/${ID}/attention/read`).send({ runId: run.id, stamps: [] }).expect(204);

      // Assert
      expect((await one()).attention).toEqual({ kind: "guided-review", isRead: true });
    });

    it("clears what the person read once the review is done, or the session archived", async () => {
      // Arrange
      await session("turn-ended", mark());
      await validate(CODE);
      expect(await rows()).toHaveLength(1);

      // Act
      await session("job-done", mark("done"));
      await one();
      const afterDone = await rows();
      await session("turn-ended", mark());
      await validate(CODE);
      await request(ctx.app).put(`/v1/sessions/${ID}/archive`).expect(204);
      const archived = await one();

      // Assert
      expect(afterDone).toEqual([]);
      expect(archived.guidedReview).toBeNull();
      expect(await rows()).toEqual([]);
    });
  });

  describe("GET /v1/sessions/{id}/guided-review/file", () => {
    it("gives a new file as on disk, its hash, nothing before it", async () => {
      // Arrange
      await session("turn-ended", mark());

      // Act
      const res = await read(CODE);

      // Assert
      expect(res.status).toBe(200);
      expect(guidedReviewFileSchema.parse(res.body)).toEqual({ path: CODE, kind: "new", content: "one\ntwo\nthree\n", unreadable: null, hash: sha("one\ntwo\nthree\n"), base: null, seen: null });
    });

    it("gives a changed, a renamed and a deleted file as they were at the review's base, not at HEAD", async () => {
      // Arrange
      const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "-c", "core.autocrlf=false", ...args], { cwd: root, encoding: "utf8" }).trim();
      git("init", "-q", "-b", "main");
      write("api/src/old.ts", "old\n");
      write("api/src/gone.ts", "gone\n");
      git("add", ".");
      git("commit", "-q", "-m", "init");
      const base = git("rev-parse", "HEAD");
      write(CODE, "stage 1\n");
      git("commit", "-q", "-am", "stage 1");
      rmSync(join(root, "api/src/gone.ts"));
      write("api/src/new.ts", "new\n");
      await session("turn-ended", mark("open", { base, files: [listed(CODE, { kind: "changed" }), listed("api/src/new.ts", { kind: "changed", from: "api/src/old.ts" }), listed("api/src/gone.ts", { kind: "deleted" })] }));

      // Act
      const [changed, renamed, deleted] = [(await read(CODE)).body, (await read("api/src/new.ts")).body, (await read("api/src/gone.ts")).body];

      // Assert
      expect(changed).toMatchObject({ content: "stage 1\n", base: "one\ntwo\nthree\n" });
      expect(renamed).toMatchObject({ content: "new\n", base: "old\n" });
      expect(deleted).toMatchObject({ content: null, unreadable: "deleted", base: "gone\n" });
    });

    it.each([
      ["in another encoding", Buffer.from([0x63, 0x61, 0x66, 0xe9])],
      ["binary", Buffer.from([0x89, 0x50, 0x00, 0x01])],
    ])("gives nothing before a file whose former version is %s, the file still readable", async (_case, former) => {
      // Arrange
      const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "-c", "core.autocrlf=false", ...args], { cwd: root, encoding: "utf8" }).trim();
      git("init", "-q", "-b", "main");
      write(CODE, former);
      git("add", ".");
      git("commit", "-q", "-m", "init");
      write(CODE, "café\n");
      await session("turn-ended", mark("open", { base: git("rev-parse", "HEAD"), files: [listed(CODE, { kind: "changed" })] }));

      // Act
      const res = await read(CODE);

      // Assert
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ content: "café\n", base: null });
    });

    it("never gives git a base that is no commit hash", async () => {
      // Arrange
      await session("turn-ended", mark("open", { base: "--output=x", files: [listed(CODE, { kind: "changed" })] }));

      // Act
      const res = await read(CODE);

      // Assert
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ base: null });
      expect((await one()).guidedReview?.base).toBeNull();
    });

    it.each([
      ["a binary file", Buffer.from([0x89, 0x50, 0x00, 0x01]), "binary"],
      ["a file in another encoding", Buffer.from([0x63, 0x61, 0x66, 0xe9]), "binary"],
      ["a file over 512 KB", Buffer.alloc(GUIDED_FILE_MAX + 1, "a"), "too-large"],
    ])("gives %s without its content, validated all the same", async (_case, bytes, unreadable) => {
      // Arrange
      write(CODE, bytes);
      await session("turn-ended", mark());

      // Act
      const res = await read(CODE);
      const edited = await validate(CODE, "text");
      const validated = await validate(CODE);

      // Assert
      expect(res.body).toMatchObject({ content: null, unreadable, hash: sha(bytes) });
      expect(refusal(edited)).toEqual([409, "guided_file_read_only"]);
      expect(validated.status).toBe(204);
      expect(await stateOf(CODE)).toBe("validated");
      expect(readFileSync(join(root, CODE)).equals(bytes)).toBe(true);
    });

    it("refuses a session with no review, a file not listed, missing, out of the folder or through a link out", async () => {
      // Arrange
      const outside = slash(ctx.code.folder("elsewhere"));
      writeFileSync(join(outside, "x.ts"), "a\n");
      symlinkSync(outside, join(root, "link"), "junction");
      await session("turn-ended", undefined);
      const none = await read(CODE);
      await session("turn-ended", mark("open", { files: [listed("../elsewhere/x.ts"), listed("link/x.ts"), listed("api/src/missing.ts")] }));

      // Act
      const refusals = [none, await read(CODE), await read("api/src/missing.ts"), await read("../elsewhere/x.ts"), await read("link/x.ts")].map(refusal);

      // Assert
      expect(refusals).toEqual([[409, "guided_not_open"], [409, "guided_file_unknown"], [409, "guided_file_missing"], [409, "guided_file_outside"], [409, "guided_file_outside"]]);
      expect((await one()).guidedReview?.files.map((f) => f.state)).toEqual(["to-read", "to-read", "to-read"]);
      const written = await request(ctx.app).post(url("validate")).send({ runId: (await one()).runId, file: { path: "link/x.ts", hash: sha("a\n"), content: "b\n" } });
      expect(refusal(written)).toEqual([409, "guided_file_outside"]);
      expect(readFileSync(join(outside, "x.ts"), "utf8")).toBe("a\n");
    });

    it("stays readable while the session works on the comments", async () => {
      // Arrange
      await session("working", mark());

      // Act / Assert
      expect((await read(CODE)).status).toBe(200);
    });
  });

  describe("POST /v1/sessions/{id}/guided-review/validate", () => {
    it("keeps a file validated as read, nothing written nor sent", async () => {
      // Arrange
      await session("turn-ended", mark());

      // Act
      const res = await validate(CODE);

      // Assert
      expect(res.status).toBe(204);
      expect((await one()).guidedReview?.files.map((f) => [f.state, f.isEdited])).toEqual([["validated", false], ["to-read", false]]);
      expect(disk(CODE)).toBe("one\ntwo\nthree\n");
      expect(ctx.resumes).toEqual([]);
    });

    it("writes the person's edits, the file validated as they left it, sent twice alike (`session` BR-98)", async () => {
      // Arrange
      const run = await session("turn-ended", mark());
      const body = { runId: run.id, file: shown(CODE, "one\n2\nthree\n") };

      // Act
      const res = await request(ctx.app).post(url("validate")).send(body);
      const again = await request(ctx.app).post(url("validate")).send(body);

      // Assert
      expect([res.status, again.status]).toEqual([204, 204]);
      expect(disk(CODE)).toBe("one\n2\nthree\n");
      expect((await one()).guidedReview?.files[0]).toMatchObject({ state: "validated", isEdited: true });
    });

    it("writes edits over 100 KB, refuses them over 512 KB in bytes", async () => {
      // Arrange
      await session("turn-ended", mark());
      const large = 'const x = "y";\n'.repeat(10_000);

      // Act
      const written = await validate(CODE, large);
      const refused = await validate(CODE, "é".repeat(GUIDED_FILE_MAX / 2 + 1));

      // Assert
      expect(written.status).toBe(204);
      expect(refusal(refused)).toEqual([422, "guided_file_too_large"]);
      expect(disk(CODE)).toBe(large);
    });

    it.each([["with edits", { content: "mine\n" }], ["as read", {}]])("refuses a file changed on disk since it was shown, %s", async (_case, edits) => {
      // Arrange
      const run = await session("turn-ended", mark());

      // Act
      const res = await request(ctx.app).post(url("validate")).send({ runId: run.id, file: { path: CODE, hash: sha("older\n"), ...edits } });

      // Assert
      expect(refusal(res)).toEqual([409, "guided_file_changed"]);
      expect(disk(CODE)).toBe("one\ntwo\nthree\n");
      expect(await stateOf(CODE)).toBe("to-read");
    });

    it("opens a validated file again once its content changed, keeps the other (`session` BR-99)", async () => {
      // Arrange
      await session("turn-ended", mark());
      await validate(CODE);
      await validate(TEST);

      // Act
      write(CODE, "one\nTWO\nthree\n");
      await session("turn-ended", mark());

      // Assert
      expect([await stateOf(CODE), await stateOf(TEST)]).toEqual(["changed", "validated"]);
      expect((await read(CODE)).body).toMatchObject({ content: "one\nTWO\nthree\n", seen: "one\ntwo\nthree\n" });
      expect((await read(TEST)).body).toMatchObject({ seen: null });
    });

    it("validates a deleted file, to read again when it comes back", async () => {
      // Arrange
      rmSync(join(root, CODE));
      const run = await session("turn-ended", mark("open", { files: [listed(CODE, { kind: "deleted" })] }));
      const { hash } = (await read(CODE)).body as { hash: string };

      // Act
      await request(ctx.app).post(url("validate")).send({ runId: run.id, file: { path: CODE, hash } }).expect(204);
      const validated = await stateOf(CODE);
      write(CODE, "back\n");

      // Assert
      expect(validated).toBe("validated");
      expect(await stateOf(CODE)).toBe("changed");
    });

    it("refuses a session at work, another run, an archived one, a file not listed", async () => {
      // Arrange
      await session("working", mark());
      const working = await validate(CODE);
      const run = await session("turn-ended", mark());
      const moved = await request(ctx.app).post(url("validate")).send({ runId: "run-older", file: shown(CODE) });
      write("api/src/other.ts", "x\n");
      const unknown = await validate("api/src/other.ts");
      await request(ctx.app).put(`/v1/sessions/${ID}/archive`).expect(204);

      // Act
      const archived = await request(ctx.app).post(url("validate")).send({ runId: run.id, file: shown(CODE) });

      // Assert
      expect([working, moved, unknown, archived].map(refusal)).toEqual([[409, "guided_not_waiting"], [409, "run_changed"], [409, "guided_file_unknown"], [409, "guided_not_waiting"]]);
    });
  });

  describe("the comments", () => {
    it("keeps a comment with its pending edits, the file unwritten, nothing sent, then replaces and drops it", async () => {
      // Arrange
      await session("turn-ended", mark());

      // Act
      await comment(CODE, "Garde mon renommage", "one\n2\nthree\n");
      const kept = (await one()).guidedReview?.files[0];
      await comment(CODE, "Plus court");
      const replaced = (await one()).guidedReview?.files[0];
      const dropped = await request(ctx.app).delete(url("comment")).query({ path: CODE });
      const again = await request(ctx.app).delete(url("comment")).query({ path: CODE });

      // Assert
      expect(kept).toMatchObject({ state: "commented", comment: { text: "Garde mon renommage", state: "kept", hasEdits: true } });
      expect(replaced?.comment).toEqual({ text: "Plus court", state: "kept", hasEdits: false });
      expect([dropped.status, again.status]).toEqual([204, 404]);
      expect(await stateOf(CODE)).toBe("to-read");
      expect(disk(CODE)).toBe("one\ntwo\nthree\n");
      expect(ctx.resumes).toEqual([]);
    });

    it("keeps a comment waiting on a file validated after it, without the edits written by then", async () => {
      // Arrange
      await session("turn-ended", mark());
      await comment(CODE, "Et la date ?", "one\n2\nthree\n");

      // Act
      await validate(CODE, "one\n2\nthree\n");
      const waiting = (await one()).guidedReview?.files[0];
      await request(ctx.app).delete(url("comment")).query({ path: CODE }).expect(204);

      // Assert
      expect(waiting).toMatchObject({ state: "commented", isEdited: true, comment: { text: "Et la date ?", hasEdits: false } });
      expect(await stateOf(CODE)).toBe("validated");
    });

    it("validates no other content than the one validated when a comment is kept on a file changed since", async () => {
      // Arrange
      await session("turn-ended", mark());
      await validate(CODE);
      write(CODE, "changed\n");

      // Act
      await comment(CODE, "Pourquoi ?");
      await request(ctx.app).delete(url("comment")).query({ path: CODE }).expect(204);

      // Assert
      expect(await stateOf(CODE)).toBe("to-read");
    });

    it("sends every comment at once, the pending edits as a diff (`session` BR-98, BR-99)", async () => {
      // Arrange
      await session("turn-ended", mark());
      await comment(TEST, "Un cas de plus");
      await comment(CODE, "Garde mon renommage", "one\n2\nthree\n");

      // Act
      const res = await act("comments/send");

      // Assert
      expect(res.status).toBe(204);
      expect(prompts()).toEqual([
        [
          "Guided review: comments on 2 files.",
          `${CODE}: « Garde mon renommage »\nThe person's pending edits to it, not written: apply this diff to the file as it is first, then the comment.\n\`\`\`diff\n--- a/${CODE}\n+++ b/${CODE}\n@@ -2,1 +2,1 @@\n-two\n+2\n\`\`\``,
          `${TEST}: « Un cas de plus »`,
          "Test again what changed, then come back on the review: the list written again with an answer on each file commented, marked open.",
        ].join("\n\n"),
      ]);
      expect(disk(CODE)).toBe("one\ntwo\nthree\n");
    });

    it("reads « reprend tes retours » until the session comes back on its review, then its answers", async () => {
      // Arrange
      const first = await session("turn-ended", mark());
      await validate(TEST);
      await comment(CODE, "Plus court");
      await act("comments/send");
      const marked = { ...first, since: "2020-01-01T09:00:00.000Z" };

      // Act
      await session("working", undefined, { before: [marked] });
      const working = (await one()).guidedReview;
      const refused = await comment(CODE, "Encore");
      write(CODE, "one\n");
      await session("turn-ended", mark("open", { files: [listed(CODE, { answer: "Raccourci." }), listed(TEST)] }, "2099-01-01T10:00:00.000Z"), { before: [marked] });
      const back = (await one()).guidedReview;

      // Assert
      expect(working).toMatchObject({ isWaiting: false, isResuming: true, files: [{ state: "commented", comment: { state: "sent" } }, { state: "validated" }] });
      expect(refusal(refused)).toEqual([409, "guided_not_waiting"]);
      expect(back).toMatchObject({ isWaiting: true, isResuming: false, files: [{ state: "changed", answer: "Raccourci.", comment: { text: "Plus court", state: "answered" } }, { state: "validated" }] });
      await validate(CODE);
      expect((await one()).guidedReview?.files[0]).toMatchObject({ state: "validated", comment: null });
    });

    it("refuses to send with no comment, or edits made on a file changed on disk since, the comments kept", async () => {
      // Arrange
      await session("turn-ended", mark());
      const none = await act("comments/send");
      await comment(CODE, "Garde", "mine\n");
      write(CODE, "changed\n");

      // Act
      const changed = await act("comments/send");

      // Assert
      expect([none, changed].map(refusal)).toEqual([[409, "guided_no_comment"], [409, "guided_file_changed"]]);
      expect((await one()).guidedReview?.files[0]?.comment?.state).toBe("kept");
      expect(ctx.resumes).toEqual([]);
    });

    it("refuses comments past a reply's bound, one alone or together, never cut", async () => {
      // Arrange
      const files = Array.from({ length: 6 }, (_, i) => `api/src/f${String(i)}.ts`);
      for (const f of files) write(f, "a\n");
      await session("turn-ended", mark("open", { files: files.map((f) => listed(f)) }));

      // Act
      const alone = await comment(files[0]!, "x", `${"b".repeat(25_000)}\n`);
      for (const f of files) expect((await comment(f, "y".repeat(3900))).status).toBe(204);
      const together = await act("comments/send");

      // Assert
      expect([alone, together].map(refusal)).toEqual([[422, "guided_comments_too_large"], [422, "guided_comments_too_large"]]);
      expect(ctx.resumes).toEqual([]);
    });

    it("keeps the comments waiting when the reply fails", async () => {
      // Arrange
      await session("turn-ended", mark());
      await comment(CODE, "Plus court");
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: false } }).expect(200);

      // Act
      const res = await act("comments/send");

      // Assert
      expect(res.status).toBe(409);
      expect((await one()).guidedReview?.files[0]?.comment?.state).toBe("kept");
    });
  });

  describe("the end of the review", () => {
    it("refuses to finish while a file is left to read or a comment waits (`session` BR-100)", async () => {
      // Arrange
      await session("turn-ended", mark());
      await validate(CODE);
      const unread = await act("finish");
      await validate(TEST);
      await comment(TEST, "Un cas de plus");

      // Act
      const commented = await act("finish");

      // Assert
      expect([unread, commented].map(refusal)).toEqual([[409, "guided_unfinished"], [409, "guided_unfinished"]]);
      expect(ctx.resumes).toEqual([]);
    });

    it("finishes once every file is validated, no file named when none was edited", async () => {
      // Arrange
      await session("turn-ended", mark());
      await validate(CODE);
      await validate(TEST);

      // Act
      const res = await act("finish");

      // Assert
      expect(res.status).toBe(204);
      expect(prompts()).toEqual(["Guided review: finished, every file is validated. Test again what the review changed, mark done, then go on to the commit as the lane does."]);
    });

    it.each([[true], [false]])("names the files edited, « Formater à la validation » %s (`session` BR-98)", async (isFormatOnValidate) => {
      // Arrange
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { editor: { theme: "selo-ops", fontSize: 13, tabSize: "project", isWordWrap: false, hasMinimap: true, diff: "side-by-side", keys: "vscode", isFormatOnValidate } } }).expect(200);
      await session("turn-ended", mark());
      await validate(CODE, "mine\n");
      await validate(TEST);

      // Act
      await act("finish");

      // Assert
      expect(prompts()[0]).toContain(`The person edited these files, already on disk: ${CODE}. Keep their edits as they are, never rewritten.`);
      expect(prompts()[0]?.includes("Format those files alone with the project's own formatter")).toBe(isFormatOnValidate);
    });

    it("finishes without the person, the comments not sent dropped", async () => {
      // Arrange
      await session("turn-ended", mark());
      await comment(CODE, "Plus court");

      // Act
      const res = await act("finish-alone");

      // Assert
      expect(res.status).toBe(204);
      expect(prompts()).toEqual(["Guided review: finish without me. The files left are not read, the comments not sent are dropped. Mark done, test again what the review changed, then go on to the commit as the lane does."]);
      expect((await rows()).map((r) => r.comment)).toEqual([null]);
    });

    it("refuses both ends while the session works, once done", async () => {
      // Arrange
      await session("working", mark());
      const working = await act("finish-alone");
      await session("turn-ended", mark("done"));

      // Act / Assert
      expect([working, await act("finish"), await act("finish-alone")].map(refusal)).toEqual([[409, "guided_not_waiting"], [409, "guided_not_waiting"], [409, "guided_not_waiting"]]);
    });
  });

  describe("the migration", () => {
    it("deletes the versions kept for « Dev pas à pas », the other settings kept", async () => {
      // Arrange
      const appSettings = createAppSettingsRepository(ctx.db);
      await appSettings.write("stepVersions", { [ID]: { path: CODE, versions: [] } });
      await appSettings.write("disabledAgents", {});
      const dir = join(import.meta.dirname, "../../drizzle");
      const file = readdirSync(dir).find((f) => f.endsWith("_guided_review_readings.sql")) ?? "missing.sql";

      // Act
      await ctx.db.execute(sql.raw(readFileSync(join(dir, file), "utf8").split("--> statement-breakpoint").at(-1) ?? ""));

      // Assert
      expect(await appSettings.read("stepVersions")).toBeFalsy();
      expect(await appSettings.read("disabledAgents")).toEqual({});
    });
  });
});
