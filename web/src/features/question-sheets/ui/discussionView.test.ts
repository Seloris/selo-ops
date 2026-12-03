import { describe, expect, it } from "vitest";
import { activeOf, addableOf, columnsOf, conclusionsAt, discussTargetOf, MAIN, shownMessagesOf, tabNameOf, tabsOf, titleOf, type Conclusion, type ThreadMessage } from "./discussionView.ts";
import type { SheetDiscussion, SheetPoint } from "./sheetView.ts";

const discussion = (id: string, patch: Partial<SheetDiscussion> = {}): SheetDiscussion => ({
  id,
  isMain: false,
  sessionId: `s-${id}`,
  state: "your-turn",
  numbers: [],
  startedAt: "2026-12-03T10:00:00.000Z",
  endedAt: null,
  conclusions: [],
  pendingMessages: [],
  ...patch,
});

const point = (number: string, patch: Partial<SheetPoint> = {}): SheetPoint => ({
  number,
  kind: "question",
  title: `Commandes ${number}`,
  context: "Le fournil ouvre à 6 h 30.",
  proposal: null,
  source: null,
  status: "open",
  discussionId: null,
  text: "",
  isAgreed: false,
  isNew: false,
  isWithdrawn: false,
  previous: null,
  send: null,
  ...patch,
});

const conclusion = (id: string, offset: number, state: Conclusion["state"] = "waiting"): Conclusion => ({ id, number: "Q1", text: "Ne pas les afficher.", at: "2026-12-03T11:00:00.000Z", offset, state, settledAt: null });

const message = (offset: number, role: ThreadMessage["role"], parts: ThreadMessage["parts"], unreadable: string | null = null): ThreadMessage => ({ offset, role, at: null, parts, received: null, messageIds: [], numbers: [], unreadable });

describe("tabsOf (sessions-live FR-172)", () => {
  const main = discussion("m", { isMain: true });
  it("keeps « Fiche » first, before its first message too, then those opened apart and not ended", () => {
    const sheet = { state: "open" as const, discussions: [discussion("a", { numbers: ["Q3"] }), discussion("b", { state: "ended" })] };
    expect(tabsOf(sheet).map((tab) => tab.key)).toEqual([MAIN, "a"]);
    expect(tabsOf({ state: "open", discussions: [main] })[0]?.discussion).toBe(main);
  });
  it("shows every discussion a closed sheet had, ended", () => {
    const sheet = { state: "closed" as const, discussions: [discussion("m", { isMain: true, state: "ended" }), discussion("b", { state: "ended" })] };
    expect(tabsOf(sheet).map((tab) => tab.key)).toEqual([MAIN, "b"]);
    expect(tabsOf({ state: "closed", discussions: [discussion("b", { state: "ended" })] }).map((tab) => tab.key)).toEqual(["b"]);
  });
});

describe("columnsOf (sessions-live FR-175)", () => {
  const tabs = ["main", "a", "b"].map((key) => ({ key, discussion: undefined }));
  it("puts every tab in one column outside the full screen", () => {
    expect(columnsOf(tabs, false).map((c) => c.map((t) => t.key))).toEqual([["main", "a", "b"]]);
  });
  it("gives one discussion the width, two side by side, three or more « Fiche » then tabs", () => {
    expect(columnsOf(tabs.slice(0, 1), true).map((c) => c.map((t) => t.key))).toEqual([["main"]]);
    expect(columnsOf(tabs.slice(0, 2), true).map((c) => c.map((t) => t.key))).toEqual([["main"], ["a"]]);
    expect(columnsOf(tabs, true).map((c) => c.map((t) => t.key))).toEqual([["main"], ["a", "b"]]);
  });
  it("shows the tab picked when the column holds it, else its first", () => {
    expect(activeOf(tabs, "b")?.key).toBe("b");
    expect(activeOf(tabs.slice(1), "main")?.key).toBe("a");
  });
});

describe("names", () => {
  it("names « Fiche » and a discussion apart by its points", () => {
    expect(tabNameOf({ key: MAIN, discussion: undefined })).toBe("Fiche");
    expect(tabNameOf({ key: "a", discussion: discussion("a", { numbers: ["Q3", "D14"] }) })).toBe("Q3, D14");
  });
  it("titles a discussion of one point with that point", () => {
    const points = [point("Q3")];
    expect(titleOf({ key: MAIN, discussion: undefined }, points)).toBe("Discussion de la fiche");
    expect(titleOf({ key: "a", discussion: discussion("a", { numbers: ["Q3"] }) }, points)).toBe("Q3 · Commandes Q3");
    expect(titleOf({ key: "a", discussion: discussion("a", { numbers: ["Q3", "D1"] }) }, points)).toBe("Q3, D1");
  });
});

describe("« Discuter » and « Ajouter un point » (sessions-live FR-171)", () => {
  const sheet = { points: [point("Q1"), point("Q3"), point("Q4", { isWithdrawn: true }), point("D1")], discussions: [discussion("a", { numbers: ["Q3"] }), discussion("b", { numbers: ["D1"], state: "ended" })] };
  it("goes to the discussion apart that holds the point, else « Fiche »", () => {
    expect(discussTargetOf(sheet, "Q3")).toBe("a");
    expect(discussTargetOf(sheet, "D1")).toBe(MAIN);
  });
  it("offers the points neither withdrawn, picked, nor apart", () => {
    expect(addableOf(sheet, ["Q1"]).map((p) => p.number)).toEqual(["D1"]);
  });
});

describe("the thread (sessions-live FR-171, FR-172)", () => {
  it("drops a reply its conclusion block emptied, and joins the tool calls", () => {
    const tool = { kind: "tool", name: "Read", target: "a" } as ThreadMessage["parts"][number];
    const text = { kind: "text", text: "Je compare." } as ThreadMessage["parts"][number];
    const shown = shownMessagesOf([message(1, "person", [text]), message(2, "claude", [text]), message(3, "claude", [tool]), message(4, "claude", []), message(5, "claude", [text], "illisible")]);
    expect(shown.map((m) => [m.offset, m.parts.length])).toEqual([
      [1, 1],
      [2, 2],
      [5, 1],
    ]);
  });
  it("anchors each waiting or accepted conclusion under its message or the last one before it", () => {
    const at = conclusionsAt([{ offset: 2 }, { offset: 6 }], [conclusion("c1", 2), conclusion("c2", 4, "accepted"), conclusion("c3", 1), conclusion("c4", 6, "refused")]);
    expect([...at.entries()].map(([offset, list]) => [offset, list.map((c) => c.id)])).toEqual([[2, ["c1", "c2", "c3"]]]);
    expect(conclusionsAt([], [conclusion("c1", 2)]).size).toBe(0);
  });
});
