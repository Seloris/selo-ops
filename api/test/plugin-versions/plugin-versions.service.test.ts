import { describe, expect, it } from "vitest";
import { compareVersion } from "../../src/features/plugin-versions/plugin-versions.service.js";

// `project` BR-39: a version against the developed one.
describe("compareVersion", () => {
  it.each([
    ["3.23.0", "3.23.0", "upToDate"],
    ["3.22.9", "3.23.0", "behind"],
    ["3.23.0", "3.23.1", "behind"],
    ["2.99.99", "3.0.0", "behind"],
    ["3.10.0", "3.9.0", "newer"],
    ["4.0.0", "3.23.0", "newer"],
    [null, "3.23.0", "unknown"],
    ["3.23.0", null, "unknown"],
    ["3.23", "3.23.0", "unknown"],
    ["3.23.0-beta", "3.23.0", "unknown"],
    ["3.23.0", "next", "unknown"],
  ] as const)("reads %s against %s as %s", (version, developed, state) => {
    expect(compareVersion(version, developed)).toBe(state);
  });
});
