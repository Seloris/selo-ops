import { describe, expect, it } from "vitest";
import type { Agent, Session } from "../data/sessionView.ts";
import { agentEntriesOf, agentHint, canOpenAgent, agentName, autoUnfoldOf, parseFolded, stripSummary, toggleFolded } from "./agentsStrip.ts";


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
    isResearch: false,
    isRecette: false,
    pendingProposals: 0,
    isProposalsRead: false,
    isQuestionRead: false,
    waits: [],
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
  it("lists a project's dev agent, never its destinations « Recherche » and « Recette » (FR-137) nor another project's", () => {
    // Arrange
    const agents = [...three(), agent({ projectId: "p-other" })];

    // Act
    const entries = agentEntriesOf("p-ledger", agents, []);

    // Assert
    expect(entries.map((e) => e.agent.kind)).toEqual(["devAgent"]);
  });

  it("puts the bug monitor first in Selo Ops' own project", () => {
    const entries = agentEntriesOf("p-ledger", [...three(), agent({ kind: "bugMonitor" })], []);
    expect(entries[0]?.agent.kind).toBe("bugMonitor");
  });

  it("reads « Désactivé » for a dev agent, « Jamais lancé » for one never started", () => {
    // Act
    const entries = agentEntriesOf("p-ledger", [...three({ devAgent: { isEnabled: false } }), agent({ kind: "bugMonitor" })], []);

    // Assert
    expect(entries.map((e) => e.state)).toEqual(["neverLaunched", "disabled"]);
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

  it("counts those at work and those to validate, never a research's proposals", () => {
    // Arrange
    const agents = [...three({ devAgent: { sessionId: "d1" }, researcher: { pendingProposals: 1 } }), agent({ kind: "bugMonitor", sessionId: "m1" })];
    const sessions = [session({ id: "d1", isDevAgent: true, state: "working" }), session({ id: "m1", isBugMonitor: true, state: "awaiting-answer" })];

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

describe("agentName and agentHint (sessions-live FR-103)", () => {
  it("names an agent after its project", () => {
    expect(agentName("ledger", "qaTester")).toBe("ledger/recette");
  });

  it("says why an agent with no session shows none", () => {
    const [off] = agentEntriesOf("p-ledger", three({ devAgent: { isEnabled: false } }), []);
    const [never] = agentEntriesOf("p-ledger", three(), []);
    expect(agentHint(off!)).toBe("Rien ne lui est envoyé et il ne démarre pas tant qu’il est désactivé");
    expect(agentHint(never!)).toBe("Clique pour le démarrer");
  });
});

describe("canOpenAgent", () => {
  it("opens a row with a session, starts the dev agent or the bug monitor when it has none and is switched on", () => {
    expect(canOpenAgent(agent({ kind: "bugMonitor", sessionId: null }))).toBe(true);
    expect(canOpenAgent(agent({ kind: "devAgent", sessionId: null }))).toBe(true);
    expect(canOpenAgent(agent({ kind: "bugMonitor", sessionId: null, isEnabled: false }))).toBe(false);
    expect(canOpenAgent(agent({ kind: "qaTester", sessionId: null }))).toBe(false);
    expect(canOpenAgent(agent({ kind: "qaTester", sessionId: "q1" }))).toBe(true);
  });
});
