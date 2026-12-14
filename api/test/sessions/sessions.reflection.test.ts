import { describe, expect, it, vi } from "vitest";
import type { SessionFile } from "../../src/features/sessions/sessions.export.js";
import { blockersOf, createReflections, parseReflectionBlock } from "../../src/features/sessions/sessions.reflection.js";
import type { SessionsResponse } from "../../src/features/sessions/sessions.schema.js";
import type { Clock } from "../../src/shared/clock.js";
import { buildRun, buildSessionFile } from "../factories.js";

// `reflection` BR-01, BR-02: the blocking points read from the export, and the sessions a landing leaves alive so that
// their worktree waits for their reflection.

const WORK = "4a5b6c7d-8e9f-4a0b-9c1d-2e3f4a5b6c7d";
const FOLDER = "C:/code/kookiz/.claude/worktrees/fix-menu";
const stopped = (id: string) => buildRun({ id, trail: [{ at: "2026-12-14T09:00:00.000Z", skill: "build", step: null, substep: null, phase: "stopped" }] });

describe("blockersOf", () => {
  it("reads a plan's revision and leaves out a stop Selo Ops made itself", () => {
    // Arrange
    const file = buildSessionFile({ sessionId: WORK, runs: [stopped("landing-stop"), buildRun({ id: "revise", skill: "blueprint", request: "revise .planning/blueprints/x.md: Une seule étape" })] });

    // Act
    const found = blockersOf(file, new Set([`${WORK}:landing-stop`]));

    // Assert
    expect(found).toEqual(["Plan à corriger : .planning/blueprints/x.md: Une seule étape"]);
  });
});

describe("keepsAlive", () => {
  const clock: Clock = { now: () => new Date("2026-12-14T12:00:00.000Z") };
  const reflectionsOf = (file: SessionFile, store: unknown, setting = "notes") => {
    const values = new Map<string, unknown>([["reflections", store]]);
    return createReflections({
      appSettings: { read: (key: string) => Promise.resolve(values.get(key)), write: (key: string, value: unknown) => Promise.resolve(void values.set(key, value)) },
      opsExport: { read: () => ({ sessions: [file] }) },
      sessions: { reply: () => Promise.resolve(), lastExchange: () => Promise.reject(new Error("unused")) },
      projectIdOf: () => "kookiz",
      reflectionOf: () => Promise.resolve(setting),
      devAgents: { handOff: () => Promise.resolve() },
      tickets: { create: () => ({ id: 1 }) },
      seloOps: () => null,
      notify: () => Promise.resolve(),
      selfStops: () => Promise.resolve(new Set<string>()),
      isHeld: () => Promise.resolve(false),
      clock,
    } as unknown as Parameters<typeof createReflections>[0]);
  };
  const blocked = buildSessionFile({ sessionId: WORK, runs: [stopped("r1")] });
  const clean = buildSessionFile({ sessionId: WORK, runs: [buildRun({ id: "r1" })] });
  const empty = { records: {}, seen: {} };
  const record = (state: string) => ({ records: { [WORK]: { projectId: "kookiz", listProjectId: "kookiz", worktree: "fix-menu", folder: FOLDER, title: "t", state, known: [], sentRunId: null, at: "x", result: null, proposals: [] } }, seen: {} });
  const s = { id: WORK, folder: FOLDER };

  it.each([
    ["a work with a blocking point", blocked, empty, "notes", true],
    ["a work with none", clean, empty, "notes", false],
    ["a work with one seen live only", clean, { records: {}, seen: { [WORK]: { "p:1": "Une permission" } } }, "notes", true],
    ["a project whose « Réflexion » is « Non »", blocked, empty, "off", false],
    ["a reflection due, not sent yet", clean, record("due"), "notes", true],
    ["a reflection sent", blocked, record("sent"), "notes", false],
    ["before Selo Ops followed the reflections", blocked, undefined, "notes", false],
  ])("for %s", async (_label, file, store, setting, expected) => {
    // Act, Assert
    expect(await reflectionsOf(file, store, setting).keepsAlive(s)).toBe(expected);
  });
});

// `reflection` BR-03, BR-04: the block is the model's text, read as untrusted.
describe("parseReflectionBlock", () => {
  const BLOCK = {
    work: "fix-menu",
    retro: ".planning/retros/2026-12-14-fix-menu.md",
    commit: "3f2a91c",
    blockers: [{ what: "Une question", cause: "La fiche" }],
    done: [{ destination: "debt", file: ".planning/technical-debt.md", text: "Dette notée" }],
    proposals: [{ scope: "project", file: "web/CLAUDE.md", title: "Relire", text: "Relire la fiche.", change: "+- Read." }],
  };
  const withFile = (file: string) => JSON.stringify({ ...BLOCK, proposals: [{ ...BLOCK.proposals[0], file }] });

  it("reads a well-formed block", () => {
    expect(parseReflectionBlock(JSON.stringify(BLOCK))?.done).toEqual(BLOCK.done);
  });

  it.each([
    ["an absolute path", withFile("/etc/passwd")],
    ["a drive path", withFile("C:/Users/me/CLAUDE.md")],
    ["a path climbing out", withFile("web/../../other/CLAUDE.md")],
    ["git's own folder", withFile(".git/hooks/pre-commit")],
    ["a secrets file", withFile("api/.env.local")],
    ["a settings file", withFile(".claude/settings.local.json")],
    ["a home path", withFile("~/.claude/CLAUDE.md")],
    ["a note in another file", JSON.stringify({ ...BLOCK, done: [{ ...BLOCK.done[0], file: "web/CLAUDE.md" }] })],
    ["a malformed block", "{not json"],
    ["a missing key", JSON.stringify({ ...BLOCK, commit: undefined })],
    ["an oversized block", JSON.stringify({ ...BLOCK, padding: "x".repeat(100_001) })],
  ])("refuses %s", (_label, body) => {
    expect(parseReflectionBlock(body)).toBeNull();
  });
});

// `reflection` BR-01, BR-02: the tick over a list, on a store kept in memory.
describe("tick", () => {
  const LANDING = "5b6c7d8e-9f0a-4b1c-8d2e-3f4a5b6c7d8e";
  const blocked = buildSessionFile({ sessionId: WORK, runs: [stopped("r1")] });
  const harness = (store: unknown, { reply = () => Promise.resolve(), setting = "notes", text = "" }: { reply?: () => Promise<void>; setting?: string; text?: string } = {}) => {
    let now = Date.parse("2026-12-14T12:00:00.000Z");
    const values = new Map<string, unknown>([["reflections", store]]);
    const replies: string[] = [];
    const reflections = createReflections({
      appSettings: { read: (key: string) => Promise.resolve(values.get(key)), write: (key: string, value: unknown) => Promise.resolve(void values.set(key, value)) },
      opsExport: { read: () => ({ sessions: [blocked] }) },
      sessions: {
        reply: (id: string) => {
          replies.push(id);
          return reply();
        },
        lastExchange: () => Promise.resolve({ page: { messages: [{ role: "claude", parts: [{ kind: "text", text }] }] } }),
      },
      projectIdOf: () => "kookiz",
      reflectionOf: () => Promise.resolve(setting),
      devAgents: { handOff: () => Promise.resolve() },
      tickets: { create: () => ({ id: 1 }) },
      seloOps: () => null,
      notify: () => Promise.resolve(),
      selfStops: () => Promise.resolve(new Set<string>()),
      isHeld: () => Promise.resolve(false),
      clock: { now: () => new Date(now) },
    } as unknown as Parameters<typeof createReflections>[0]);
    const work = { id: WORK, folder: FOLDER, title: "Menu", projectId: "kookiz", isArchived: false, replyBlock: null, runId: "r1", state: "job-done", waits: [], landingWorks: [] };
    const landing = { ...work, id: LANDING, folder: "C:/code/kookiz", runId: "l1", landingWorks: [{ sessionId: WORK, worktree: "fix-menu", step: "merged", reason: null }] };
    const listOf = (w: Record<string, unknown> = {}) => ({ sessions: [{ ...work, ...w }, landing], projects: [] }) as unknown as SessionsResponse;
    const records = () => (values.get("reflections") as { records: Record<string, { state: string; tries: number; result: { done: unknown[] } | null }> }).records;
    return { reflections, listOf, records, replies, values, later: (ms: number) => (now += ms) };
  };
  const empty = { records: {}, seen: {} };
  const recordOf = (state: string, extra: Record<string, unknown> = {}) => ({ projectId: "kookiz", listProjectId: "kookiz", worktree: "fix-menu", folder: FOLDER, title: "Menu", state, known: ["Erreur"], sentRunId: null, at: "2026-12-14T12:00:00.000Z", result: null, proposals: [], ...extra });

  it("records a work merged with a blocking point as due, sends it once, and gives it among those reflecting", async () => {
    // Arrange
    const h = harness(empty);

    // Act
    const reflecting = await h.reflections.tick(h.listOf());
    await vi.waitFor(() => expect(h.records()[WORK]?.state).toBe("sent"));
    await h.reflections.tick(h.listOf());

    // Assert
    expect(reflecting).toEqual(new Set([WORK]));
    expect(h.replies).toEqual([WORK]);
  });

  it("never reflects the retro's own landing: a work recorded once is never recorded nor sent again", async () => {
    // Arrange
    const h = harness({ records: { [WORK]: recordOf("done") }, seen: {} });

    // Act
    const reflecting = await h.reflections.tick(h.listOf());

    // Assert
    expect(reflecting).toEqual(new Set());
    expect(h.replies).toEqual([]);
    expect(h.records()[WORK]?.state).toBe("done");
  });

  it("sends again a minute after a failed reply, then gives it up after five", async () => {
    // Arrange
    const h = harness(empty, { reply: () => Promise.reject(new Error("held_elsewhere")) });
    await h.reflections.tick(h.listOf());
    await vi.waitFor(() => expect(h.records()[WORK]).toMatchObject({ state: "due", tries: 1 }));

    // Act
    await h.reflections.tick(h.listOf());
    const early = h.replies.length;
    for (let i = 2; i <= 5; i++) {
      h.later(61_000);
      await h.reflections.tick(h.listOf());
      await vi.waitFor(() => expect(h.records()[WORK]?.tries).toBe(i));
      await vi.waitFor(() => expect(h.records()[WORK]?.state).not.toBe("sent"));
    }

    // Assert
    expect(early).toBe(1);
    expect(h.replies).toHaveLength(5);
    expect(h.records()[WORK]?.state).toBe("failed");
    expect(await h.reflections.dueFolders()).toEqual([]);
  });

  it("gives up a reflection whose session was archived, and frees its folder", async () => {
    // Arrange
    const h = harness({ records: { [WORK]: recordOf("due") }, seen: {} });

    // Act
    const reflecting = await h.reflections.tick(h.listOf({ isArchived: true, replyBlock: "archived" }));

    // Assert
    expect(reflecting).toEqual(new Set());
    expect(h.records()[WORK]?.state).toBe("failed");
    expect(await h.reflections.dueFolders()).toEqual([]);
    expect(h.replies).toEqual([]);
  });

  it.each([
    ["due, its session never idle", "due", { replyBlock: "waiting" }],
    ["sent, its run never ended", "sent", { state: "working", runId: "r2" }],
  ])("gives up a reflection %s past a day", async (_label, state, session) => {
    // Arrange
    const h = harness({ records: { [WORK]: recordOf(state, { sentRunId: state === "sent" ? "r1" : null }) }, seen: {} });
    await h.reflections.tick(h.listOf(session));
    expect(h.records()[WORK]?.state).toBe(state);

    // Act
    h.later(24 * 3_600_000 + 1);
    await h.reflections.tick(h.listOf(session));

    // Assert
    expect(h.records()[WORK]?.state).toBe("failed");
  });

  it("drops the notes a reflection says it wrote under « Tout proposé »", async () => {
    // Arrange
    const block = { work: "fix-menu", retro: ".planning/retros/x.md", commit: "3f2a91c", blockers: [], done: [{ destination: "memory", file: ".claude/rules/memory.md", text: "Note" }], proposals: [] };
    const h = harness({ records: { [WORK]: recordOf("sent", { sentRunId: "r1" }) }, seen: {} }, { setting: "propose", text: `\`\`\`reflection\n${JSON.stringify(block)}\n\`\`\`` });

    // Act
    await h.reflections.tick(h.listOf({ runId: "r2" }));

    // Assert
    expect(h.records()[WORK]).toMatchObject({ state: "done", result: { done: [] } });
  });

  it("reads a corrupt row as none: what merged is history, never sent", async () => {
    // Arrange
    const h = harness("garbage");

    // Act
    await h.reflections.tick(h.listOf());

    // Assert
    expect(h.records()[WORK]?.state).toBe("before");
    expect(h.replies).toEqual([]);
  });

  it("drops a record it cannot read alone, keeping the others", async () => {
    // Arrange
    const OTHER = "6c7d8e9f-0a1b-4c2d-9e3f-4a5b6c7d8e9f";
    const h = harness({ records: { [WORK]: recordOf("done"), [OTHER]: { state: "nonsense" } }, seen: {} });

    // Act
    const shown = await h.reflections.summaries();

    // Assert
    expect(shown.map((r) => r.sessionId)).toEqual([WORK]);
  });

  it("stops taking blocking points seen live once a work holds twenty, rewriting nothing", async () => {
    // Arrange
    const seen = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`p:${String(i)}`, "Une permission"]));
    const h = harness({ records: {}, seen: { [WORK]: seen } });
    const store = h.values.get("reflections");
    const list = h.listOf({ waits: [{ kind: "permission", stamp: "new", summary: "git push" }] });
    (list.sessions[1] as { landingWorks: unknown[] }).landingWorks = [];

    // Act
    await h.reflections.tick(list);

    // Assert: the very object read, never written again
    expect(h.values.get("reflections")).toBe(store);
  });
});
