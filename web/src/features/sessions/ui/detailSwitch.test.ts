import { describe, expect, it } from "vitest";
import { frontOf } from "./detailSwitch.ts";

describe("frontOf", () => {
  it("shows the one open when only one is", () => {
    expect(frontOf(true, false, "workbench")).toBe("session");
    expect(frontOf(false, true, "session")).toBe("workbench");
    expect(frontOf(false, false, null)).toBeNull();
  });

  it("shows the Dashboard Projet with both open, unless the address names the session", () => {
    expect(frontOf(true, true, null)).toBe("workbench");
    expect(frontOf(true, true, "other")).toBe("workbench");
    expect(frontOf(true, true, "session")).toBe("session");
  });
});
