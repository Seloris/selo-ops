import { describe, expect, it } from "vitest";
import { sinceLabel, unblockCommand } from "./pendingBuild.ts";

describe("unblockCommand", () => {
  it("installs in the target's folder, then rebuilds from the root, for a skipped build", () => {
    expect(unblockCommand({ target: "web", reason: "install" })).toBe("cd web && npm ci && cd .. && node scripts/rebuild-dist.mjs");
  });

  it("rebuilds alone for a failed build", () => {
    expect(unblockCommand({ target: "api", reason: "failed" })).toBe("node scripts/rebuild-dist.mjs");
  });
});

describe("sinceLabel", () => {
  const now = new Date(2026, 10, 17, 15, 0).getTime();

  it("gives the time alone today", () => {
    expect(sinceLabel(new Date(2026, 10, 17, 12, 41).toISOString(), now)).toBe("12:41");
  });

  it("gives the day before the time on an earlier day", () => {
    expect(sinceLabel(new Date(2026, 10, 15, 9, 5).toISOString(), now)).toBe("15 nov. 09:05");
  });
});
