import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { EVENTS_TITLE } from "../../src/features/sessions/sessions.orchestrators.js";
import { createSessionLandingRepository } from "../../src/features/sessions/sessions.repository.js";
import { sessionsListSchema } from "../../src/features/sessions/sessions.schema.js";
import { sessionLaunches, sessionNames, sessionOrchestrators } from "../../src/features/sessions/sessions.table.js";
import { buildExportBlueprint, buildProjectFile, buildRun, buildSessionFile } from "../factories.js";
import { createTestContext } from "../setup.js";

// `session` BR-75: the title the API gives every session it lists.

const slash = (path: string) => path.replace(/\\/g, "/");

describe("session title on the sessions list", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let root: string;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
    root = slash(ctx.code.repo("ledger-api"));
    ctx.seed.project(buildProjectFile({ root }));
  });

  const titleOf = async (id: string): Promise<string | undefined> => {
    const res = await request(ctx.app).get("/v1/sessions").expect(200);
    return sessionsListSchema.parse(res.body).sessions.find((s) => s.id === id)?.title;
  };
  const seed = (overrides: Parameters<typeof buildSessionFile>[0] = {}) => {
    const file = buildSessionFile({ root, ...overrides });
    ctx.seed.session(file);
    return file;
  };
  const name = (sessionId: string, text: string) => ctx.db.insert(sessionNames).values({ sessionId, name: text, updatedAt: new Date() });
  const ticket = (id: number, title: string, fields: { sessionId?: string; handedAt?: string; history?: { at: string; kind: string; to: string }[] } = {}) => ({
    id, type: "dev", status: "in_progress", isStatusManual: false, title, fields: { description: "" }, estimate: null, intake: "manual", rawText: null, suggestedType: null,
    source: null, createdAt: "2026-11-01T10:00:00.000Z", handedAt: fields.handedAt ?? null, sessionId: fields.sessionId ?? null, landed: null, researchSessionId: null,
    history: (fields.history ?? []).map((h) => ({ ...h, from: null })),
  });
  const writeTickets = (at: string, tickets: unknown[]) => {
    mkdirSync(join(at, ".planning"), { recursive: true });
    writeFileSync(join(at, ".planning/tickets.json"), JSON.stringify({ next: 100, tickets }));
  };
  const landing = (sessionId: string, worktree: string) =>
    createSessionLandingRepository(ctx.db).save({ sessionId, worktree, worktreePath: `/w/${worktree}`, sha: "abc1234", landedSessionId: null, developingSessionId: null, changelog: null, subject: null, linkedAt: new Date() });

  it("gives a plain session its first request, cleaned", async () => {
    // Arrange
    const file = seed({ current: buildRun({ request: "/selo-flow:pilot Ajoute un filtre par branche. Et un tri. --questions none" }) });

    // Act, Assert
    expect(await titleOf(file.sessionId)).toBe("Ajoute un filtre par branche.");
  });

  it("keeps the first request after a reply, so that a reply never renames the session", async () => {
    // Arrange
    const first = buildRun({ request: "Corrige le tri des sessions", since: "2026-11-01T10:00:00.000Z", phase: "turn-ended" });
    const reply = buildRun({ request: "oui", since: "2026-11-01T11:00:00.000Z" });
    const file = seed({ current: reply, runs: [first, reply] });

    // Act, Assert
    expect(await titleOf(file.sessionId)).toBe("Corrige le tri des sessions");
  });

  it("skips Selo Ops' own prompt for its first request", async () => {
    // Arrange
    const events = buildRun({ request: `${EVENTS_TITLE}\n- child done`, since: "2026-11-01T10:00:00.000Z", phase: "turn-ended" });
    const own = buildRun({ request: "Prépare la version 2.4", since: "2026-11-01T11:00:00.000Z" });
    const file = seed({ current: own, runs: [events, own] });

    // Act, Assert
    expect(await titleOf(file.sessionId)).toBe("Prépare la version 2.4");
  });

  it("takes an orchestrator's launch request over its runs'", async () => {
    // Arrange
    const file = seed({ current: buildRun({ request: "You orchestrate the work…" }) });
    await ctx.db.insert(sessionOrchestrators).values({ sessionId: file.sessionId, request: "Prépare la version 2.4", launchedAt: new Date() });

    // Act, Assert
    expect(await titleOf(file.sessionId)).toBe("Prépare la version 2.4");
  });

  it("takes the title of the blueprint its runs name, from the export's blueprints", async () => {
    // Arrange
    ctx.seed.project(buildProjectFile({ root, blueprints: [buildExportBlueprint({ name: "2026-12-10-session-title", title: "Session title" })] }));
    const file = seed({ current: buildRun({ request: "/selo-flow:build .planning/blueprints/2026-12-10-session-title.md", blueprint: "2026-12-10-session-title" }) });

    // Act, Assert
    expect(await titleOf(file.sessionId)).toBe("Session title");
  });

  it("goes on to the request when no blueprint of the export bears the name its runs give", async () => {
    // Arrange
    const file = seed({ current: buildRun({ request: "Construis le blueprint", blueprint: "2026-12-10-gone" }) });

    // Act, Assert
    expect(await titleOf(file.sessionId)).toBe("Construis le blueprint");
  });

  it("names a landing « Merge {worktree} », and a release train « Merge {first} +{n−1} »", async () => {
    // Arrange
    const single = seed({ current: buildRun({ request: "Land the worktree due-date on the base branch: when the project has scripts/land.mjs" }) });
    const train = seed({ current: buildRun({ request: "Land the release train size-guide +2: the worktrees size-guide, due-date, tags" }) });
    await landing(single.sessionId, "due-date");
    await landing(train.sessionId, "size-guide");

    // Act, Assert
    expect(await titleOf(single.sessionId)).toBe("Merge due-date");
    expect(await titleOf(train.sessionId)).toBe("Merge size-guide +2");
  });

  it("gives a session linked to a ticket its number and title", async () => {
    // Arrange
    const file = seed();
    writeTickets(root, [ticket(12, "Filtre par branche", { sessionId: file.sessionId, handedAt: "2026-11-02T10:00:00.000Z" })]);

    // Act, Assert
    expect(await titleOf(file.sessionId)).toBe("#12 Filtre par branche");
  });

  it("links the session to the ticket that recorded it last", async () => {
    // Arrange
    const file = seed();
    writeTickets(root, [
      ticket(12, "Filtre par branche", { sessionId: file.sessionId, handedAt: "2026-11-02T10:00:00.000Z" }),
      ticket(13, "Tri des sessions", { history: [{ at: "2026-11-03T10:00:00.000Z", kind: "session", to: file.sessionId }] }),
    ]);

    // Act, Assert
    expect(await titleOf(file.sessionId)).toBe("#13 Tri des sessions");
  });

  it("links nothing once the ticket is deleted, and reads the file again when it changes", async () => {
    // Arrange
    const file = seed({ current: buildRun({ request: "Ajoute le filtre" }) });
    writeTickets(root, [ticket(12, "Filtre par branche", { sessionId: file.sessionId, handedAt: "2026-11-02T10:00:00.000Z" })]);
    expect(await titleOf(file.sessionId)).toBe("#12 Filtre par branche");

    // Act
    writeTickets(root, [ticket(14, "Une autre fiche plus longue que la précédente")]);

    // Assert
    expect(await titleOf(file.sessionId)).toBe("Ajoute le filtre");
  });

  it("links a session of another project to the ticket handed on to it (`ticket` BR-19)", async () => {
    // Arrange
    const target = slash(ctx.code.repo("atelier-web"));
    ctx.seed.project(buildProjectFile({ root: target, manifest: { name: "atelier-web" } }));
    const file = seed({ root: target });
    writeTickets(root, [ticket(31, "Bouton d'export", { sessionId: file.sessionId, handedAt: "2026-11-02T10:00:00.000Z" })]);

    // Act, Assert
    expect(await titleOf(file.sessionId)).toBe("#31 Bouton d'export");
  });

  it("reads an unreadable tickets file as no ticket, never failing the list", async () => {
    // Arrange
    const file = seed({ current: buildRun({ request: "Ajoute le filtre" }) });
    mkdirSync(join(root, ".planning"), { recursive: true });
    writeFileSync(join(root, ".planning/tickets.json"), "{ not json");

    // Act, Assert
    expect(await titleOf(file.sessionId)).toBe("Ajoute le filtre");
  });

  it("takes the name first, prefixed with its ticket's number unless it holds it", async () => {
    // Arrange
    const plain = seed();
    const tagged = seed();
    const landed = seed({ current: buildRun({ request: "Land the worktree due-date on the base branch: …" }) });
    writeTickets(root, [
      ticket(12, "Filtre par branche", { sessionId: plain.sessionId, handedAt: "2026-11-02T10:00:00.000Z" }),
      ticket(13, "Tri", { sessionId: tagged.sessionId, handedAt: "2026-11-02T10:00:00.000Z" }),
    ]);
    await name(plain.sessionId, "Refonte du filtre");
    await name(tagged.sessionId, "Fix #13 du tri");
    await name(landed.sessionId, "Livraison du jour");
    await landing(landed.sessionId, "due-date");

    // Act, Assert
    expect(await titleOf(plain.sessionId)).toBe("#12 Refonte du filtre");
    expect(await titleOf(tagged.sessionId)).toBe("Fix #13 du tri");
    expect(await titleOf(landed.sessionId)).toBe("Livraison du jour");
  });

  it("cuts a long name at a word within 60 characters", async () => {
    // Arrange
    const file = seed();
    await name(file.sessionId, "Refonte complète du header et de la navigation principale du site web");

    // Act, Assert
    expect(await titleOf(file.sessionId)).toBe("Refonte complète du header et de la navigation principale…");
  });

  it("gives a launched session the export has not seen yet its launch request, cleaned", async () => {
    // Arrange
    await ctx.db.insert(sessionLaunches).values({ sessionId: "launched-1", jobId: "job-1", folder: root, request: "/selo-flow:fastlane Ajoute un export CSV --questions none", launchedAt: ctx.clock.now() });

    // Act, Assert
    expect(await titleOf("launched-1")).toBe("Ajoute un export CSV");
  });

  it("links a session to the ticket it researched (`researchSessionId`)", async () => {
    // Arrange
    const file = seed({ current: buildRun({ request: "Analyse le ticket" }) });
    writeTickets(root, [{ ...ticket(21, "Export CSV"), researchSessionId: file.sessionId }]);

    // Act, Assert
    expect(await titleOf(file.sessionId)).toBe("#21 Export CSV");
  });

  it("keeps a name holding « #n » unprefixed on a landing linked to that ticket", async () => {
    // Arrange
    const file = seed({ current: buildRun({ request: "Land the worktree due-date on the base branch: …" }) });
    writeTickets(root, [ticket(12, "Filtre par branche", { sessionId: file.sessionId, handedAt: "2026-11-02T10:00:00.000Z" })]);
    await name(file.sessionId, "#12 Livraison du filtre");
    await landing(file.sessionId, "due-date");

    // Act, Assert
    expect(await titleOf(file.sessionId)).toBe("#12 Livraison du filtre");
  });

  it("reads an empty first request as BR-10 says", async () => {
    // Arrange
    const file = seed({ current: buildRun({ request: "" }) });

    // Act, Assert
    expect(await titleOf(file.sessionId)).toBe("Demande non lisible dans l’export");
  });
});
