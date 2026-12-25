import { describe, expect, it } from "vitest";
import { elapsedOf } from "./elapsedTime.ts";

const NOW = Date.parse("2026-12-24T12:00:00.000Z");
const S = 1000;
const MIN = 60 * S;
const H = 60 * MIN;
const iso = (ms: number) => new Date(ms).toISOString();
const session = (elapsed: number, overrides: Partial<Parameters<typeof elapsedOf>[0]> = {}) => ({ createdAt: iso(NOW - elapsed), settledAt: null, workedMs: null, workingSince: null, ...overrides });

describe("elapsedOf (sessions-live FR-237)", () => {
  it.each([
    [0, "<1m"],
    [MIN - 1, "<1m"],
    [MIN, "1m"],
    [2 * MIN - 1, "1m"],
    [H - 1, "59m"],
    [H, "1h00"],
    [H + 5 * MIN, "1h05"],
    [10 * H - 1, "9h59"],
    [10 * H, "10h"],
    [36 * H + 59 * MIN, "36h"],
    [48 * H - 1, "47h"],
    [48 * H, "2j"],
    [72 * H - 1, "2j"],
    [400 * 24 * H, "400j"],
    // A creation ahead of this clock.
    [-5 * S, "<1m"],
  ])("shortens %i ms to « %s », rounded down, in 5 characters at most", (ms, expected) => {
    const text = elapsedOf(session(ms), NOW)?.text;

    expect(text).toBe(expected);
    expect(text?.length).toBeLessThanOrEqual(5);
  });

  it("stands still once settled, whatever the time since", () => {
    const settled = session(3 * H, { settledAt: iso(NOW - 2 * H) });

    expect(elapsedOf(settled, NOW)?.text).toBe("1h00");
    expect(elapsedOf(settled, NOW + 5 * H)?.text).toBe("1h00");
  });

  it("gives nothing while the creation time is unknown", () => {
    expect(elapsedOf(session(0, { createdAt: "" }), NOW)).toBeNull();
  });

  it.each([
    ["counting", session(H + 5 * MIN, { workedMs: 12 * MIN + 5 * S }), "Lancée il y a 1 h 05 · temps de travail de Claude : 12 min 05"],
    ["counting, its turn under way added", session(H + 5 * MIN, { workedMs: 12 * MIN, workingSince: iso(NOW - 5 * S) }), "Lancée il y a 1 h 05 · temps de travail de Claude : 12 min 05"],
    ["settled", session(3 * H, { settledAt: iso(NOW - 2 * H), workedMs: 12 * MIN }), "Durée : 1 h · temps de travail de Claude : 12 min"],
    ["with no working time known", session(5 * MIN), "Lancée il y a 5 min"],
    ["in hours up to two days, as the short form", session(36 * H + 5 * MIN), "Lancée il y a 36 h 05"],
    ["in days from there", session(50 * H), "Lancée il y a 2 j"],
  ])("says it in full %s", (_case, s, expected) => {
    expect(elapsedOf(s, NOW)?.title).toBe(expected);
  });
});
