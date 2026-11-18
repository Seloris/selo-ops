import { describe, expect, it } from "vitest";
import { createClaudeUsageReader, USAGE_URL } from "../../src/features/usage/usage.reader.js";
import { createTestClock } from "../setup.js";

// sessions-live FR-104: the credentials and Claude's answer are injected; never the person's file, never the network.

const NOW = "2026-11-18T10:00:00.000Z";
const TOKEN = "sk-ant-oat01-secret-token";
const credentials = (oauth: object = { accessToken: TOKEN, expiresAt: Date.parse(NOW) + 3_600_000 }) => JSON.stringify({ claudeAiOauth: oauth });
const body = {
  five_hour: { utilization: 42.0, resets_at: "2026-11-18T13:00:00.4388+00:00" },
  seven_day: { utilization: 60.0, resets_at: "2026-11-21T08:00:00+00:00" },
  seven_day_opus: { utilization: 3 },
  limits: [{ kind: "ignored" }],
};

function readerWith({ file = () => credentials(), answer }: { file?: () => string; answer?: () => Promise<Response> }) {
  const clock = createTestClock();
  clock.set(NOW);
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fetch = ((url: string, init?: RequestInit) => {
    calls.push({ url, headers: init?.headers as Record<string, string> });
    // An unanswered call fails loudly.
    if (answer === undefined) throw new Error("unexpected fetch");
    return answer();
  }) as typeof globalThis.fetch;
  return { reader: createClaudeUsageReader({ readCredentials: file, fetch, clock }), calls };
}

const json = (value: unknown, status = 200) => () => Promise.resolve(new Response(JSON.stringify(value), { status }));

describe("Claude usage reader", () => {
  it("reads the 5-hour and the weekly windows, their reset times in UTC", async () => {
    // Arrange
    const { reader, calls } = readerWith({ answer: json(body) });

    // Act
    const quotas = await reader.read();

    // Assert
    expect(quotas).toEqual({
      fiveHour: { utilization: 42, resetsAt: "2026-11-18T13:00:00.438Z" },
      sevenDay: { utilization: 60, resetsAt: "2026-11-21T08:00:00.000Z" },
    });
    expect(calls).toEqual([{ url: USAGE_URL, headers: { Authorization: `Bearer ${TOKEN}`, "anthropic-beta": "oauth-2025-04-20" } }]);
  });

  it("keeps a window with no reset time, and drops one of another shape", async () => {
    // Arrange
    const { reader } = readerWith({ answer: json({ five_hour: { utilization: 0, resets_at: null }, seven_day: { utilization: "60" } }) });

    // Act
    const quotas = await reader.read();

    // Assert
    expect(quotas).toEqual({ fiveHour: { utilization: 0, resetsAt: null }, sevenDay: null });
  });

  it.each([
    ["the credentials file is missing", { file: () => { throw new Error("ENOENT"); } }],
    ["the credentials file is not JSON", { file: () => "{ not json" }],
    ["the credentials hold no token", { file: () => credentials({ expiresAt: Date.parse(NOW) + 1000 }) }],
  ])("is unavailable, without calling Claude, when %s", async (_case, options) => {
    // Arrange
    const { reader, calls } = readerWith(options);

    // Act
    const quotas = await reader.read();

    // Assert
    expect(quotas).toEqual({ fiveHour: null, sevenDay: null });
    expect(calls).toEqual([]);
  });

  it("is unavailable, without calling Claude, when the token has expired", async () => {
    // Arrange
    const { reader, calls } = readerWith({ file: () => credentials({ accessToken: TOKEN, expiresAt: Date.parse(NOW) - 1 }), answer: json(body) });

    // Act
    const quotas = await reader.read();

    // Assert
    expect(quotas).toEqual({ fiveHour: null, sevenDay: null });
    expect(calls).toEqual([]);
  });

  it.each([
    ["Claude answers 401", json({ error: "unauthorized" }, 401)],
    ["Claude answers 429", json({ error: "rate limited" }, 429)],
    ["Claude answers 500", json({}, 500)],
    ["the network fails", () => Promise.reject(new TypeError("fetch failed"))],
    ["the answer is not JSON", () => Promise.resolve(new Response("<html>", { status: 200 }))],
    ["the answer is not an object", json([1, 2])],
    ["the answer holds neither window", json({ something: "else" })],
  ])("is unavailable when %s", async (_case, answer) => {
    // Arrange
    const { reader } = readerWith({ answer });

    // Act
    const quotas = await reader.read();

    // Assert
    expect(quotas).toEqual({ fiveHour: null, sevenDay: null });
  });
});
