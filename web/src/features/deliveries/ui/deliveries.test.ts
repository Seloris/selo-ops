import { describe, expect, it } from "vitest";
import { deliveryDays, entryParts, firstDay, hasOlder, type Delivery } from "./deliveries.ts";

// Local noon, so that the local day is the one written whatever the time zone.
const at = (day: string, hour = 12) => new Date(`${day}T${String(hour).padStart(2, "0")}:00:00`).toISOString();
const delivery = (entry: string, day: string, version: string | null, hour = 12): Delivery => ({ entry, sha: `${entry.length}abcdef0`, at: at(day, hour), version, sessionId: null });

describe("deliveryDays", () => {
  const projects = [
    { id: "a", sessionsProjectId: "repo-a", name: "alpha", error: null, entries: [delivery("Ajouté — A1.", "2026-11-30", "0.2", 9), delivery("Corrigé — A2.", "2026-11-30", "0.3", 15), delivery("Ajouté — Old.", "2026-10-01", "0.1")] },
    { id: "b", sessionsProjectId: "repo-b", name: "beta", error: null, entries: [delivery("Modifié — B1.", "2026-11-30", null), delivery("Ajouté — B2.", "2026-12-01", "1.4")] },
    { id: "c", sessionsProjectId: "repo-c", name: "gamma", error: "git failed", entries: [] },
  ];

  it("groups the entries by local day, newest first, each day's projects in the person's order, entries and versions newest first", () => {
    // Act
    const days = deliveryDays(projects, ["repo-b"], "2026-11-02");

    // Assert
    expect(days.map((d) => d.date)).toEqual(["2026-12-01", "2026-11-30"]);
    expect(days[1]?.projects.map((p) => p.id)).toEqual(["b", "a"]);
    expect(days[1]?.projects[1]?.entries.map((e) => e.entry)).toEqual(["Corrigé — A2.", "Ajouté — A1."]);
    expect(days[1]?.projects[1]?.versions).toEqual(["0.3", "0.2"]);
    expect(days[1]?.projects[0]?.versions).toEqual([]);
  });

  it("leaves out the days before the window and says when older entries remain", () => {
    // Assert
    expect(deliveryDays(projects, [], "2026-12-01").map((d) => d.date)).toEqual(["2026-12-01"]);
    expect(hasOlder(projects, "2026-11-02")).toBe(true);
    expect(hasOlder(projects, "2026-10-01")).toBe(false);
  });
});

describe("firstDay", () => {
  it("gives the first day of a window ending today", () => {
    // Assert
    expect(firstDay("2026-12-01", 30)).toBe("2026-11-02");
    expect(firstDay("2026-12-01", 1)).toBe("2026-12-01");
  });
});

describe("entryParts", () => {
  it("keeps the kind as written, in French or English, its colour's kind and the text", () => {
    // Assert
    expect(entryParts("Ajouté — Des tags.")).toEqual({ kind: "added", word: "Ajouté", text: "Des tags." });
    expect(entryParts("Fixed — A due date.")).toEqual({ kind: "fixed", word: "Fixed", text: "A due date." });
    expect(entryParts("Removed — The old page.")).toEqual({ kind: "other", word: "Removed", text: "The old page." });
    expect(entryParts("Just a note.")).toEqual({ kind: "other", word: null, text: "Just a note." });
  });
});
