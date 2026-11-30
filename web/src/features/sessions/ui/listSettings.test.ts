import { describe, expect, it } from "vitest";
import { changedSettingsCount } from "./listSettings.ts";

const DEFAULTS = { view: "list", grouping: "project", hiddenProjectCount: 0, showClosed: false, areCategoriesShown: true, isProjectOrderSet: false };

describe("changedSettingsCount", () => {
  it("counts nothing at the defaults", () => {
    expect(changedSettingsCount(DEFAULTS)).toBe(0);
  });

  it("counts each setting changed once", () => {
    expect(changedSettingsCount({ ...DEFAULTS, view: "cards" })).toBe(1);
    expect(changedSettingsCount({ ...DEFAULTS, isProjectOrderSet: true })).toBe(1);
    expect(changedSettingsCount({ view: "cards", grouping: "none", hiddenProjectCount: 3, showClosed: true, areCategoriesShown: false, isProjectOrderSet: true })).toBe(6);
  });
});
