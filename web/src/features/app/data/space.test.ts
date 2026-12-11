import { describe, expect, it } from "vitest";
import { pageOfSpace, spaceOf, withLastPage } from "./space.ts";

describe("spaces", () => {
  it("reads LifeOS under /life only", () => {
    expect(spaceOf("/life")).toBe("life");
    expect(spaceOf("/life/notes/a")).toBe("life");
    expect(spaceOf("/lifestyle")).toBe("code");
    expect(spaceOf("/")).toBe("code");
    expect(spaceOf("/projects")).toBe("code");
  });

  it("opens « Live » and « Aujourd'hui » at first", () => {
    expect(pageOfSpace("code", null)).toBe("/");
    expect(pageOfSpace("life", "broken")).toBe("/life");
  });

  it("opens the last page of each space seen, its query kept", () => {
    const stored = withLastPage(withLastPage(null, "/servers"), "/life/todo?todo=3");
    expect(pageOfSpace("code", stored)).toBe("/servers");
    expect(pageOfSpace("life", stored)).toBe("/life/todo?todo=3");
  });

  it("ignores a stored page of the other space or not a path", () => {
    expect(pageOfSpace("life", { life: "/servers" })).toBe("/life");
    expect(pageOfSpace("code", { code: "https://example.com" })).toBe("/");
  });
});
