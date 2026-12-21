import { describe, expect, it } from "vitest";
import { versionCompareOf, versionStateOf } from "./versions.ts";

describe("versionStateOf", () => {
  it("reads « À jour » on an equal version", () => {
    expect(versionStateOf("3.23.0", "3.23.0")).toBe("upToDate");
  });

  it("reads « En retard » on any lower number, a patch included", () => {
    expect(versionStateOf("3.23.0", "3.23.1")).toBe("behind");
    expect(versionStateOf("3.10.0", "3.23.0")).toBe("behind");
    expect(versionStateOf("2.99.99", "3.0.0")).toBe("behind");
  });

  it("compares numbers, never text", () => {
    expect(versionStateOf("3.9.0", "3.10.0")).toBe("behind");
    expect(versionStateOf("3.10.0", "3.9.0")).toBe("newer");
  });

  it("reads « Plus récente » on a higher version", () => {
    expect(versionStateOf("3.24.0", "3.23.0")).toBe("newer");
    expect(versionStateOf("3.23.2", "3.23.1")).toBe("newer");
  });

  it("reads « Inconnue » when either is unknown or malformed", () => {
    expect(versionStateOf(null, "3.23.0")).toBe("unknown");
    expect(versionStateOf("3.23.0", null)).toBe("unknown");
    expect(versionStateOf(undefined, undefined)).toBe("unknown");
    expect(versionStateOf("3.23", "3.23.0")).toBe("unknown");
    expect(versionStateOf("3.23.0-beta", "3.23.0")).toBe("unknown");
    expect(versionStateOf("3.23.0", "latest")).toBe("unknown");
  });
});

describe("versionCompareOf", () => {
  it("gives the developed version only when behind", () => {
    expect(versionCompareOf("3.10.0", "3.23.0")).toMatchObject({ version: "3.10.0", developed: "3.23.0", state: "behind", label: "En retard", color: "var(--warn)" });
    expect(versionCompareOf("3.23.0", "3.23.0")).toMatchObject({ developed: null, state: "upToDate", label: "À jour" });
    expect(versionCompareOf("3.24.0", "3.23.0")).toMatchObject({ developed: null, state: "newer", label: "Plus récente" });
    expect(versionCompareOf(null, "3.23.0")).toMatchObject({ version: null, developed: null, state: "unknown", label: "Inconnue", color: undefined });
  });
});
