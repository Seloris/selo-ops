import { describe, expect, it } from "vitest";
import { createReplyQueue } from "../../src/features/sessions/sessions.queue.js";
import type { SessionsResponse } from "../../src/features/sessions/sessions.schema.js";
import { createTestClock } from "../setup.js";

// `dev-agent` BR-15: a replacement that starts while a send reads its session, which no route test can place there.
describe("sendNow", () => {
  it("leaves the messages to the successor when the replacement starts during its own read", async () => {
    // Arrange
    let isRotating = false;
    let stored: unknown;
    const sent: string[] = [];
    const list = () => {
      isRotating = true;
      return Promise.resolve({ sessions: [{ id: "old-dev", runId: "run", isArchived: false, replyBlock: null, isInBackground: false }] } as unknown as SessionsResponse);
    };
    const queue = createReplyQueue({
      appSettings: { read: () => Promise.resolve(stored), write: (_, value) => Promise.resolve(void (stored = value)), isCliLaunch: () => Promise.resolve(true) },
      sessions: { list, reply: (_, { prompt }) => Promise.resolve(void sent.push(prompt)) },
      stops: { list: () => Promise.resolve([]) },
      attachments: { referencesOf: () => [] },
      quotaWaits: { settle: () => Promise.resolve(new Set<string>()), sent: () => Promise.resolve(), cancel: () => Promise.resolve() },
      clock: createTestClock(),
      isRotating: () => isRotating,
    });

    // Act
    await queue.sendNow("old-dev", { prompt: "Et le tri ?" });

    // Assert
    expect(sent).toEqual([]);
    expect(queue.isReplying("old-dev")).toBe(false);
    expect(await queue.list("old-dev")).toEqual([expect.objectContaining({ prompt: "Et le tri ?" })]);
  });
});
