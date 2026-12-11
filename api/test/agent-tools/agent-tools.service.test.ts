import { describe, expect, it } from "vitest";
import { createAgentToolService } from "../../src/features/agent-tools/agent-tools.service.js";
import type { Session } from "../../src/features/sessions/sessions.schema.js";
import { NotFoundError } from "../../src/shared/errors.js";

const DEV_AGENT_ID = "dev-agent";
const PROJECT_ID = "C--work-atelier";

// Only the fields `session` BR-58's selection reads.
const ended = (id: string, overrides: Partial<Session> = {}) =>
  ({ id, folder: "C:/work/atelier", state: "job-done", isLanding: true, landedBy: null, landingEntry: null, isArchived: false, isDevAgent: false, isBugMonitor: false, ...overrides }) as Session;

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
      projects: { projectIdsHolding: () => [PROJECT_ID] },
      pinnedIds: () => Promise.resolve(new Set<string>()),
    } as unknown as Parameters<typeof createAgentToolService>[0]);

    // Act
    const result = await agentTools.archiveMergedSessions(DEV_AGENT_ID);

    // Assert
    expect(result).toEqual({ archived: ["land-1", "land-3"], failed: [{ id: "land-2", reason: "not_found" }] });
    expect(archivedIds).toEqual(["land-1", "land-3"]);
  });
});
