import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { attachmentSchema } from "../../src/features/attachments/attachments.schema.js";
import type * as Journal from "../../src/features/projects/projects.journal.js";
import { takenViewSchema } from "../../src/features/projects/projects.schema.js";
import { sessionsListSchema } from "../../src/features/sessions/sessions.schema.js";
import { buildRun, buildSessionFile } from "../factories.js";
import { useTestQueue, ctx, entryOf, fixes, git, id, landing, onBase, pathOf, post, problemOf, report, root, session, setCli, take, tick, ticket, ticketNow, underTest, validated, work } from "./projects.testqueue.fixture.js";

// `project` BR-61, `ticket` BR-32: « Signaler un problème ».

// What happens once git said what landed and before the read that asked goes on: nothing by default.
const whileLinksRead = vi.hoisted(() => ({ current: (): void => undefined }));
vi.mock("../../src/features/projects/projects.journal.js", async (original) => {
  const actual = await original<typeof Journal>();
  return {
    ...actual,
    createJournalService: (...args: Parameters<typeof actual.createJournalService>) => {
      const journal = actual.createJournalService(...args);
      return {
        ...journal,
        changelogLinks: async (projectId: string) => {
          const links = await journal.changelogLinks(projectId);
          whileLinksRead.current();
          return links;
        },
      };
    },
  };
});

describe("a problem found during a test, or its branch abandoned", { timeout: 90_000 }, () => {
  useTestQueue();

  describe("« Signaler un problème »", () => {
    it("starts its fix in the checkout, the branch « À retester » once it is done, a new pass counted", async () => {
      // Arrange
      await work("tags");
      await take("tags");

      // Act
      const taken = await report("tags");

      // Assert
      expect(taken).toMatchObject({ state: "correcting", passes: 1, sessionId: "l-1", agent: "working", problem: "Les décimales sont perdues", fix: null });
      expect(ctx.launches).toEqual([expect.objectContaining({ cwd: root, isAutoMode: true, command: "/selo-flow:pilot Les décimales sont perdues --fastlane --questions unforeseen" })]);
      expect(problemOf(await post("tags", "validate").expect(409)).code).toBe("checkout_session_working");

      await tick();
      expect((await underTest())?.state).toBe("correcting");
      await fixes("l-1", "tags.txt", "2\n");
      expect(await underTest()).toMatchObject({ state: "retest", passes: 2, sessionId: "l-1", agent: "stopped", failure: null });
      expect(git(root, "rev-list", "--count", "main..HEAD")).toBe("1");
      expect(git(root, "log", "-1", "--format=%s")).toBe("feat(home): tags");
      expect((await entryOf("tags"))?.test?.isAwaiting).toBe(true);

      // Found again, then right.
      expect(await report("tags", "Encore")).toMatchObject({ state: "correcting", passes: 2, sessionId: "l-2", problem: "Encore" });
      await fixes("l-2", "tags.txt", "3\n");
      expect((await underTest())?.passes).toBe(3);
      expect(await validated("tags")).toMatchObject({ state: "merging", problem: null });
      expect(git(root, "show", "wt-tags:tags.txt")).toBe("3");
    });

    // `session` BR-55.
    const upload = async (name: string) => attachmentSchema.parse((await request(ctx.app).post("/v1/attachments").set("Content-Type", "application/octet-stream").set("X-File-Name", name).send(Buffer.from("%PDF-1.7")).expect(201)).body);
    const sendFiles = (attachments: string[], text = "x") => post("tags", "problem", { text, attachments });

    it("gives the attached files to its session after the text, and keeps them with it until the next test", async () => {
      // Arrange
      await work("tags");
      await take("tags");
      const [first, second] = [await upload("prix.pdf"), await upload("total.pdf")];
      const text = "x".repeat(2000);

      // Act: the references are not counted in the text's 2000 characters, a file sent twice goes once.
      const taken = takenViewSchema.parse((await sendFiles([first.id, second.id, first.id], text).expect(200)).body);

      // Assert
      const files = [first, second].map(({ id: fileId, name, isImage }) => ({ id: fileId, name, isImage }));
      expect(taken).toMatchObject({ state: "correcting", problem: text, problemFiles: files });
      expect(ctx.launches.at(-1)?.command).toBe(`/selo-flow:pilot ${text} [attached: ${first.path}] [attached: ${second.path}] --fastlane --questions unforeseen`);
      expect((await underTest())?.problemFiles).toEqual(files);
      await fixes("l-1", "tags.txt", "2\n");
      expect((await underTest())?.problemFiles).toEqual(files);

      // Another problem brings its own files, here none.
      expect((await report("tags", "Encore")).problemFiles).toEqual([]);
      await session("l-2", root, "stopped");
      await sendFiles([second.id]).expect(200);
      expect((await underTest())?.problemFiles).toEqual(files.slice(1));
      await fixes("l-3", "tags.txt", "3\n");
      expect(await validated("tags")).toMatchObject({ state: "merging", problem: null, problemFiles: [] });
    });

    it("changes nothing when a file is unknown, too many are sent, the text is missing or the start fails", async () => {
      // Arrange
      await work("tags");
      await take("tags");
      const { id: fileId } = await upload("prix.pdf");
      const before = await underTest();

      // Act, Assert
      expect(problemOf(await sendFiles([fileId, "00000000-0000-4000-8000-000000000000"]).expect(400)).code).toBe("attachment_unknown");
      await sendFiles(Array.from({ length: 6 }, () => fileId)).expect(400);
      await sendFiles(["not-an-id"]).expect(400);
      await sendFiles([fileId], " ").expect(400);
      expect(ctx.launches).toEqual([]);
      ctx.answerLaunch(() => Promise.reject(new Error("boom")));
      expect(problemOf(await sendFiles([fileId]).expect(502)).code).toBe("launch_failed");
      expect(await underTest()).toEqual(before);
    });

    it("gives the recap of the fix once it is done", async () => {
      // Arrange
      await work("tags");
      await take("tags");
      await report("tags");
      const current = buildRun({ phase: "job-done", recap: { text: "Les tolérances gardent leurs décimales", commits: [] } });
      ctx.seed.session(buildSessionFile({ sessionId: "l-1", root, repo: `${root}/.git`, current, runs: [current] }));
      // Done, not read as stopped, until the branch is registered again.
      expect(await underTest()).toMatchObject({ state: "correcting", agent: "working" });

      // Act
      await tick();

      // Assert
      expect(await underTest()).toMatchObject({ state: "retest", problem: "Les décimales sont perdues", fix: "Les tolérances gardent leurs décimales" });
    });

    it("lists it on the branch's ticket, which stays in « Review » with its own session, and makes no ticket of its own", async () => {
      // Arrange
      await work("tags");
      ticket("tags");
      await take("tags");

      // Act
      await report("tags");

      // Assert
      const { status, sessionId, history } = await ticketNow();
      expect({ status, sessionId }).toEqual({ status: "review", sessionId: "s-tags" });
      expect(history.at(-1)).toMatchObject({ kind: "session", from: null, to: "l-1", reason: "test" });
      expect((JSON.parse(readFileSync(join(root, ".planning/tickets.json"), "utf8")) as { tickets: unknown[] }).tickets).toHaveLength(1);
      await fixes("l-1", "tags.txt", "2\n");
      expect((await ticketNow()).status).toBe("review");
    });

    it("keeps the work's session through an update and a fix, its ticket « Mergé » once landed", async () => {
      // Arrange
      await work("tags");
      landing("add", pathOf("tags"), "--base", "main", "--changelog", "Ajouté — Le filtre par tag.");
      ticket("tags");
      onBase("app.txt", "moved\n");
      onBase(".planning/changelog.md", "# Changelog\n");
      await take("tags");
      expect((await entryOf("tags"))?.sessionId).toBe("s-tags");
      await report("tags");
      await fixes("l-1", "tags.txt", "2\n");
      expect((await entryOf("tags"))?.sessionId).toBe("s-tags");
      await validated("tags");

      const before = (await ticketNow()).history.length;

      // Act: landed while a read of the tickets is under way, git having said what landed before it did.
      whileLinksRead.current = () => {
        whileLinksRead.current = () => undefined;
        onBase(".planning/changelog.md", "# Changelog\n\n## 1.0 — 2026-11-23\n- Ajouté — Le filtre par tag.\n");
        landing("land", "tags", "--yes");
      };
      expect(await ticketNow()).toMatchObject({ status: "review", stall: null, landingWorktree: "tags" });
      expect(await ticketNow()).toMatchObject({ status: "done", stall: null });
      expect((await ticketNow()).history.slice(before).map((h) => h.kind)).toEqual(["landed"]);

      // Assert: at once, before the next tick.
      expect(await underTest()).toBeNull();
      await session("l-2", root, "job-done");
      await tick();
      expect(await ticketNow()).toMatchObject({ status: "done", stall: null, sessionId: "s-tags" });
      const { sessions } = sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body);
      expect(sessions.find((s) => s.id === "s-tags")?.landedBy).toBe("l-2");
    });

    it("takes a correction sent from the ticket's card as a problem found", async () => {
      // Arrange
      await work("tags");
      ticket("tags");
      await take("tags");
      await ticketNow();

      // Act
      const moved = await request(ctx.app).post(`/v1/projects/${id}/tickets/4/move`).send({ status: "building", action: "correct", text: "Le filtre se vide" }).expect(200);

      // Assert
      expect((moved.body as { status: string }).status).toBe("review");
      expect(ctx.resumes).toEqual([]);
      expect(await underTest()).toMatchObject({ state: "correcting", problem: "Le filtre se vide" });
    });

    it("leaves a fix that stopped to the person, who validates, sends another or abandons", async () => {
      // Arrange
      await work("tags");
      await take("tags");
      await report("tags");
      await session("l-1", root, "stopped");

      // Act
      await tick();

      // Assert
      expect(await underTest()).toMatchObject({ state: "correcting", agent: "stopped", passes: 1 });
      expect(await report("tags", "Autrement")).toMatchObject({ state: "correcting", sessionId: "l-2" });
      await session("l-2", root, "stopped");
      expect((await validated("tags")).state).toBe("merging");
    });

    it("is read before « Validé » when its fix asks a review", async () => {
      // Arrange
      await work("tags");
      await take("tags");
      await report("tags");
      await fixes("l-1", "tags.txt", "2\n");
      const file = join(root, ".git/selo/landings/tags.json");
      writeFileSync(file, JSON.stringify({ ...(JSON.parse(readFileSync(file, "utf8")) as object), review: { kind: "functional", reason: null, points: [] } }));

      // Act, Assert
      expect((await entryOf("tags"))?.isHeld).toBe(true);
      expect(problemOf(await post("tags", "validate").expect(409)).code).toBe("landing_held");
      expect((await underTest())?.state).toBe("retest");
    });

    it("changes nothing when it cannot start, nor without a test, a text or a free checkout", async () => {
      // Arrange
      await work("tags");
      await work("export");
      expect(problemOf(await post("tags", "problem", { text: "x" }).expect(409)).code).toBe("branch_not_under_test");
      await take("tags");
      const before = await underTest();

      // Act, Assert
      expect(problemOf(await post("export", "problem", { text: "x" }).expect(409)).code).toBe("branch_not_under_test");
      await post("tags", "problem", { text: "  " }).expect(400);
      await post("tags", "problem", { text: "x".repeat(2001) }).expect(400);
      await setCli(false);
      expect(problemOf(await post("tags", "problem", { text: "x" }).expect(409)).code).toBe("cli_launch_off");
      await setCli(true);
      ctx.answerLaunch(() => Promise.reject(new Error("boom")));
      expect(problemOf(await post("tags", "problem", { text: "x" }).expect(502)).code).toBe("launch_failed");
      await session("s-free", root, "working");
      expect(problemOf(await post("tags", "problem", { text: "x" }).expect(409)).code).toBe("checkout_session_working");
      expect(await underTest()).toEqual(before);
    });
  });
});
