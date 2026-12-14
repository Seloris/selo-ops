import { describe, expect, it } from "vitest";
import type { SessionFile } from "../../src/features/sessions/sessions.export.js";
import { blockersOf, createReflections } from "../../src/features/sessions/sessions.reflection.js";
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
