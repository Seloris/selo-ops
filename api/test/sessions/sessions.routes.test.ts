import { mkdirSync, writeFileSync } from "node:fs";
import { connect, type AddressInfo } from "node:net";
import { uptime } from "node:os";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { BUG_EVENTS_TITLE } from "../../src/features/sessions/sessions.bugmonitor.js";
import { apiUrlPromptOf, EVENTS_TITLE } from "../../src/features/sessions/sessions.orchestrators.js";
import { sessionArchives, sessionLinks } from "../../src/features/sessions/sessions.table.js";
import { olderArchivedSchema, sessionSchema, sessionsListSchema, type Session, type SessionRow } from "../../src/features/sessions/sessions.schema.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildProjectFile, buildRun, buildSessionFile, buildStatusFile } from "../factories.js";
import { createTestContext } from "../setup.js";

const DESKTOP_ID = "local_62342b42-d46b-4dbb-84d3-5d68c3e1f7e9";

describe("sessions routes", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  const list = async () => {
    const res = await request(ctx.app).get("/v1/sessions");
    expect(res.status).toBe(200);
    return sessionsListSchema.parse(res.body);
  };
  const only = async (): Promise<SessionRow> => {
    const { sessions } = await list();
    expect(sessions).toHaveLength(1);
    return sessions[0]!;
  };
  // `session` BR-64: the only session whole, as its detail reads it.
  const whole = async (): Promise<Session> => {
    const { id } = await only();
    const res = await request(ctx.app).get(`/v1/sessions/${id}`);
    expect(res.status).toBe(200);
    return sessionSchema.parse(res.body);
  };

  describe("GET /v1/sessions", () => {
    it("returns an empty list when the export folder holds nothing", async () => {
      // Act
      const body = await list();

      // Assert
      expect(body).toEqual({ sessions: [], projects: [], plugins: [], agents: [], olderArchived: [], questionSheets: [], testChoices: {} });
    });

    it.each([
      ["awaiting-answer"],
      ["awaiting-commit"],
      ["stopped"],
      ["working"],
      ["turn-ended"],
      ["job-done"],
    ] as const)("gives the state of the current run's phase %s", async (phase) => {
      // Arrange
      ctx.seed.session(buildSessionFile({ current: buildRun({ phase }) }));

      // Act
      const session = await only();

      // Assert
      expect(session.state).toBe(phase);
      expect(session.isClosed).toBe(false);
    });

    it("marks a session ended in Claude Code with its close ok as closed", async () => {
      // Arrange
      ctx.seed.session(buildSessionFile({ status: "ended", close: { ok: true, blockers: [] }, current: buildRun({ phase: "stopped" }) }));

      // Act
      const session = await only();

      // Assert
      expect(session.isClosed).toBe(true);
    });

    // #174: a CLI pilot whose `claude --bg` process ended mid-work, its child still working.
    it("keeps open a CLI session Selo Ops launched, ended in Claude Code within 7 days while its close is refused", async () => {
      // Arrange
      const file = buildSessionFile({ status: "ended", writtenAt: "2025-12-25T00:00:01.000Z", close: { ok: false, blockers: ["not-done"] }, current: buildRun({ phase: "turn-ended" }) });
      ctx.seed.session(file);
      await ctx.db.insert(sessionLinks).values({ sessionId: file.sessionId, origin: "cli", jobId: "bg-1234" });

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ isClosed: false, isArchived: false, state: "turn-ended" });
    });

    // The old test sessions that reappeared after 0.117: ended with their close refused, no CLI job of Selo Ops, or too old.
    it.each<[string, { origin: "cli" | "app"; jobId: string | null } | null, string]>([
      ["with no link recorded", null, "2026-01-01T00:00:00.000Z"],
      ["in CLI with no job recorded", { origin: "cli", jobId: null }, "2026-01-01T00:00:00.000Z"],
      ["of the desktop app", { origin: "app", jobId: "bg-1234" }, "2026-01-01T00:00:00.000Z"],
      ["launched in CLI, ended over 7 days ago", { origin: "cli", jobId: "bg-1234" }, "2025-12-24T23:59:59.000Z"],
    ])("marks closed a session %s, ended in Claude Code while its close is refused", async (_, link, writtenAt) => {
      // Arrange
      const file = buildSessionFile({ status: "ended", writtenAt, close: { ok: false, blockers: ["not-done"] }, current: buildRun({ phase: "turn-ended" }) });
      ctx.seed.session(file);
      if (link) await ctx.db.insert(sessionLinks).values({ sessionId: file.sessionId, ...link });

      // Act
      const session = await only();

      // Assert
      expect(session.isClosed).toBe(true);
    });

    it("returns what the session waits on, its run's details and its settings", async () => {
      // Arrange
      const file = buildSessionFile({
        root: "C:/code/atelier-web",
        model: null,
        permissionMode: "acceptEdits",
        effort: "medium",
        touchedFiles: ["web/src/cart.ts"],
        writtenAt: "2026-01-01T10:00:00.000Z",
        close: { ok: false, blockers: ["not-done", "pending-commit", "dirty-files", "unknown-blocker"] },
        current: buildRun({
          flow: "blueprint",
          skill: "build",
          request: ".planning/blueprints/2026-10-22-cart.md",
          blueprint: "2026-10-22-cart",
          step: "stage:2",
          substep: "tests",
          phase: "awaiting-commit",
          pendingCommit: { subject: "feat(cart): keep promo code", body: "Spec: cart ~FR-07" },
          commits: [{ sha: "a41c9e2", subject: "docs(cart): blueprint" }],
          resumePrompt: "/selo-flow:build .planning/blueprints/2026-10-22-cart.md",
        }),
      });
      ctx.seed.session(file);

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({
        id: file.sessionId,
        folder: "C:/code/atelier-web",
        flow: "blueprint",
        skill: "build",
        blueprint: ".planning/blueprints/2026-10-22-cart.md",
        step: "stage:2",
        substep: "tests",
        pendingCommit: { subject: "feat(cart): keep promo code", body: "Spec: cart ~FR-07" },
        commits: [{ sha: "a41c9e2", subject: "docs(cart): blueprint" }],
        nextAction: "/selo-flow:build .planning/blueprints/2026-10-22-cart.md",
        model: null,
        effort: "medium",
        permissionMode: "acceptEdits",
        touchedFiles: ["web/src/cart.ts"],
        blockers: ["not-done", "pending-commit", "dirty-files"],
        updatedAt: "2026-01-01T10:00:00.000Z",
      });
    });

    it("drops the question and commit blockers the export kept from its last stop while the session works", async () => {
      // Arrange
      ctx.seed.session(buildSessionFile({
        close: { ok: false, blockers: ["not-done", "question", "pending-commit", "background-tasks"] },
        current: buildRun({ phase: "working", question: null, pendingCommit: null }),
      }));

      // Act
      const session = await only();

      // Assert
      expect(session.state).toBe("working");
      expect(session.blockers).toEqual(["not-done", "background-tasks"]);
    });

    it("keeps the question blocker while the session awaits an answer", async () => {
      // Arrange
      ctx.seed.session(buildSessionFile({
        close: { ok: false, blockers: ["not-done", "question"] },
        current: buildRun({ phase: "awaiting-answer", question: "Which layout?" }),
      }));

      // Act
      const session = await only();

      // Assert
      expect(session.blockers).toEqual(["not-done", "question"]);
    });

    it("gives the next steps of the run's done footer, in order", async () => {
      // Arrange
      const next = [
        { text: "Construire les 2 étapes", prompt: "/selo-flow:build .planning/blueprints/b.md" },
        { text: "Relire le blueprint", prompt: "/selo-flow:review blueprint .planning/blueprints/b.md" },
      ];
      ctx.seed.session(buildSessionFile({ current: buildRun({ phase: "job-done", next }) }));

      // Act
      const session = await only();

      // Assert
      expect(session.nextSteps).toEqual([
        { summary: "Construire les 2 étapes", command: "/selo-flow:build .planning/blueprints/b.md" },
        { summary: "Relire le blueprint", command: "/selo-flow:review blueprint .planning/blueprints/b.md" },
      ]);
    });

    it("gives no next step when the run has none", async () => {
      // Arrange
      const run: Record<string, unknown> = { ...buildRun() };
      delete run.next;
      const file = { ...buildSessionFile(), runs: [run], current: run };
      ctx.seed.raw("sessions", `${file.sessionId}.json`, JSON.stringify(file));

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ id: file.sessionId, nextSteps: [], nextAction: null });
    });

    it("drops a next step that does not read and keeps its siblings", async () => {
      // Arrange
      const run = { ...buildRun(), next: [{ text: "Relire", prompt: "/selo-flow:review" }, { text: 42 }, "broken"] };
      const file = { ...buildSessionFile(), runs: [run], current: run };
      ctx.seed.raw("sessions", `${file.sessionId}.json`, JSON.stringify(file));

      // Act
      const session = await only();

      // Assert
      expect(session.nextSteps).toEqual([{ summary: "Relire", command: "/selo-flow:review" }]);
    });

    it("falls back on the first next step for the next action when the export gives no resume prompt", async () => {
      // Arrange
      const next = [{ text: "Relire", prompt: "/selo-flow:review" }, { text: "Tester", prompt: "/selo-flow:try" }];
      ctx.seed.session(buildSessionFile({ current: buildRun({ phase: "job-done", next, resumePrompt: null }) }));

      // Act
      const session = await only();

      // Assert
      expect(session.nextAction).toBe("/selo-flow:review");
    });

    it("keeps the resume prompt as the next action over the next steps", async () => {
      // Arrange
      const next = [{ text: "Relire", prompt: "/selo-flow:review" }];
      ctx.seed.session(buildSessionFile({ current: buildRun({ phase: "job-done", next, resumePrompt: "/selo-flow:build b.md" }) }));

      // Act
      const session = await only();

      // Assert
      expect(session.nextAction).toBe("/selo-flow:build b.md");
    });

    it("dates the session's creation by the first dated line of its transcript", async () => {
      // Arrange
      const transcriptPath = ctx.seed.transcript("C--code-ledger-api", "s-created", [
        "not json",
        { type: "summary", summary: "No date here" },
        { type: "queue-operation", timestamp: "2026-01-01T07:15:00.000Z" },
        { type: "user", timestamp: "2026-01-01T07:16:00.000Z", message: { role: "user", content: "Go" } },
      ]);
      ctx.seed.session(buildSessionFile({ transcriptPath, current: buildRun({ since: "2026-01-01T09:00:00.000Z" }) }));

      // Act
      const session = await only();

      // Assert
      expect(session.createdAt).toBe("2026-01-01T07:15:00.000Z");
    });

    it("dates the session's creation by its oldest run when its transcript gives no date", async () => {
      // Arrange
      const transcriptPath = ctx.seed.transcript("C--code-ledger-api", "s-undated", [{ type: "summary", summary: "No date" }]);
      const main = buildRun({ since: "2026-01-01T09:00:00.000Z" });
      const first = buildRun({ since: "2026-01-01T08:00:00.000Z" });
      const runner = buildRun({ agentId: "a1", since: "2026-01-01T09:05:00.000Z" });
      ctx.seed.session(buildSessionFile({ transcriptPath, current: main, runs: [runner, main, first] }));

      // Act
      const session = await only();

      // Assert
      expect(session.createdAt).toBe("2026-01-01T08:00:00.000Z");
    });

    it("dates the session's creation by its oldest run when the export names no transcript", async () => {
      // Arrange
      const main = buildRun({ since: "2026-01-01T09:00:00.000Z" });
      const first = buildRun({ since: "2026-01-01T08:30:00.000Z" });
      ctx.seed.session(buildSessionFile({ current: main, runs: [main, first] }));

      // Act
      const session = await only();

      // Assert
      expect(session.createdAt).toBe("2026-01-01T08:30:00.000Z");
    });

    it("returns the recap of a finished run", async () => {
      // Arrange
      ctx.seed.session(buildSessionFile({ current: buildRun({ phase: "job-done", recap: { text: "Filter kept.", commits: [] } }) }));

      // Act
      const session = await only();

      // Assert
      expect(session.recap).toBe("Filter kept.");
    });

    it("lists the subagents of the current run only, with their task, start and last update", async () => {
      // Arrange
      const main = buildRun({ since: "2026-01-01T10:00:00.000Z" });
      const old = buildRun({ agentId: "a-old", request: "Explore", since: "2026-01-01T09:00:00.000Z", phase: "turn-ended" });
      const runner = buildRun({ agentId: "a-1", request: "selo-flow:runner", task: "api tests", since: "2026-01-01T10:05:00.000Z", updatedAt: "2026-01-01T10:07:00.000Z", phase: "working" });
      ctx.seed.session(buildSessionFile({ current: main, runs: [runner, main, old] }));

      // Act
      const session = await whole();

      // Assert
      expect(session.subagents).toEqual([
        { type: "selo-flow:runner", task: "api tests", state: "working", since: "2026-01-01T10:05:00.000Z", updatedAt: "2026-01-01T10:07:00.000Z", model: null, usage: null },
      ]);
    });

    // Ticket #227: a subagent that runs a selo skill gets the skill's request as its run's request.
    it("gives a subagent its type from the export's agent type, its request read only when an older export has none and no skill overwrote it", async () => {
      // Arrange
      const main = buildRun({ since: "2026-01-01T10:00:00.000Z" });
      const implementer = buildRun({ agentId: "a-1", agentType: "general-purpose", request: "Stockpile (tools/stockpile), ticket: rescan", since: "2026-01-01T10:05:00.000Z" });
      const older = buildRun({ agentId: "a-2", request: "selo-flow:runner", since: "2026-01-01T10:06:00.000Z" });
      const olderSkill = buildRun({ agentId: "a-3", skill: "fastlane", request: "Stockpile (tools/stockpile), ticket: rescan", since: "2026-01-01T10:07:00.000Z" });
      ctx.seed.session(buildSessionFile({ current: main, runs: [olderSkill, older, implementer, main] }));

      // Act
      const session = await whole();

      // Assert
      expect(session.subagents.map((a) => a.type)).toEqual(["", "selo-flow:runner", "general-purpose"]);
    });

    it.each(["turn-ended", "job-done"] as const)("shows a session as working while a subagent of its current run works after %s", async (phase) => {
      // Arrange
      const main = buildRun({ since: "2026-01-01T10:00:00.000Z", phase });
      const old = buildRun({ agentId: "a-old", since: "2026-01-01T09:00:00.000Z", phase: "working" });
      const architect = buildRun({ agentId: "a-1", request: "architect", since: "2026-01-01T10:05:00.000Z", phase: "working" });
      ctx.seed.session(buildSessionFile({ current: main, runs: [architect, main, old] }));

      // Act
      const session = await only();

      // Assert
      expect(session.state).toBe("working");
    });

    it("keeps the turn ended when only a subagent of an older run is marked working", async () => {
      // Arrange
      const main = buildRun({ since: "2026-01-01T10:00:00.000Z", phase: "turn-ended" });
      const old = buildRun({ agentId: "a-old", since: "2026-01-01T09:00:00.000Z", phase: "working" });
      ctx.seed.session(buildSessionFile({ current: main, runs: [main, old] }));

      // Act
      const session = await only();

      // Assert
      expect(session.state).toBe("turn-ended");
    });

    it("shows a session as working while a background subagent of an older run still runs at its turn's end", async () => {
      // Arrange
      const main = buildRun({ since: "2026-01-01T10:00:00.000Z", phase: "turn-ended" });
      const old = buildRun({ agentId: "a-old", since: "2026-01-01T09:00:00.000Z", phase: "working" });
      const backgroundTasks = [{ id: "a-old", type: "subagent", status: "running", description: "Fastlane perf fix" }];
      ctx.seed.session(buildSessionFile({ current: main, runs: [main, old], backgroundTasks }));

      // Act
      const session = await only();

      // Assert
      expect(session.state).toBe("working");
    });

    it("keeps the turn ended when a background subagent listed running at the turn's end has finished since", async () => {
      // Arrange
      const main = buildRun({ since: "2026-01-01T10:00:00.000Z", phase: "turn-ended" });
      const old = buildRun({ agentId: "a-old", since: "2026-01-01T09:00:00.000Z", phase: "turn-ended" });
      const backgroundTasks = [{ id: "a-old", type: "subagent", status: "running", description: "Fastlane perf fix" }];
      ctx.seed.session(buildSessionFile({ current: main, runs: [main, old], backgroundTasks }));

      // Act
      const session = await only();

      // Assert
      expect(session.state).toBe("turn-ended");
    });

    it("keeps the turn ended while only a background shell or monitor runs", async () => {
      // Arrange
      const main = buildRun({ since: "2026-01-01T10:00:00.000Z", phase: "turn-ended" });
      const backgroundTasks = [
        { id: "b-1", type: "shell", status: "running", description: "npm run dev" },
        { id: "b-2", type: "monitor", status: "running", description: "watch logs" },
        { id: "a-1", type: "subagent", status: "completed", description: "Explore" },
      ];
      ctx.seed.session(buildSessionFile({ current: main, runs: [main], backgroundTasks }));

      // Act
      const session = await only();

      // Assert
      expect(session.state).toBe("turn-ended");
    });

    it.each(["awaiting-answer", "awaiting-commit", "stopped"] as const)("keeps %s over a working subagent", async (phase) => {
      // Arrange
      const main = buildRun({ since: "2026-01-01T10:00:00.000Z", phase });
      const runner = buildRun({ agentId: "a-1", since: "2026-01-01T10:05:00.000Z", phase: "working" });
      ctx.seed.session(buildSessionFile({ current: main, runs: [runner, main] }));

      // Act
      const session = await only();

      // Assert
      expect(session.state).toBe(phase);
    });

    it("keeps the turn ended of a closed session whose subagent is still marked working", async () => {
      // Arrange
      const main = buildRun({ since: "2026-01-01T10:00:00.000Z", phase: "turn-ended" });
      const runner = buildRun({ agentId: "a-1", since: "2026-01-01T10:05:00.000Z", phase: "working" });
      ctx.seed.session(buildSessionFile({ status: "ended", current: main, runs: [runner, main] }));

      // Act
      const session = await only();

      // Assert
      expect(session.state).toBe("turn-ended");
    });

    it("removes the wrapper tags at the start of the request and marks a request cut by the export", async () => {
      // Arrange
      const pasted = `<pasted_content id="351f">\nFais une maquette ${"x".repeat(200)}`.slice(0, 200);
      ctx.seed.session(buildSessionFile({ current: buildRun({ request: pasted }) }));

      // Act
      const session = await only();

      // Assert
      expect(session.request.startsWith("Fais une maquette")).toBe(true);
      expect(session.isRequestCut).toBe(true);
    });

    it("drops a context block at the start of the request and keeps the text after it", async () => {
      // Arrange
      const text = '<artifact-view-context artifact="d10">\n{"context":{}}\n</artifact-view-context>\nRefais le header';
      ctx.seed.session(buildSessionFile({ current: buildRun({ request: text }) }));

      // Act
      const session = await only();

      // Assert
      expect(session.request).toBe("Refais le header");
      expect(session.isRequestCut).toBe(false);
    });

    it("marks an empty request whose prompt in the transcript is an image with no text", async () => {
      // Arrange
      const wrapped = { type: "user", message: { role: "user", content: [{ type: "text", text: "<system-reminder>x</system-reminder>" }] } };
      const image = { type: "user", message: { role: "user", content: [{ type: "image", source: { data: "iVBOR" } }] } };
      const transcriptPath = ctx.seed.transcript("C--code-ledger-api", "s-image", [wrapped, image]);
      const first = buildRun({ request: "", since: "2026-01-01T08:00:00.000Z", transcriptFrom: 0 });
      const current = buildRun({ request: "", since: "2026-01-01T09:00:00.000Z", transcriptFrom: JSON.stringify(wrapped).length + 1 });
      ctx.seed.session(buildSessionFile({ transcriptPath, current, runs: [first, current] }));

      // Act
      const session = await whole();

      // Assert
      expect(session.isRequestImage).toBe(true);
      expect(session.runs.map((r) => r.isRequestImage)).toEqual([false, true]);
    });

    it("reads an empty request whose prompt is another session's message as that message, with its origin", async () => {
      // Arrange
      const relayed = { type: "user", isMeta: true, origin: { kind: "peer", name: "sibling", body: "Add the level" }, message: { role: "user", content: "Another Claude session sent a message:\n<cross-session-message>Add the level</cross-session-message>" } };
      const transcriptPath = ctx.seed.transcript("C--code-ledger-api", "s-relayed", [relayed]);
      const current = buildRun({ request: "", since: "2026-01-01T09:00:00.000Z", transcriptFrom: 0 });
      ctx.seed.session(buildSessionFile({ transcriptPath, current, runs: [current] }));

      // Act
      const session = await whole();

      // Assert
      expect(session).toMatchObject({ request: "Message de la session « sibling » : Add the level", isRequestImage: false });
      expect(session.runs.map((r) => r.request)).toEqual(["Message de la session « sibling » : Add the level"]);
    });

    it("keeps the latest person's request as the session's request while Selo Ops' events prompts follow it", async () => {
      // Arrange
      const events = `${EVENTS_TITLE}

Selo Ops' events: the states your child sessions entered`;
      const first = buildRun({ request: "Orchestre la refonte du header", since: "2026-01-01T08:00:00.000Z" });
      const reply = buildRun({ request: "Ajoute aussi le footer", since: "2026-01-01T09:00:00.000Z" });
      const current = buildRun({ request: events, since: "2026-01-01T11:00:00.000Z" });
      const runs = [first, buildRun({ request: events, since: "2026-01-01T08:30:00.000Z" }), reply, current];
      ctx.seed.session(buildSessionFile({ current, runs }));

      // Act
      const session = await whole();

      // Assert
      expect(session.request).toBe("Ajoute aussi le footer");
      expect(session.runs.map((r) => r.request)).toEqual(["Orchestre la refonte du header", events, "Ajoute aussi le footer", events]);
    });

    it("keeps the person's request as the bug monitor's request while Selo Ops' bug events prompts follow it", async () => {
      // Arrange
      const events = `${BUG_EVENTS_TITLE}

Events, oldest first:`;
      const first = buildRun({ request: "Quels bugs as-tu trouvés ?", since: "2026-01-01T08:00:00.000Z" });
      const current = buildRun({ request: events, since: "2026-01-01T09:00:00.000Z" });
      ctx.seed.session(buildSessionFile({ current, runs: [first, current] }));

      // Act
      const session = await only();

      // Assert
      expect(session.request).toBe("Quels bugs as-tu trouvés ?");
    });

    it("keeps the person's request while Selo Ops' prompt giving its API address follows it (`session` BR-60)", async () => {
      // Arrange
      const first = buildRun({ request: "Quels bugs as-tu trouvés ?", since: "2026-01-01T08:00:00.000Z" });
      const current = buildRun({ request: apiUrlPromptOf("http://127.0.0.1:3900"), since: "2026-01-01T09:00:00.000Z" });
      ctx.seed.session(buildSessionFile({ current, runs: [first, current] }));

      // Act
      const session = await only();

      // Assert
      expect(session.request).toBe("Quels bugs as-tu trouvés ?");
    });

    it("takes the cut mark and the image-only mark of the run whose request the session shows", async () => {
      // Arrange
      const image = { type: "user", message: { role: "user", content: [{ type: "image", source: { data: "iVBOR" } }] } };
      const transcriptPath = ctx.seed.transcript("C--code-ledger-api", "s-image-events", [image]);
      const first = buildRun({ request: "", since: "2026-01-01T08:00:00.000Z", transcriptFrom: 0 });
      const current = buildRun({ request: `${EVENTS_TITLE}

${"x".repeat(200)}`.slice(0, 200), since: "2026-01-01T09:00:00.000Z" });
      ctx.seed.session(buildSessionFile({ transcriptPath, current, runs: [first, current] }));

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ request: "", isRequestCut: false, isRequestImage: true });
    });

    it("shows Selo Ops' events prompt as the session's request when every run the export keeps is one", async () => {
      // Arrange
      const events = `${EVENTS_TITLE}

Selo Ops' events`;
      const current = buildRun({ request: events, since: "2026-01-01T09:00:00.000Z" });
      ctx.seed.session(buildSessionFile({ current, runs: [buildRun({ request: events, since: "2026-01-01T08:00:00.000Z" }), current] }));

      // Act
      const session = await only();

      // Assert
      expect(session.request).toBe(events);
    });

    it("groups the sessions of a worktree under their repository's project, each with its own branch", async () => {
      // Arrange
      const main = "C:/code/selo-ops";
      const worktree = "C:/code/selo-ops/.claude/worktrees/live";
      ctx.seed.project(buildProjectFile({ root: main, repo: `${main}/.git`, branch: "main", changedCount: 3, manifest: { name: "selo-feed" } }));
      ctx.seed.project(buildProjectFile({ root: worktree, repo: `${main}/.git`, branch: "claude/live", changedCount: 1, manifest: { name: "selo-feed" } }));
      const inMain = buildSessionFile({ root: main, repo: `${main}/.git` });
      const inWorktree = buildSessionFile({ root: worktree, repo: `${main}/.git` });
      ctx.seed.session(inMain);
      ctx.seed.session(inWorktree);

      // Act
      const { sessions, projects } = await list();

      // Assert
      expect(projects).toEqual([{ id: `${main}/.git`, name: "selo-feed", branch: "main", changedCount: 3 }]);
      const byId = new Map(sessions.map((s) => [s.id, s]));
      expect(byId.get(inMain.sessionId)).toMatchObject({ projectId: `${main}/.git`, branch: "main" });
      expect(byId.get(inWorktree.sessionId)).toMatchObject({ projectId: `${main}/.git`, branch: "claude/live" });
    });

    it("finds the repository of a session file that lacks it through its folder's project file", async () => {
      // Arrange
      const main = "C:/code/selo-ops";
      const worktree = "C:/code/selo-ops/.claude/worktrees/live";
      ctx.seed.project(buildProjectFile({ root: main, manifest: { name: "selo-feed" } }));
      ctx.seed.project(buildProjectFile({ root: worktree, repo: `${main}/.git`, branch: "claude/live", manifest: { name: "selo-feed" } }));
      ctx.seed.session(buildSessionFile({ root: main }));
      ctx.seed.session(buildSessionFile({ root: worktree, repo: null }));

      // Act
      const { sessions, projects } = await list();

      // Assert
      expect(projects.map((p) => p.id)).toEqual([`${main}/.git`]);
      expect(sessions.map((s) => s.projectId)).toEqual([`${main}/.git`, `${main}/.git`]);
    });

    it("skips a session file whose dates are not dates", async () => {
      // Arrange
      const good = buildSessionFile();
      ctx.seed.session(good);
      ctx.seed.session(buildSessionFile({ writtenAt: "yesterday" }));

      // Act
      const { sessions } = await list();

      // Assert
      expect(sessions.map((s) => s.id)).toEqual([good.sessionId]);
    });

    it("gives an empty request when the export cut a leading context block before its end", async () => {
      // Arrange
      const cut = `<artifact-view-context artifact="d10">\n{"context":${"x".repeat(200)}`.slice(0, 200);
      ctx.seed.session(buildSessionFile({ current: buildRun({ request: cut }) }));

      // Act
      const session = await only();

      // Assert
      expect(session.request).toBe("");
      expect(session.isRequestCut).toBe(true);
    });

    it("names a project with no project file after its folder", async () => {
      // Arrange
      ctx.seed.session(buildSessionFile({ root: "C:/code/harbor-mobile", repo: null }));

      // Act
      const { sessions, projects } = await list();

      // Assert
      expect(projects).toEqual([{ id: "C:/code/harbor-mobile", name: "harbor-mobile", branch: null, changedCount: 0 }]);
      expect(sessions[0]).toMatchObject({ projectId: "C:/code/harbor-mobile", branch: null });
    });

    it("skips temporary, unreadable, unknown-version and run-less session files", async () => {
      // Arrange
      const good = buildSessionFile();
      ctx.seed.session(good);
      ctx.seed.raw("sessions", `${good.sessionId}.json.1234.tmp`, JSON.stringify(buildSessionFile()));
      ctx.seed.raw("sessions", "broken.json", "{ not json");
      ctx.seed.raw("sessions", "future.json", JSON.stringify({ ...buildSessionFile(), schemaVersion: 2 }));
      ctx.seed.session(buildSessionFile({ current: null, runs: [] }));

      // Act
      const { sessions } = await list();

      // Assert
      expect(sessions.map((s) => s.id)).toEqual([good.sessionId]);
    });

    it("drops a session whose transcript was deleted in Claude Code, keeps one whose transcript exists or that names none", async () => {
      // Arrange
      const kept = buildSessionFile();
      kept.transcriptPath = ctx.seed.transcript("C--code-ledger-api", kept.sessionId, [{ type: "user" }]);
      const deleted = buildSessionFile();
      deleted.transcriptPath = kept.transcriptPath.replace(kept.sessionId, deleted.sessionId);
      const unnamed = buildSessionFile({ transcriptPath: null });
      for (const file of [kept, deleted, unnamed]) ctx.seed.session(file);

      // Act
      const { sessions } = await list();

      // Assert
      expect(sessions.map((s) => s.id).sort()).toEqual([kept.sessionId, unnamed.sessionId].sort());
    });

    it("offers the archive on every session not archived yet", async () => {
      // Arrange
      ctx.seed.session(buildSessionFile({ sessionId: "done", current: buildRun({ phase: "job-done" }) }));
      ctx.seed.session(buildSessionFile({ sessionId: "turn", current: buildRun({ phase: "turn-ended" }) }));
      ctx.seed.session(buildSessionFile({ sessionId: "asking", current: buildRun({ phase: "awaiting-answer" }) }));

      // Act
      const { sessions } = await list();

      // Assert
      const can = Object.fromEntries(sessions.map((s) => [s.id, s.canArchive]));
      expect(can).toEqual({ done: true, turn: true, asking: true });
    });

    it("links a running desktop-app session to the desktop app", async () => {
      // Arrange
      const file = buildSessionFile();
      ctx.seed.session(file);
      ctx.seed.status(buildStatusFile({ sessionId: file.sessionId, hostSessionId: DESKTOP_ID }));

      // Act
      const session = await only();

      // Assert
      expect(session.desktopLink).toBe(`claude://claude.ai/epitaxy/${DESKTOP_ID}`);
      const [stored] = await ctx.db.select().from(sessionLinks);
      expect(stored).toEqual({ sessionId: file.sessionId, origin: "app", jobId: null, bridgeSessionId: null, desktopSessionId: DESKTOP_ID });
    });

    it("keeps the desktop link once the session's process has ended", async () => {
      // Arrange
      const file = buildSessionFile();
      ctx.seed.session(file);
      ctx.seed.status(buildStatusFile({ sessionId: file.sessionId, hostSessionId: DESKTOP_ID }));
      await list();
      ctx.clearStatus();

      // Act
      const session = await only();

      // Assert
      expect(session.desktopLink).toBe(`claude://claude.ai/epitaxy/${DESKTOP_ID}`);
    });

    it.each([
      ["a CLI session", { entrypoint: "cli" }],
      ["a malformed desktop id", { hostSessionId: "local_../../evil" }],
      ["no desktop id", { hostSessionId: null }],
    ])("gives no desktop link for %s", async (_case, overrides) => {
      // Arrange
      const file = buildSessionFile();
      ctx.seed.session(file);
      ctx.seed.status(buildStatusFile({ sessionId: file.sessionId, hostSessionId: DESKTOP_ID, ...overrides }));

      // Act
      const session = await only();

      // Assert
      expect(session.desktopLink).toBeNull();
      expect((await ctx.db.select().from(sessionLinks)).map((l) => l.desktopSessionId)).not.toContain(DESKTOP_ID);
    });

    it("gives no desktop link to a session no status file names, and reads the status files beside an unreadable one", async () => {
      // Arrange
      const linked = buildSessionFile({ sessionId: "linked" });
      ctx.seed.session(linked);
      ctx.seed.session(buildSessionFile({ sessionId: "unnamed" }));
      ctx.seed.rawStatus("123.json", "{ not json");
      ctx.seed.status(buildStatusFile({ sessionId: "linked", hostSessionId: DESKTOP_ID }));

      // Act
      const { sessions } = await list();

      // Assert
      const links = Object.fromEntries(sessions.map((s) => [s.id, s.desktopLink]));
      expect(links).toEqual({ linked: `claude://claude.ai/epitaxy/${DESKTOP_ID}`, unnamed: null });
    });

    it("keeps no desktop link of a session outside the export", async () => {
      // Arrange
      ctx.seed.status(buildStatusFile({ sessionId: "elsewhere", hostSessionId: DESKTOP_ID }));

      // Act
      await list();

      // Assert
      expect(await ctx.db.select().from(sessionLinks)).toEqual([]);
    });

    describe("slot (sessions-live FR-97)", () => {
      // A repository with a live run on its worktree `tags` and a stopped one on its worktree `old`, slot 0 live on the base.
      const seedSlots = () => {
        const root = ctx.code.repo("ledger-api").replace(/\\/g, "/");
        const boot = Date.now() - uptime() * 1000;
        const slot = (n: number, rec: object) => {
          mkdirSync(`${root}/.git/selo/slots`, { recursive: true });
          writeFileSync(`${root}/.git/selo/slots/${n}.json`, JSON.stringify({ slot: n, pid: process.pid, boot, stoppedAt: null, components: [], ...rec }));
        };
        slot(0, { root });
        slot(2, { root: `${root}/.claude/worktrees/tags` });
        slot(3, { root: `${root}/.claude/worktrees/old`, stoppedAt: "2026-01-01T11:00:00.000Z" });
        return (folder: string) => ctx.seed.session(buildSessionFile({ root: `${root}${folder}`, repo: `${root}/.git` }));
      };

      it.each([
        ["a session in a worktree holding a live run", "/.claude/worktrees/tags", 2],
        ["a session in a subfolder of that worktree", "/.claude/worktrees/tags/web", 2],
        ["a session in a worktree whose run is stopped", "/.claude/worktrees/old", null],
        ["a session in a worktree with no run", "/.claude/worktrees/other", null],
        ["a session of the base folder, slot 0 live", "", null],
      ])("gives %s the slot %s", async (_, folder, expected) => {
        // Arrange
        seedSlots()(folder);

        // Act
        const session = await only();

        // Assert
        expect(session.slot).toBe(expected);
      });
    });

    describe("worktreeState (sessions-live FR-159)", () => {
      // A repository whose worktree `kept` is on disk and in git's record, `pruned` on disk only, `deleted` recorded only.
      const seedWorktrees = () => {
        const root = ctx.code.repo("ledger-api").replace(/\\/g, "/");
        const record = (name: string) => {
          mkdirSync(`${root}/.git/worktrees/${name}`, { recursive: true });
          writeFileSync(`${root}/.git/worktrees/${name}/gitdir`, `${root}/.claude/worktrees/${name}/.git\n`);
        };
        mkdirSync(`${root}/.claude/worktrees/kept/web`, { recursive: true });
        record("kept");
        mkdirSync(`${root}/.claude/worktrees/pruned`, { recursive: true });
        record("deleted");
        return (folder: string) => ctx.seed.session(buildSessionFile({ root: `${root}${folder}`, repo: `${root}/.git` }));
      };

      it.each([
        ["a session in a worktree on disk and recorded by git", "/.claude/worktrees/kept", "present"],
        ["a session in a subfolder of that worktree", "/.claude/worktrees/kept/web", "present"],
        ["a session in a worktree folder git no longer records", "/.claude/worktrees/pruned", "removed"],
        ["a session in a worktree recorded by git whose folder is gone", "/.claude/worktrees/deleted", "removed"],
        ["a session of the base folder", "", null],
      ])("gives %s the state %s", async (_, folder, expected) => {
        // Arrange
        seedWorktrees()(folder);

        // Act
        const session = await only();

        // Assert
        expect(session.worktreeState).toBe(expected);
      });
    });
  });

  describe("PUT /v1/sessions/:id/archive", () => {
    it("archives the run of now, not the one a poll handled in the same turn read", async () => {
      // Arrange: both requests in one packet; the clock, read once the poll holds the export, writes the new run.
      const file = buildSessionFile({ sessionId: "s1", current: buildRun({ id: "run-1", phase: "job-done" }) });
      ctx.seed.session(file);
      const now = ctx.clock.now();
      const clock = vi.spyOn(ctx.clock, "now").mockImplementation(() => {
        ctx.seed.session({ ...file, current: buildRun({ id: "run-2", phase: "job-done" }) });
        return now;
      });
      const server = ctx.app.listen(0, "127.0.0.1");
      await new Promise((resolve) => server.once("listening", resolve));
      const { port } = server.address() as AddressInfo;
      const requestOf = (line: string) => `${line} HTTP/1.1\r\nHost: 127.0.0.1:${String(port)}\r\n\r\n`;

      // Act
      const socket = connect(port, "127.0.0.1", () => socket.write(`${requestOf("GET /v1/sessions")}${requestOf("PUT /v1/sessions/s1/archive")}`));
      const archives = await vi.waitFor(async () => {
        const rows = await ctx.db.select().from(sessionArchives);
        expect(rows).toHaveLength(1);
        return rows;
      });
      socket.destroy();
      server.close();
      clock.mockRestore();

      // Assert
      expect(archives).toMatchObject([{ sessionId: "s1", runId: "run-2" }]);
    });

    it("archives an open session whose turn ended", async () => {
      // Arrange
      ctx.clock.set("2026-03-01T08:00:00.000Z");
      const run = buildRun({ phase: "turn-ended" });
      ctx.seed.session(buildSessionFile({ sessionId: "s1", current: run }));

      // Act
      const res = await request(ctx.app).put("/v1/sessions/s1/archive");

      // Assert
      expect(res.status).toBe(204);
      expect(await ctx.db.select().from(sessionArchives)).toEqual([
        { sessionId: "s1", runId: run.id, archivedAt: new Date("2026-03-01T08:00:00.000Z"), archivedWith: null },
      ]);
      expect(await only()).toMatchObject({ isArchived: true, canArchive: false });
    });

    it("archives a session whose current run is done, closed or not", async () => {
      // Arrange
      ctx.clock.set("2026-03-01T08:00:00.000Z");
      const run = buildRun({ phase: "job-done" });
      ctx.seed.session(buildSessionFile({ sessionId: "s-closed", status: "ended", current: run }));

      // Act
      const res = await request(ctx.app).put("/v1/sessions/s-closed/archive");

      // Assert
      expect(res.status).toBe(204);
      expect(await ctx.db.select().from(sessionArchives)).toEqual([
        { sessionId: "s-closed", runId: run.id, archivedAt: new Date("2026-03-01T08:00:00.000Z"), archivedWith: null },
      ]);
      expect(await only()).toMatchObject({ isArchived: true, archivedAt: "2026-03-01T08:00:00.000Z", canArchive: false });
    });

    it.each([["awaiting-answer"], ["awaiting-commit"], ["stopped"], ["working"]] as const)(
      "archives a session in state %s",
      async (phase) => {
        // Arrange
        ctx.clock.set("2026-03-01T08:00:00.000Z");
        const run = buildRun({ phase });
        ctx.seed.session(buildSessionFile({ sessionId: "s1", current: run }));

        // Act
        const res = await request(ctx.app).put("/v1/sessions/s1/archive");

        // Assert
        expect(res.status).toBe(204);
        expect(await ctx.db.select().from(sessionArchives)).toEqual([
          { sessionId: "s1", runId: run.id, archivedAt: new Date("2026-03-01T08:00:00.000Z"), archivedWith: null },
        ]);
      },
    );

    it("keeps one archive when a session is archived twice", async () => {
      // Arrange
      ctx.seed.session(buildSessionFile({ sessionId: "s1", current: buildRun({ phase: "job-done" }) }));
      await request(ctx.app).put("/v1/sessions/s1/archive").expect(204);

      // Act
      const res = await request(ctx.app).put("/v1/sessions/s1/archive");

      // Assert
      expect(res.status).toBe(204);
      expect(await ctx.db.select().from(sessionArchives)).toHaveLength(1);
    });

    it("returns 404 when the session is not in the export", async () => {
      // Act
      const res = await request(ctx.app).put("/v1/sessions/missing/archive");

      // Assert
      expect(res.status).toBe(404);
      expect((res.body as ProblemDetails).code).toBe("not_found");
    });

    it("returns 404 when the session's transcript was deleted in Claude Code", async () => {
      // Arrange
      const file = buildSessionFile({ current: buildRun({ phase: "turn-ended" }) });
      file.transcriptPath = `${ctx.code.folder("gone")}/${file.sessionId}.jsonl`;
      ctx.seed.session(file);

      // Act
      const res = await request(ctx.app).put(`/v1/sessions/${file.sessionId}/archive`);

      // Assert
      expect(res.status).toBe(404);
      expect(await ctx.db.select().from(sessionArchives)).toEqual([]);
    });

    it("brings the session back to the list when a new run starts after the archive", async () => {
      // Arrange
      ctx.seed.session(buildSessionFile({ sessionId: "s1", current: buildRun({ id: "s1:1", phase: "job-done" }) }));
      await request(ctx.app).put("/v1/sessions/s1/archive").expect(204);
      ctx.seed.session(buildSessionFile({ sessionId: "s1", current: buildRun({ id: "s1:2", phase: "working" }) }));

      // Act
      const session = await only();

      // Assert
      expect(session).toMatchObject({ isArchived: false, archivedAt: null, state: "working" });
    });
  });

  describe("DELETE /v1/sessions/:id/archive", () => {
    it("puts an archived session back in the list", async () => {
      // Arrange
      ctx.seed.session(buildSessionFile({ sessionId: "s1", current: buildRun({ phase: "job-done" }) }));
      await request(ctx.app).put("/v1/sessions/s1/archive").expect(204);

      // Act
      const res = await request(ctx.app).delete("/v1/sessions/s1/archive");

      // Assert
      expect(res.status).toBe(204);
      expect(await ctx.db.select().from(sessionArchives)).toEqual([]);
      expect(await only()).toMatchObject({ isArchived: false, canArchive: true });
    });

    it("changes nothing when the session is not archived", async () => {
      // Arrange
      ctx.seed.session(buildSessionFile({ sessionId: "s1", current: buildRun({ phase: "job-done" }) }));

      // Act
      const res = await request(ctx.app).delete("/v1/sessions/s1/archive");

      // Assert
      expect(res.status).toBe(204);
      expect(await ctx.db.select().from(sessionArchives)).toEqual([]);
      expect(await only()).toMatchObject({ isArchived: false, canArchive: true });
    });

    it("returns 404 when the session is not in the export", async () => {
      // Act
      const res = await request(ctx.app).delete("/v1/sessions/missing/archive");

      // Assert
      expect(res.status).toBe(404);
    });

    it("returns 404 when the session's transcript was deleted in Claude Code", async () => {
      // Arrange
      const file = buildSessionFile({ current: buildRun({ phase: "job-done" }) });
      file.transcriptPath = `${ctx.code.folder("gone")}/${file.sessionId}.jsonl`;
      ctx.seed.session(file);

      // Act
      const res = await request(ctx.app).delete(`/v1/sessions/${file.sessionId}/archive`);

      // Assert
      expect(res.status).toBe(404);
    });
  });

  // `session` BR-64, `settings` BR-18: the list sends rows, the older archived sessions apart, each session whole on its own.
  describe("the list's weight", () => {
    const archiveAt = async (id: string, iso: string) => {
      ctx.clock.set(iso);
      expect((await request(ctx.app).put(`/v1/sessions/${id}/archive`)).status).toBe(204);
    };

    it("sends each session without its runs, trail and subagents, and whole from GET /v1/sessions/:id", async () => {
      // Arrange
      const main = buildRun({ since: "2026-01-01T10:00:00.000Z" });
      const runner = buildRun({ agentId: "a-1", request: "selo-flow:runner", since: "2026-01-01T10:05:00.000Z", phase: "working" });
      ctx.seed.session(buildSessionFile({ sessionId: "s1", current: main, runs: [runner, main] }));

      // Act
      const raw = (await request(ctx.app).get("/v1/sessions")).body as { sessions: Record<string, unknown>[] };
      const row = await only();
      const session = await whole();

      // Assert: on the raw body, the schema's parse dropping unknown keys
      for (const key of ["runs", "isRunListCut", "runUsage", "subagents", "trail", "isTrailCut"]) expect(raw.sessions[0]).not.toHaveProperty(key);
      expect(session).toMatchObject({ ...row, subagents: [expect.objectContaining({ type: "selo-flow:runner" })] });
      expect(session.runs).toHaveLength(1);
    });

    // `session` BR-22: what the row's « itération » reads now that the trail stays out of the list.
    it("says a fastlane in its iterate mode iterates until its run's first mark past `code`", async () => {
      // Arrange
      const entry = (substep: string | null) => ({ at: "2026-01-01T10:00:00.000Z", skill: "fastlane", step: null, substep, phase: "working" as const });
      ctx.seed.session(buildSessionFile({ sessionId: "s-loop", current: buildRun({ mode: "iterate", substep: "code", trail: [entry(null), entry("code")] }) }));
      ctx.seed.session(buildSessionFile({ sessionId: "s-past", current: buildRun({ mode: "iterate", substep: "code", trail: [entry("code"), entry("tests"), entry("code")] }) }));

      // Act
      const { sessions } = await list();

      // Assert
      expect(Object.fromEntries(sessions.map((s) => [s.id, s.isIterating]))).toEqual({ "s-loop": true, "s-past": false });
    });

    it("returns 404 for a session the list does not hold", async () => {
      // Act
      const res = await request(ctx.app).get("/v1/sessions/nope");

      // Assert
      expect(res.status).toBe(404);
    });

    it("leaves out the sessions archived more than 3 days ago, counted per project, and gives them from GET /v1/sessions/archived", async () => {
      // Arrange
      ctx.seed.session(buildSessionFile({ sessionId: "s-old", current: buildRun({ phase: "turn-ended" }) }));
      ctx.seed.session(buildSessionFile({ sessionId: "s-recent", current: buildRun({ phase: "turn-ended" }) }));
      ctx.seed.session(buildSessionFile({ sessionId: "s-open", current: buildRun({ phase: "turn-ended" }) }));
      await archiveAt("s-old", "2026-03-01T08:00:00.000Z");
      await archiveAt("s-recent", "2026-03-02T09:00:00.000Z");
      ctx.clock.set("2026-03-05T08:30:00.000Z");

      // Act
      const body = await list();
      const older = await request(ctx.app).get("/v1/sessions/archived");

      // Assert
      expect(body.sessions.map((s) => s.id).sort()).toEqual(["s-open", "s-recent"]);
      expect(body.olderArchived).toEqual([{ projectId: body.sessions[0]!.projectId, count: 1 }]);
      expect(older.status).toBe(200);
      expect(olderArchivedSchema.parse(older.body).sessions.map((s) => s.id)).toEqual(["s-old"]);
      expect((await request(ctx.app).get("/v1/sessions/s-old")).body).toMatchObject({ id: "s-old", isArchived: true });
    });

    it("keeps the archived sessions of the days « Archivées récentes » says", async () => {
      // Arrange
      ctx.seed.session(buildSessionFile({ sessionId: "s-old", current: buildRun({ phase: "turn-ended" }) }));
      await archiveAt("s-old", "2026-03-01T08:00:00.000Z");
      ctx.clock.set("2026-03-05T08:30:00.000Z");
      expect((await request(ctx.app).patch("/v1/settings").send({ seloOps: { archivedDays: 7 } })).status).toBe(200);

      // Act
      const kept = await list();
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { archivedDays: 0 } });
      const none = await list();

      // Assert
      expect(kept.sessions.map((s) => s.id)).toEqual(["s-old"]);
      expect(kept.olderArchived).toEqual([]);
      expect(none.sessions).toEqual([]);
    });
  });
});
