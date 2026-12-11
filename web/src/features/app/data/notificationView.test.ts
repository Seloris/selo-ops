import { describe, expect, it } from "vitest";
import { ageText, byDay, remindersOf, unreadCount, type Notification } from "./notificationView.ts";

const NOW = new Date(2026, 10, 30, 15, 0).getTime();
const notice = (id: number, at: Date, isRead = false): Notification => ({
  id, sessionId: `s${id}`, projectId: "p", projectName: "selo-ops", state: "job-done", title: "r", createdAt: at.toISOString(), isRead,
});

describe("the notification centre's list (app FR-35)", () => {
  it("groups the notifications by day, newest first", () => {
    // Arrange
    const list = [notice(3, new Date(2026, 10, 30, 14, 58)), notice(2, new Date(2026, 10, 29, 18, 42), true), notice(1, new Date(2026, 9, 22, 9, 0), true)];

    // Act
    const groups = byDay(list, NOW);

    // Assert
    expect(groups.map((g) => [g.label, g.items.map((n) => n.id)])).toEqual([["Aujourd’hui", [3]], ["Hier", [2]], ["22 oct.", [1]]]);
    expect(unreadCount(list)).toBe(1);
  });

  it("says an age today, else the day and the time", () => {
    expect(ageText(new Date(2026, 10, 30, 14, 58).toISOString(), NOW)).toBe("il y a 2 min");
    expect(ageText(new Date(2026, 10, 29, 18, 42).toISOString(), NOW)).toBe("hier à 18:42");
    expect(ageText(new Date(2026, 9, 22, 9, 5).toISOString(), NOW)).toBe("22 oct. à 09:05");
  });
});

describe("the reminders a window raises (life BR-03)", () => {
  const reminder = (id: number): Notification => ({ ...notice(id, new Date(2026, 10, 30, 14, 0)), state: "reminder", sessionId: "7", projectId: "", projectName: "Maison" });

  it("raises nothing at the first read, then each new reminder once", () => {
    // Arrange
    const first = remindersOf(null, [reminder(1), notice(2, new Date(2026, 10, 30, 14, 0))]);

    // Act
    const second = remindersOf(first.seen, [reminder(3), reminder(1), notice(4, new Date(2026, 10, 30, 14, 5))]);
    const third = remindersOf(second.seen, [reminder(3), reminder(1)]);

    // Assert
    expect(first.raised).toEqual([]);
    expect(second.raised.map((n) => n.id)).toEqual([3]);
    expect(third.raised).toEqual([]);
  });
});
