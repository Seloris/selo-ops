import { describe, expect, it } from "vitest";
import { workedText } from "./workedTime.ts";

const NOW = Date.parse("2026-12-22T12:00:00.000Z");
const ago = (s: number) => new Date(NOW - s * 1000).toISOString();
const MIN = 60_000;

describe("workedText (`session` BR-103)", () => {
  it.each([
    ["nothing while unknown", null, null, null],
    ["zero", 0, null, "0 s"],
    ["seconds", 42_000, null, "42 s"],
    ["minutes to the second", 12 * MIN + 5_000, null, "12 min 05"],
    ["hours to the minute", 125 * MIN + 5_000, null, "2 h 05"],
    ["a day of work and more in hours, never in days", 26 * 60 * MIN + 5 * MIN, null, "26 h 05"],
    ["the turn under way added, until now", 3 * MIN, ago(70), "4 min 10"],
    ["a turn whose last line is ahead of this clock", 3 * MIN, ago(-5), "3 min"],
  ])("gives %s", (_case, workedMs, workingSince, expected) => {
    expect(workedText({ workedMs, workingSince }, NOW)).toBe(expected);
  });
});
