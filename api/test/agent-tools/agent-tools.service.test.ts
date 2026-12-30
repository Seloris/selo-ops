import { describe, expect, it } from "vitest";
import { createAgentToolService } from "../../src/features/agent-tools/agent-tools.service.js";
import { AGENT_TOOLS } from "../../src/features/agent-tools/agent-tools.schema.js";
import type { Session } from "../../src/features/sessions/sessions.schema.js";
import { NotFoundError } from "../../src/shared/errors.js";

const DEV_AGENT_ID = "dev-agent";
const PROJECT_ID = "C--work-atelier";

// Only the fields `session` BR-58's selection reads.
const ended = (id: string, overrides: Partial<Session> = {}) =>
  ({ id, folder: "C:/work/atelier", state: "job-done", isLanding: true, landedBy: null, landingEntry: null, isArchived: false, isDevAgent: false, isBugMonitor: false, launchedReview: null, ...overrides }) as Session;

describe("archiveMergedSessions", () => {
  it("archives the others when one archive fails, and names the failed one with its reason", async () => {
    // Arrange
    const archivedIds: string[] = [];
    const agentTools = createAgentToolService({
      appSettings: { read: (key: string) => Promise.resolve(key === "devAgents" ? { [PROJECT_ID]: { sessionId: DEV_AGENT_ID, predecessors: [] } } : null) },
      sessions: {
        list: () => Promise.resolve({ sessions: [ended("land-1"), ended("land-2"), ended("land-3")] }),
        archive: (id: string) => {
          if (id === "land-2") return Promise.reject(new NotFoundError("Session", id));
          archivedIds.push(id);
          return Promise.resolve();
        },
      },
      projects: { projectIdsHolding: (folders: string[]) => folders.map(() => PROJECT_ID) },
      pinnedIds: () => Promise.resolve(new Set<string>()),
    } as unknown as Parameters<typeof createAgentToolService>[0]);

    // Act
    const result = await agentTools.archiveMergedSessions(DEV_AGENT_ID);

    // Assert
    expect(result).toEqual({ archived: ["land-1", "land-3"], failed: [{ id: "land-2", reason: "not_found" }] });
    expect(archivedIds).toEqual(["land-1", "land-3"]);
  });
});

// Ticket #257: each projectIdsHolding call reads the whole export; one per session held the API for minutes.
describe("the project's sessions", () => {
  const setup = () => {
    const reads: string[][] = [];
    const archivedIds: string[] = [];
    const agentTools = createAgentToolService({
      appSettings: { read: (key: string) => Promise.resolve(key === "devAgents" ? { [PROJECT_ID]: { sessionId: DEV_AGENT_ID, predecessors: [] } } : null) },
      sessions: {
        list: () => Promise.resolve({ sessions: [ended("land-1"), ended("under-review", { launchedReview: { state: "ready" } as Session["launchedReview"] }), ended("elsewhere", { folder: "C:/work/billing" }), ended("nowhere", { folder: "C:/tmp" }), ended("land-2")] }),
        archive: (id: string) => {
          archivedIds.push(id);
          return Promise.resolve();
        },
      },
      projects: {
        projectIdsHolding: (folders: string[]) => {
          reads.push(folders);
          return folders.map((f) => (f === "C:/work/atelier" ? PROJECT_ID : f === "C:/work/billing" ? "C--work-billing" : null));
        },
      },
      tickets: { list: () => Promise.resolve({ tickets: [] }) },
      land: { landings: () => Promise.resolve({ entries: [], skippedFiles: [], isLandingRunning: false, runningLanding: null }) },
      pinnedIds: () => Promise.resolve(new Set<string>()),
    } as unknown as Parameters<typeof createAgentToolService>[0]);
    return { agentTools, reads, archivedIds };
  };

  it("counts the project's merged sessions alone, none under a launched review (`session` BR-110), in one read of the projects", async () => {
    // Arrange
    const { agentTools, reads } = setup();

    // Act
    const { mergedSessionCount } = await agentTools.listLandings(DEV_AGENT_ID);

    // Assert
    expect(mergedSessionCount).toBe(2);
    expect(reads).toHaveLength(1);
  });

  it("archives the project's merged sessions alone, none under a launched review (`session` BR-110), in one read of the projects", async () => {
    // Arrange
    const { agentTools, reads, archivedIds } = setup();

    // Act
    await agentTools.archiveMergedSessions(DEV_AGENT_ID);

    // Assert
    expect(archivedIds).toEqual(["land-1", "land-2"]);
    expect(reads).toHaveLength(1);
  });
});

// `project` BR-81: a push is the person's click alone.
describe("the tools given to agents", () => {
  it("hold no push", () => {
    expect(AGENT_TOOLS.filter((t) => /push/i.test(`${t.name} ${t.description}`))).toEqual([]);
  });
});
