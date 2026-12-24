import { describe, expect, it } from "vitest";
import { hasQuotas, quotaHoldName, quotaHoldText, quotaView, rememberingQuota, sendAskingQuota } from "./usageQuotas.ts";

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

describe("quota hold (`session` BR-68, app FR-37)", () => {
  it("names the window and its share rounded", () => {
    expect(quotaHoldName({ window: "fiveHour", utilization: 92.6, resetsAt: null })).toBe("Quota 5 h à 93 %");
    expect(quotaHoldName({ window: "sevenDay", utilization: 90, resetsAt: null })).toBe("Quota hebdomadaire à 90 %");
  });

  it("says until when the launches pause, the day before the time when it is not today", () => {
    expect(quotaHoldText({ window: "fiveHour", utilization: 95, resetsAt: at(18, 13) }, NOW)).toBe("Quota proche : lancements en pause jusqu’à 13:00");
    expect(quotaHoldText({ window: "sevenDay", utilization: 95, resetsAt: at(21, 8) }, NOW)).toBe("Quota proche : lancements en pause jusqu’à 21 nov. 08:00");
    expect(quotaHoldText({ window: "sevenDay", utilization: 95, resetsAt: null }, NOW)).toBe("Quota proche : lancements en pause");
  });
});

describe("sendAskingQuota (`session` BR-68)", () => {
  const hold = { window: "fiveHour" as const, utilization: 95, resetsAt: null };
  const refused = { error: { code: "quota_near", quota: hold } };

  it("sends again with the override on the person's yes", async () => {
    const sent: boolean[] = [];
    const result = await sendAskingQuota((isOverride) => (sent.push(isOverride), Promise.resolve(isOverride ? {} : refused)), () => Promise.resolve(true));
    expect(sent).toEqual([false, true]);
    expect(result).toEqual({});
  });

  it("keeps the refusal on a no, and asks nothing for another failure", async () => {
    let asked = 0;
    const ask = () => (asked++, Promise.resolve(false));
    expect(await sendAskingQuota(() => Promise.resolve(refused), ask)).toBe(refused);
    expect(await sendAskingQuota(() => Promise.resolve({ error: { code: "launch_failed" } }), ask)).toEqual({ error: { code: "launch_failed" } });
    expect(asked).toBe(1);
  });
});

describe("rememberingQuota (`session` BR-68, app FR-47)", () => {
  const refused = { error: { code: "quota_near", quota: { window: "fiveHour" as const, utilization: 95, resetsAt: null } } };

  it("keeps the person's yes for the launch sent again, and asks again after a no", async () => {
    const answers = [false, true];
    let asked = 0;
    const sent: boolean[] = [];
    const sendOnce = rememberingQuota(() => Promise.resolve(answers[asked++] ?? false));
    const send = () => sendOnce((isOverride) => (sent.push(isOverride), Promise.resolve(isOverride ? {} : refused)));
    expect(await send()).toBe(refused);
    expect(await send()).toEqual({});
    expect(await send()).toEqual({});
    expect(asked).toBe(2);
    expect(sent).toEqual([false, false, true, true]);
  });
});

describe("hasQuotas", () => {
  it("is false until one window is known", () => {
    expect(hasQuotas(undefined)).toBe(false);
    expect(hasQuotas({ fiveHour: null, sevenDay: null, hold: null })).toBe(false);
    expect(hasQuotas({ fiveHour: null, sevenDay: { utilization: 1, resetsAt: null }, hold: null })).toBe(true);
  });
});
