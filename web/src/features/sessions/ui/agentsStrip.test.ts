import { describe, expect, it } from "vitest";
import type { Agent, Session } from "../data/sessionView.ts";
import { agentEntriesOf, agentHint, agentName, autoUnfoldOf, parseFolded, stripSummary, toggleFolded } from "./agentsStrip.ts";

const NOW = Date.parse("2026-11-21T12:00:00.000Z");

const session = (overrides: Partial<Session> = {}): Session =>
  ({
    id: "s1",
    parentId: null,
    state: "turn-ended",
    isClosed: false,
    isArchived: false,
    isStopped: false,
    isBugMonitor: false,
    isDevAgent: false,
    isResearcher: false,
    isQaTester: false,
    ...overrides,
  }) as Session;

const agent = (overrides: Partial<Agent> = {}): Agent => ({
  projectId: "p-ledger",
  targetId: "t-ledger",
  kind: "devAgent",
  sessionId: null,
  isEnabled: true,
  model: "default",
  pendingProposals: 0,
  lastRecette: null,
  ...overrides,
});

// Outside Selo Ops: no bug monitor (`bug-monitor` BR-01).
const three = (overrides: Partial<Record<Agent["kind"], Partial<Agent>>> = {}) => [
  agent({ kind: "qaTester", isEnabled: false, ...overrides.qaTester }),
  agent({ kind: "researcher", isEnabled: false, ...overrides.researcher }),
  agent({ kind: "devAgent", ...overrides.devAgent }),
];

describe("agentEntriesOf (sessions-live FR-103)", () => {
  it("orders a project's three agents dev, researcher, qa-tester, never another project's", () => {
    // Arrange
    const agents = [...three(), agent({ projectId: "p-other" })];

    // Act
    const entries = agentEntriesOf("p-ledger", agents, []);

    // Assert
    expect(entries.map((e) => e.agent.kind)).toEqual(["devAgent", "researcher", "qaTester"]);
  });

  it("puts the bug monitor first in Selo Ops' own project", () => {
    const entries = agentEntriesOf("p-ledger", [...three(), agent({ kind: "bugMonitor" })], []);
    expect(entries[0]?.agent.kind).toBe("bugMonitor");
  });

  it("reads « Disponible » for « Recherche » and « Recette », « Désactivé » for a dev agent, « Jamais lancé » for one never started", () => {
    // Act
    const entries = agentEntriesOf("p-ledger", [...three({ devAgent: { isEnabled: false } }), agent({ kind: "bugMonitor" })], []);

    // Assert
    expect(entries.map((e) => e.state)).toEqual(["neverLaunched", "disabled", "available", "available"]);
  });

  it("reads « À valider » on « Recherche » while a proposal of the project waits, counted « à traiter » on its research alone", () => {
    // Act
    const [, researcher] = agentEntriesOf("p-ledger", three({ researcher: { pendingProposals: 2 } }), []);

    // Assert
    expect(researcher).toMatchObject({ state: "to-validate", isTodo: false });
  });

  it("reads its open session's state", () => {
    const [dev] = agentEntriesOf("p-ledger", three({ devAgent: { sessionId: "d1" } }), [session({ id: "d1", isDevAgent: true, state: "working" })]);
    expect(dev?.state).toBe("working");
  });
});

describe("stripSummary (sessions-live FR-128)", () => {
  it("says « au calme » with nothing at work nor waiting", () => {
    expect(stripSummary(agentEntriesOf("p-ledger", three(), []))).toBe("au calme");
  });

  it("counts those at work and those to validate", () => {
    // Arrange
    const agents = three({ devAgent: { sessionId: "d1" }, researcher: { pendingProposals: 1 } });
    const sessions = [session({ id: "d1", isDevAgent: true, state: "working" })];

    // Act / Assert
    expect(stripSummary(agentEntriesOf("p-ledger", agents, sessions))).toBe("1 au travail · 1 à valider");
  });
});

describe("autoUnfoldOf (sessions-live FR-128)", () => {
  it("unfolds for an agent « à traiter »", () => {
    const sessions = [session({ id: "d1", isDevAgent: true, state: "awaiting-answer" })];
    expect(autoUnfoldOf(agentEntriesOf("p-ledger", three({ devAgent: { sessionId: "d1" } }), sessions), sessions)).toBe("devAgent");
  });

  it("unfolds for a sub-session of the dev agent waiting on the person, at any depth", () => {
    // Arrange
    const sessions = [session({ id: "d1", isDevAgent: true }), session({ id: "c1", parentId: "d1", state: "working" }), session({ id: "c2", parentId: "c1", state: "awaiting-commit" })];
    const entries = agentEntriesOf("p-ledger", three({ devAgent: { sessionId: "d1" } }), sessions);

    // Act / Assert
    expect(autoUnfoldOf(entries, sessions)).toBe("devAgent");
  });

  it("stays folded while every agent is calm", () => {
    const sessions = [session({ id: "d1", isDevAgent: true }), session({ id: "c1", parentId: "d1", state: "working" })];
    expect(autoUnfoldOf(agentEntriesOf("p-ledger", three({ devAgent: { sessionId: "d1" } }), sessions), sessions)).toBeNull();
  });
});

describe("fold choice (sessions-live FR-128)", () => {
  it("is kept per project, toggled", () => {
    expect(toggleFolded(["a"], "b")).toEqual(["a", "b"]);
    expect(toggleFolded(["a", "b"], "a")).toEqual(["b"]);
  });

  it("reads only project keys from what the browser stored", () => {
    expect(parseFolded(["a", 3, null])).toEqual(["a"]);
    expect(parseFolded("x")).toEqual([]);
  });
});

describe("agentName and agentHint (sessions-live FR-103, FR-132)", () => {
  it("names an agent after its project", () => {
    expect(agentName("ledger", "qaTester")).toBe("ledger/recette");
  });

  it("gives « Recherche »'s proposals, else what a question does", () => {
    const [, waiting] = agentEntriesOf("p-ledger", three({ researcher: { pendingProposals: 2 } }), []);
    const [, asleep] = agentEntriesOf("p-ledger", three(), []);
    expect(agentHint(waiting!, NOW)).toBe("2 propositions attendent ton oui");
    expect(agentHint(asleep!, NOW)).toBe("Chaque question lance sa propre session de recherche");
  });

  it("gives the qa-tester's recette running, else its last one's counts", () => {
    // Arrange
    const running = { mode: "targeted" as const, request: "Le panier", launchedAt: new Date(NOW - 120_000).toISOString(), state: "running" as const, counts: null };
    const reported = { ...running, mode: "free" as const, request: null, state: "reported" as const, counts: { passed: 4, failed: 1, blocked: 0 } };

    // Act
    const [, , now] = agentEntriesOf("p-ledger", three({ qaTester: { lastRecette: running } }), []);
    const [, , last] = agentEntriesOf("p-ledger", three({ qaTester: { lastRecette: reported } }), []);

    // Assert
    expect(agentHint(now!, NOW)).toMatch(/^Recette en cours · ciblée · « Le panier » · 2/);
    expect(agentHint(last!, NOW)).toBe("libre · 4 OK · 1 KO · 0 bloqué(s)");
  });
});
