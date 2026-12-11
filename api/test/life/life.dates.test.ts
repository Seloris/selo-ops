import { describe, expect, it } from "vitest";
import { dueStateOf, nextOccurrence } from "../../src/features/life/life.dates.js";

// `life` BR-02: the repetitions and the due states, on local days.
describe("life dates", () => {
  it("moves a daily one checked today to tomorrow", () => {
    expect(nextOccurrence("2026-06-10", "daily", "2026-06-10", 10)).toBe("2026-06-11");
  });

  it("moves a late daily one to its first occurrence after today", () => {
    expect(nextOccurrence("2026-06-01", "daily", "2026-06-10", 1)).toBe("2026-06-11");
  });

  it("moves a weekly one checked early to the week after its due date", () => {
    expect(nextOccurrence("2026-06-12", "weekly", "2026-06-10", 12)).toBe("2026-06-19");
  });

  it("moves a monthly one on the 31st to the last day of a shorter month, then back to the 31st", () => {
    expect(nextOccurrence("2027-01-31", "monthly", "2027-01-31", 31)).toBe("2027-02-28");
    expect(nextOccurrence("2027-02-28", "monthly", "2027-02-28", 31)).toBe("2027-03-31");
  });

  it("moves a monthly one across the year's end", () => {
    expect(nextOccurrence("2026-12-15", "monthly", "2026-12-15", 15)).toBe("2027-01-15");
  });

  it("reads late before today, today on it, and neither once checked or with no date", () => {
    expect(dueStateOf("2026-06-09", null, "2026-06-10")).toBe("late");
    expect(dueStateOf("2026-06-10", null, "2026-06-10")).toBe("today");
    expect(dueStateOf("2026-06-11", null, "2026-06-10")).toBeNull();
    expect(dueStateOf("2026-06-09", "2026-06-10", "2026-06-10")).toBeNull();
    expect(dueStateOf(null, null, "2026-06-10")).toBeNull();
  });
});
