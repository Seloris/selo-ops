import { describe, expect, it } from "vitest";
import { hasQuotas, quotaView, resetText } from "./usageQuotas.ts";

const NOW = new Date(2026, 10, 18, 10, 0).getTime();
const at = (day: number, hour: number) => new Date(2026, 10, day, hour, 0).toISOString();

describe("quotaView", () => {
  it("gives the share and today's reset time alone", () => {
    expect(quotaView({ utilization: 42, resetsAt: at(18, 13) }, NOW)).toEqual({ percent: "42 %", ratio: 0.42, reset: { time: "13:00", day: null } });
  });

  it("gives the day with the time of a reset on another day", () => {
    expect(quotaView({ utilization: 60, resetsAt: at(21, 8) }, NOW).reset).toEqual({ time: "08:00", day: "21 nov." });
  });

  it("has no reset time when Claude gives none, and caps the bar at full", () => {
    expect(quotaView({ utilization: 120, resetsAt: null }, NOW)).toEqual({ percent: "120 %", ratio: 1, reset: null });
  });
});

describe("resetText", () => {
  it("reads the time alone today, the day first another day", () => {
    expect(resetText({ time: "13:00", day: null })).toBe("13:00");
    expect(resetText({ time: "08:00", day: "21 nov." })).toBe("21 nov. 08:00");
  });
});

describe("hasQuotas", () => {
  it("is false until one window is known", () => {
    expect(hasQuotas(undefined)).toBe(false);
    expect(hasQuotas({ fiveHour: null, sevenDay: null })).toBe(false);
    expect(hasQuotas({ fiveHour: null, sevenDay: { utilization: 1, resetsAt: null } })).toBe(true);
  });
});
