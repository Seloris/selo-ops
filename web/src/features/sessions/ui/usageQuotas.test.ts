import { describe, expect, it } from "vitest";
import { hasQuotas, quotaView } from "./usageQuotas.ts";

const NOW = new Date(2026, 10, 18, 10, 0).getTime();
const at = (day: number, hour: number) => new Date(2026, 10, day, hour, 0).toISOString();

describe("quotaView", () => {
  it("gives the share and today's reset time alone", () => {
    expect(quotaView({ utilization: 42, resetsAt: at(18, 13) }, NOW)).toEqual({ percent: "42 %", ratio: 0.42, level: "ok", reset: { time: "13:00", day: null } });
  });

  it("gives the day with the time of a reset on another day", () => {
    expect(quotaView({ utilization: 60, resetsAt: at(21, 8) }, NOW).reset).toEqual({ time: "08:00", day: "21 nov." });
  });

  it("has no reset time when Claude gives none, and caps the bar at full", () => {
    expect(quotaView({ utilization: 120, resetsAt: null }, NOW)).toEqual({ percent: "120 %", ratio: 1, level: "danger", reset: null });
  });

  it("colours the ring green under 70 %, amber from 70 %, rose from 90 %", () => {
    const level = (utilization: number) => quotaView({ utilization, resetsAt: null }, NOW).level;
    expect([level(0), level(69), level(69.6), level(70), level(89), level(89.5), level(100)]).toEqual(["ok", "ok", "warn", "warn", "warn", "danger", "danger"]);
  });
});

describe("hasQuotas", () => {
  it("is false until one window is known", () => {
    expect(hasQuotas(undefined)).toBe(false);
    expect(hasQuotas({ fiveHour: null, sevenDay: null })).toBe(false);
    expect(hasQuotas({ fiveHour: null, sevenDay: { utilization: 1, resetsAt: null } })).toBe(true);
  });
});
