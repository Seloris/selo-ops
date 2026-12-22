import { describe, expect, it } from "vitest";
import { hidingOf, movedTo, orderedBy, projectOrderOf, projectTabOf, shownTabOf } from "./projectOrder.ts";

describe("projectOrderOf", () => {
  it("reads the stored order of Sessions live, empty when absent or malformed", () => {
    expect(projectOrderOf({ projectOrder: ["b", 3, "a"] })).toEqual(["b", "a"]);
    expect(projectOrderOf(null)).toEqual([]);
    expect(projectOrderOf({ projectOrder: "b" })).toEqual([]);
  });
});

describe("projectTabOf", () => {
  it("reads the stored tab, « Tous » when absent or malformed", () => {
    expect(projectTabOf({ projectTab: "a" })).toBe("a");
    expect(projectTabOf({})).toBeNull();
    expect(projectTabOf(null)).toBeNull();
    expect(projectTabOf({ projectTab: 3 })).toBeNull();
  });
});

describe("hidingOf", () => {
  it("drops the tab of a project unchecked", () => {
    expect(hidingOf(["a"], "a")).toEqual({ hiddenProjectIds: ["a"], projectTab: null });
  });

  it("keeps the tab when another project is unchecked, and « Tous »", () => {
    expect(hidingOf(["b"], "a")).toEqual({ hiddenProjectIds: ["b"], projectTab: "a" });
    expect(hidingOf(["b"], null)).toEqual({ hiddenProjectIds: ["b"], projectTab: null });
  });

  it("stays on « Tous » once the project is checked again", () => {
    const unchecked = hidingOf(["a"], "a");
    expect(hidingOf([], unchecked.projectTab)).toEqual({ hiddenProjectIds: [], projectTab: null });
  });
});

describe("shownTabOf", () => {
  it("keeps the tab of a project that has one", () => {
    expect(shownTabOf("a", ["b", "a"])).toBe("a");
  });

  it("falls back to « Tous » when the project is unchecked or gone, and when no project is read yet", () => {
    expect(shownTabOf("a", ["b"])).toBeNull();
    expect(shownTabOf("a", [])).toBeNull();
  });

  it("stays on « Tous »", () => {
    expect(shownTabOf(null, ["a"])).toBeNull();
  });
});

const id = (s: string) => s;

describe("orderedBy", () => {
  it("keeps the incoming order when nothing is placed", () => {
    expect(orderedBy(["b", "a", "c"], id, [])).toEqual(["b", "a", "c"]);
  });

  it("puts the placed items first in their order, then the others in their incoming order", () => {
    expect(orderedBy(["new2", "a", "new1", "b"], id, ["b", "a"])).toEqual(["b", "a", "new2", "new1"]);
  });

  it("ignores placed ids that are gone", () => {
    expect(orderedBy([{ key: "a" }, { key: "b" }], (x) => x.key, ["gone", "b", "a"])).toEqual([{ key: "b" }, { key: "a" }]);
  });
});

describe("movedTo", () => {
  it("moves an id up and down", () => {
    expect(movedTo(["a", "b", "c"], "c", 1)).toEqual(["a", "c", "b"]);
    expect(movedTo(["a", "b", "c"], "a", 1)).toEqual(["b", "a", "c"]);
  });

  it("clamps the place to the list", () => {
    expect(movedTo(["a", "b"], "a", -1)).toEqual(["a", "b"]);
    expect(movedTo(["a", "b"], "a", 5)).toEqual(["b", "a"]);
  });

  it("leaves the list as it is for an unknown id", () => {
    expect(movedTo(["a", "b"], "x", 0)).toEqual(["a", "b"]);
  });
});
