import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExportRun } from "../../src/features/sessions/sessions.export.js";
import { createSessionLandingRepository } from "../../src/features/sessions/sessions.repository.js";
import { reflectionSchema, sessionsListSchema } from "../../src/features/sessions/sessions.schema.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { BUG_MONITOR_ROOT, createTestContext } from "../setup.js";

// `reflection` BR-01 to BR-05, sessions-live FR-212, FR-213: a merged work's reflection, sent to its own session only when
// it met a blocking point (a fake launcher here: the replies are recorded resumes, never `claude`), its proposals settled.

const WORK = "4a5b6c7d-8e9f-4a0b-9c1d-2e3f4a5b6c7d";
const TWIN = "6c7d8e9f-0a1b-4c2d-9e3f-4a5b6c7d8e9f";
const LANDING = "5b6c7d8e-9f0a-4b1c-8d2e-3f4a5b6c7d8e";
const DEV_ID = "8e1d4c27-0b3a-4f65-a9d2-c7e0b5f81a46";
const WORKTREE = "fix-menu";
const SHA = "a1b2c3d";
const slash = (path: string) => path.replace(/\\/g, "/");
const BLOCK = {
  work: WORKTREE,
  retro: ".planning/retros/2026-12-14-fix-menu.md",
  commit: "3f2a91c",
  blockers: [{ what: "Une question t'a attendu 12 min", cause: "La réponse était dans la fiche." }],
  done: [{ destination: "memory", file: ".claude/rules/memory.md", text: "Le menu se lit par service." }],
  proposals: [
    { scope: "project", file: "web/CLAUDE.md", title: "Relire la fiche avant de demander", text: "Le travail relit la fiche de la page.", change: "+- Read the page's sheet first." },
    { scope: "plugin", file: "skills/fastlane/SKILL.md", title: "Fiches avant toute question", text: "Avant toute question, relire les fiches.", change: "+- Before any question, read the sheets." },
  ],
  extra: "dropped",
};

describe("a work's reflection", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let root: string;
  let id: string;

  beforeAll(async () => {
    ctx = await createTestContext({ replyStopPoll: { intervalMs: 5, attempts: 5 } });
  });

  beforeEach(async () => {
    await ctx.reset();
    root = slash(ctx.code.repo("kookiz", "develop"));
    id = rootKeyOf(root);
    ctx.seed.project(buildProjectFile({ root, branch: "develop", baseBranch: "develop" }));
    write("selo.yaml", "selo: 3.10.0\nname: kookiz\nbase_branch: develop\n");
    ctx.clock.set("2026-12-14T12:00:00.000Z");
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
    // Past the first tick ever, which takes what merged before as history.
    await ctx.db.insert(appSettings).values({ key: "reflections", value: { records: {}, seen: {} } });
  });

  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  const pathOf = (worktree = WORKTREE) => `${root}/.claude/worktrees/${worktree}`;
  const read = async (key: string) => (await ctx.db.select().from(appSettings).where(eq(appSettings.key, key)))[0]?.value;
  // The work's session in its worktree, its runs as given, its transcript's last message of Claude `text`.
  const work = (runs: Partial<ExportRun>[] = [{}], text: string | null = null, status = "ended") => {
    write(`.git/worktrees/${WORKTREE}/gitdir`, `${pathOf()}/.git\n`);
    mkdirSync(pathOf(), { recursive: true });
    ctx.seed.project(buildProjectFile({ root: pathOf(), repo: `${root}/.git`, branch: `claude/${WORKTREE}`, baseBranch: "develop" }));
    const built = runs.map((r, i) => buildRun({ id: `run-${String(i)}`, flow: "pilot", skill: "build", phase: "job-done", since: `2026-12-14T${String(9 + i).padStart(2, "0")}:00:00.000Z`, commits: [{ sha: SHA, subject: "fix(menu): allergens" }], ...r }));
    const lines = text === null ? [] : [{ type: "assistant", timestamp: "2026-12-14T12:30:00.000Z", message: { id: "msg_1", role: "assistant", content: [{ type: "text", text }] } }];
    const transcriptPath = ctx.seed.transcript("work", WORK, [{ type: "user", timestamp: "2026-12-14T12:20:00.000Z", message: { role: "user", content: "/selo-flow:reflect" } }, ...lines]);
    ctx.seed.session(buildSessionFile({ sessionId: WORK, root: pathOf(), repo: `${root}/.git`, status, transcriptPath, current: built.at(-1), runs: [...built].reverse() }));
  };
  // A landing session of the worktree, ended, its entry gone: the work merged.
  const landed = async () => {
    ctx.seed.session(buildSessionFile({ sessionId: LANDING, root, status: "ended", writtenAt: "2026-12-14T11:30:00.000Z", current: buildRun({ phase: "job-done" }) }));
    await createSessionLandingRepository(ctx.db).save({ sessionId: LANDING, worktree: WORKTREE, worktreePath: pathOf(), sha: SHA, landedSessionId: WORK, developingSessionId: WORK, changelog: null, subject: "fix(menu): allergens", baseBranch: "develop", linkedAt: new Date("2026-12-14T11:10:00.000Z") });
  };
  const tick = async () => ctx.watch().tick();
  const summaries = async () => sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body).reflections;
  const blocked = [{ trail: [{ at: "2026-12-14T09:00:00.000Z", skill: "build", step: null, substep: null, phase: "working" as const }, { at: "2026-12-14T09:10:00.000Z", skill: "build", step: null, substep: null, phase: "awaiting-answer" as const }, { at: "2026-12-14T09:22:00.000Z", skill: "build", step: null, substep: null, phase: "working" as const }], question: "Le menu du soir compte-t-il ?", updatedAt: "2026-12-14T09:30:00.000Z" }];

  it("sends nothing to a work that met no blocking point, and reads « Réflexion : rien »", async () => {
    // Arrange
    work();
    await landed();

    // Act
    await tick();

    // Assert
    expect(ctx.resumes).toEqual([]);
    expect(await summaries()).toEqual([{ sessionId: WORK, projectId: `${root}/.git`, state: "none", blockerCount: 0, waitingCount: 0 }]);
  });

  it("sends nothing while the project's « Réflexion » is « Non », and shows none", async () => {
    // Arrange
    write(".claude/settings.local.json", JSON.stringify({ env: { SELO_REFLECTION: "off" } }));
    work(blocked);
    await landed();

    // Act
    await tick();

    // Assert
    expect(ctx.resumes).toEqual([]);
    expect(await summaries()).toEqual([]);
  });

  it("sends nothing to a work merged before Selo Ops followed the reflections", async () => {
    // Arrange
    await ctx.db.delete(appSettings).where(eq(appSettings.key, "reflections"));
    work(blocked);
    await landed();

    // Act
    await tick();
    await tick();

    // Assert
    expect(ctx.resumes).toEqual([]);
    expect(await summaries()).toEqual([]);
  });

  it("sends nothing before the merge, then the reflect prompt with each blocking point, once, to the work's own session", async () => {
    // Arrange
    work([
      { ...blocked[0]!, trail: [...blocked[0]!.trail, { at: "2026-12-14T09:25:00.000Z", skill: "build", step: null, substep: null, phase: "stopped" }], error: "Tests rouges" },
      { request: "/selo-flow:pilot fix Renommer; src/a.ts:12 — Garder --review --worktree fix-menu --questions none" },
    ]);
    await tick();
    expect(ctx.resumes).toEqual([]);
    await landed();

    // Act
    await tick();
    await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
    await vi.waitFor(async () => expect(((await read("reflections")) as { records: Record<string, { state: string }> }).records[WORK]?.state).toBe("sent"));
    await tick();

    // Assert
    expect(ctx.resumes).toHaveLength(1);
    expect(ctx.resumes[0]?.sessionId).toBe(WORK);
    expect(ctx.resumes[0]?.prompt).toBe(
      "/selo-flow:reflect fix-menu Une question t'a attendu 12 min : « Le menu du soir compte-t-il ? » ; La session s'est arrêtée : Tests rouges ; Corrections demandées en review : Renommer; src/a.ts:12 — Garder",
    );
    expect(await summaries()).toEqual([{ sessionId: WORK, projectId: `${root}/.git`, state: "running", blockerCount: 3, waitingCount: 0 }]);
  });

  it("gathers a permission seen while it waited, once", async () => {
    // Arrange
    work([{ phase: "working" }], null, "live");
    ctx.seed.pending({ schemaVersion: 1, stamp: "0b9c8d7e-6f5a-4b3c-8d2e-1f0a9b8c7d6e", kind: "permission", sessionId: WORK, at: "2026-12-14T11:58:00.000Z", waiting: true, waitUntil: "2026-12-14T13:00:00.000Z", toolName: "Bash", summary: "git push" });
    await tick();
    await tick();
    ctx.seed.unpending("0b9c8d7e-6f5a-4b3c-8d2e-1f0a9b8c7d6e");
    work([{}]);
    await landed();
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: false } }).expect(200);

    // Act
    await tick();

    // Assert
    const due = ((await read("reflections")) as { records: Record<string, { state: string; known: string[] }> }).records[WORK];
    expect(due).toMatchObject({ state: "due", known: ["Une permission a été demandée : git push"] });
  });

  it("reads the reflection once its turn ended, unknown keys dropped, and notifies the centre only", async () => {
    // Arrange
    work(blocked);
    await landed();
    await tick();
    await vi.waitFor(async () => expect(((await read("reflections")) as { records: Record<string, { state: string }> }).records[WORK]?.state).toBe("sent"));
    work([...blocked, { request: "/selo-flow:reflect fix-menu …", skill: null, since: "2026-12-14T12:10:00.000Z" }], `Voici.\n\n\`\`\`reflection\n${JSON.stringify(BLOCK)}\n\`\`\``);

    // Act
    await tick();

    // Assert
    const reflection = reflectionSchema.parse((await request(ctx.app).get(`/v1/sessions/${WORK}/reflection`).expect(200)).body);
    expect(reflection).toMatchObject({ state: "done", retro: BLOCK.retro, commit: BLOCK.commit, blockers: BLOCK.blockers, done: BLOCK.done });
    expect(reflection.proposals.map((p) => [p.scope, p.status])).toEqual([["project", "waiting"], ["plugin", "waiting"]]);
    expect(JSON.stringify(await read("reflections"))).not.toContain("dropped");
    expect(await summaries()).toEqual([{ sessionId: WORK, projectId: `${root}/.git`, state: "done", blockerCount: 1, waitingCount: 2 }]);
    const { notifications } = (await request(ctx.app).get("/v1/notifications").expect(200)).body as { notifications: { title: string }[] };
    expect(notifications.map((n) => n.title)).toEqual([expect.stringContaining("2 améliorations à valider")]);
    expect(ctx.pushes).toEqual([]);
  });

  it.each([
    ["a broken block", "```reflection\n{not json\n```"],
    ["a path out of the project", `\`\`\`reflection\n${JSON.stringify({ ...BLOCK, proposals: [{ ...BLOCK.proposals[0], file: "../other/CLAUDE.md" }] })}\n\`\`\``],
    ["an absolute path", `\`\`\`reflection\n${JSON.stringify({ ...BLOCK, done: [{ ...BLOCK.done[0], file: "C:/Users/me/.claude/CLAUDE.md" }] })}\n\`\`\``],
    ["no block", "Fini."],
  ])("shows no reflection from %s, and frees its worktree", async (_label, text) => {
    // Arrange
    work(blocked);
    await landed();
    await tick();
    await vi.waitFor(async () => expect(((await read("reflections")) as { records: Record<string, { state: string }> }).records[WORK]?.state).toBe("sent"));
    work([...blocked, { request: "/selo-flow:reflect fix-menu …", since: "2026-12-14T12:10:00.000Z" }], text);

    // Act
    await tick();

    // Assert
    expect((await request(ctx.app).get(`/v1/sessions/${WORK}/reflection`)).status).toBe(404);
    expect(await summaries()).toEqual([]);
  });

  describe("its worktree", () => {
    it("is kept from the cleanup while its reflection is due, its session ended", async () => {
      // Arrange
      work(blocked);
      await landed();
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: false } }).expect(200);

      // Act
      await tick();

      // Assert
      const due = ((await read("reflections")) as { records: Record<string, { state: string; folder: string }> }).records[WORK];
      expect(due).toMatchObject({ state: "due", folder: pathOf() });
      expect(ctx.resumes).toEqual([]);
    });
  });

  describe("POST /v1/sessions/{id}/reflection/proposals/{index}", () => {
    const record = (worktree: string, title: string) => ({
      projectId: id, listProjectId: `${root}/.git`, worktree, folder: pathOf(worktree), title, state: "done", known: [], sentRunId: "run-0", at: "2026-12-14T12:00:00.000Z",
      result: { retro: BLOCK.retro, commit: BLOCK.commit, blockers: BLOCK.blockers, done: BLOCK.done },
      proposals: BLOCK.proposals.map((p) => ({ ...p, status: "waiting", settledAt: null, ticketId: null })),
    });
    const stored = async (records: Record<string, unknown>) => {
      await ctx.db.update(appSettings).set({ value: { records, seen: {} } }).where(eq(appSettings.key, "reflections"));
    };
    const settle = (index: number, isAccepted: boolean, session = WORK) => request(ctx.app).post(`/v1/sessions/${session}/reflection/proposals/${String(index)}`).send({ isAccepted });

    it("hands a project's change to its dev agent on « Oui », settles its waiting twin with it, and refuses a second « Oui »", async () => {
      // Arrange
      await ctx.db.insert(appSettings).values({ key: "devAgents", value: { [id]: { sessionId: DEV_ID, predecessors: [] } } });
      await stored({ [WORK]: record(WORKTREE, "Allergènes du menu"), [TWIN]: record("fix-cart", "Panier vide") });
      const before = reflectionSchema.parse((await request(ctx.app).get(`/v1/sessions/${WORK}/reflection`).expect(200)).body);

      // Act
      const res = await settle(0, true);
      const again = await settle(0, true);

      // Assert
      expect(before.proposals[0]?.alsoSeenOn).toEqual(["Panier vide"]);
      expect(res.status).toBe(200);
      expect(reflectionSchema.parse(res.body).proposals[0]).toMatchObject({ status: "accepted", settledAt: "2026-12-14T12:00:00.000Z", alsoSeenOn: [] });
      expect(JSON.stringify(await read("orchestratorEvents"))).toContain("Le travail relit la fiche de la page.");
      const twin = reflectionSchema.parse((await request(ctx.app).get(`/v1/sessions/${TWIN}/reflection`).expect(200)).body);
      expect(twin.proposals.map((p) => p.status)).toEqual(["accepted", "waiting"]);
      expect(again.status).toBe(409);
      expect((again.body as ProblemDetails).code).toBe("proposal_settled");
    });

    it("refuses « Oui » on a project's change without a dev agent, and keeps it waiting", async () => {
      // Arrange
      await stored({ [WORK]: record(WORKTREE, "Allergènes du menu") });

      // Act
      const res = await settle(0, true);

      // Assert
      expect(res.status).toBe(409);
      expect((res.body as ProblemDetails).code).toBe("no_dev_agent");
      expect(reflectionSchema.parse((await request(ctx.app).get(`/v1/sessions/${WORK}/reflection`).expect(200)).body).proposals[0]?.status).toBe("waiting");
    });

    it("creates a « Dev » ticket in Selo Ops' own project for a plugin's change on « Oui », never applying it", async () => {
      // Arrange
      const seloOps = slash(ctx.code.repo(BUG_MONITOR_ROOT));
      ctx.seed.project(buildProjectFile({ root: seloOps, manifest: { name: "selo-ops" } }));
      await stored({ [WORK]: record(WORKTREE, "Allergènes du menu") });

      // Act
      const res = await settle(1, true);

      // Assert
      expect(res.status).toBe(200);
      const settled = reflectionSchema.parse(res.body).proposals[1];
      expect(settled).toMatchObject({ status: "accepted" });
      const tickets = JSON.parse(readFileSync(join(seloOps, ".planning", "tickets.json"), "utf8")) as { tickets: { id: number; type: string; title: string; fields: { description: string } }[] };
      expect(tickets.tickets).toEqual([expect.objectContaining({ id: settled?.ticketId, type: "dev", title: "Fiches avant toute question" })]);
      expect(tickets.tickets[0]?.fields.description).toContain("skills/fastlane/SKILL.md");
    });

    it("refuses on « Non » with nothing handed nor created", async () => {
      // Arrange
      await stored({ [WORK]: record(WORKTREE, "Allergènes du menu") });

      // Act
      const res = await settle(1, false);

      // Assert
      expect(reflectionSchema.parse(res.body).proposals[1]).toMatchObject({ status: "refused", ticketId: null });
      expect(await read("orchestratorEvents")).toBeUndefined();
    });

    it("answers 404 for a session with no reflection or no such proposal", async () => {
      // Arrange
      await stored({ [WORK]: record(WORKTREE, "Allergènes du menu") });

      // Act, Assert
      expect((await settle(0, true, TWIN)).status).toBe(404);
      expect((await settle(5, true)).status).toBe(404);
    });
  });
});
