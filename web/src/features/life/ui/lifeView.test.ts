import { describe, expect, it } from "vitest";
import {
  addDays,
  areaOpenCount,
  dueDayLabel,
  dueGroupOf,
  dueGroups,
  filingFromKey,
  filingGroups,
  filingKey,
  filingOf,
  filingOptions,
  todayLists,
  toggleTask,
  weekEnd,
  wikiTitleOf,
  withWikiLinks,
  type LifeTodo,
} from "./lifeView.ts";

const todo = (overrides: Partial<LifeTodo> = {}): LifeTodo => ({ id: 1, title: "T", filing: null, dueDate: null, reminderTime: null, repeat: "none", doneOn: null, dueState: null, ...overrides });
const life = {
  areas: [
    { id: 1, name: "Aria", color: "id-3" as const },
    { id: 2, name: "Maison", color: "id-1" as const },
  ],
  projects: [{ id: 10, areaId: 1, name: "Aria Cuisine", description: "", dueDate: null, scratchpad: "" }],
};

describe("days", () => {
  it("adds days across a month's end", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
  });

  it("ends the week on Sunday, today itself on a Sunday", () => {
    expect(weekEnd("2026-12-08")).toBe("2026-12-13");
    expect(weekEnd("2026-12-13")).toBe("2026-12-13");
    expect(weekEnd("2026-12-14")).toBe("2026-12-20");
  });

  it("labels today, tomorrow, then the day and its date", () => {
    expect(dueDayLabel("2026-12-08", "2026-12-08")).toBe("aujourd'hui");
    expect(dueDayLabel("2026-12-09", "2026-12-08")).toBe("demain");
    expect(dueDayLabel("2026-12-14", "2026-12-08")).toMatch(/^lun\.? 14 déc\.?$/);
  });
});

describe("due groups", () => {
  it("files each due date in its group", () => {
    expect(dueGroupOf(null, "2026-12-08")).toBe("none");
    expect(dueGroupOf("2026-12-07", "2026-12-08")).toBe("late");
    expect(dueGroupOf("2026-12-08", "2026-12-08")).toBe("today");
    expect(dueGroupOf("2026-12-13", "2026-12-08")).toBe("week");
    expect(dueGroupOf("2026-12-14", "2026-12-08")).toBe("later");
  });

  it("leaves « Cette semaine » empty on a Sunday", () => {
    expect(dueGroupOf("2026-12-14", "2026-12-13")).toBe("later");
  });

  it("orders the groups and their to-dos by day, empty groups left out", () => {
    const groups = dueGroups([todo({ id: 1, dueDate: "2026-12-20" }), todo({ id: 2 }), todo({ id: 3, dueDate: "2026-12-01" }), todo({ id: 4, dueDate: "2026-11-30" })], "2026-12-08");
    expect(groups.map((g) => [g.group, g.todos.map((x) => x.id)])).toEqual([
      ["late", [4, 3]],
      ["later", [1]],
      ["none", [2]],
    ]);
  });
});

describe("filings", () => {
  it("names an Area, a project under its Area, and nothing for none or a gone one", () => {
    expect(filingOf({ kind: "area", id: 1 }, life)).toEqual({ label: "Aria", name: "Aria", color: "id-3", to: "/life/areas/1" });
    expect(filingOf({ kind: "project", id: 10 }, life)).toEqual({ label: "Aria › Aria Cuisine", name: "Aria Cuisine", color: "id-3", to: "/life/projects/10" });
    expect(filingOf(null, life)).toBeNull();
    expect(filingOf({ kind: "area", id: 9 }, life)).toBeNull();
  });

  it("round-trips a filing through its select value", () => {
    expect(filingFromKey(filingKey({ kind: "project", id: 10 }))).toEqual({ kind: "project", id: 10 });
    expect(filingFromKey(filingKey(null))).toBeNull();
    expect(filingFromKey("area:x")).toBeNull();
  });

  it("offers none, then each Area followed by its projects", () => {
    expect(filingOptions(life).map((o) => o.label)).toEqual(["Sans rangement", "Aria", "Aria › Aria Cuisine", "Maison"]);
  });

  it("counts an Area's open to-dos, its projects' included", () => {
    const todos = [todo({ filing: { kind: "area", id: 1 } }), todo({ filing: { kind: "project", id: 10 } }), todo({ filing: { kind: "project", id: 10 }, doneOn: "2026-12-08" }), todo({ filing: { kind: "area", id: 2 } })];
    expect(areaOpenCount(1, { ...life, todos })).toBe(2);
  });

  it("groups open to-dos by filing, « Sans rangement » last", () => {
    const todos = [todo({ id: 1 }), todo({ id: 2, filing: { kind: "area", id: 2 } }), todo({ id: 3, filing: { kind: "project", id: 10 } }), todo({ id: 4, doneOn: "2026-12-08" })];
    expect(filingGroups(todos, life).map((g) => [g.label, g.todos.map((x) => x.id)])).toEqual([
      ["Aria › Aria Cuisine", [3]],
      ["Maison", [2]],
      ["Sans rangement", [1]],
    ]);
  });
});

describe("today", () => {
  it("lists late, due today and checked today, and counts them", () => {
    const lists = todayLists([todo({ id: 1, dueDate: "2026-12-01" }), todo({ id: 2, dueDate: "2026-12-08" }), todo({ id: 3, dueDate: "2026-12-08", doneOn: "2026-12-08" }), todo({ id: 4, doneOn: "2026-12-07" }), todo({ id: 5 })], "2026-12-08");
    expect([lists.late, lists.due, lists.done].map((l) => l.map((x) => x.id))).toEqual([[1], [2], [3]]);
    expect(lists.total).toBe(3);
  });
});

describe("notes", () => {
  it("turns [[Titre]] and [[Titre|texte]] into wiki links", () => {
    expect(withWikiLinks("Voir [[Vision Aria]] et [[Plan de lancement|le plan]].")).toBe("Voir [Vision Aria](#wiki:Vision%20Aria) et [le plan](#wiki:Plan%20de%20lancement).");
    expect(wikiTitleOf("#wiki:Vision%20Aria")).toBe("Vision Aria");
    expect(withWikiLinks("[[Vision Aria#Cap]] et [[Vision Aria#Cap|le cap]]")).toBe("[Vision Aria](#wiki:Vision%20Aria) et [le cap](#wiki:Vision%20Aria)");
    expect(wikiTitleOf("https://example.com")).toBeNull();
  });

  it("encodes a title's parentheses, so that the link still parses", () => {
    expect(withWikiLinks("[[Note (v2]]")).toBe("[Note (v2](#wiki:Note%20%28v2)");
    expect(wikiTitleOf("#wiki:Note%20%28v2")).toBe("Note (v2");
  });

  it("leaves [[…]] in code as written", () => {
    expect(withWikiLinks("a `[[X]]` b [[Y]]\n```\n[[Z]]\n```\n[[W]]")).toBe("a `[[X]]` b [Y](#wiki:Y)\n```\n[[Z]]\n```\n[W](#wiki:W)");
    expect(withWikiLinks("```\n[[Open]]")).toBe("```\n[[Open]]");
  });

  it("leaves an unclosed or empty link as written", () => {
    expect(withWikiLinks("[[ouvert et [[]]")).toBe("[[ouvert et [[]]");
  });

  it("toggles the box of one line only", () => {
    const text = "# T\n- [ ] un\n- [x] deux\ntexte";
    expect(toggleTask(text, 2)).toBe("# T\n- [x] un\n- [x] deux\ntexte");
    expect(toggleTask(text, 3)).toBe("# T\n- [ ] un\n- [ ] deux\ntexte");
    expect(toggleTask(text, 4)).toBe(text);
    expect(toggleTask(text, 9)).toBe(text);
  });
});
