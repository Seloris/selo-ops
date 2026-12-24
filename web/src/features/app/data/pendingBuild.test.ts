import { describe, expect, it } from "vitest";
import { lastFailureText, pendingTitle, sinceLabel, unblockCommand } from "./pendingBuild.ts";

describe("unblockCommand", () => {
  it("installs in the target's folder, then rebuilds from the root, for a skipped build", () => {
    expect(unblockCommand({ target: "web", reason: "install" })).toBe("cd web && npm install --no-save && cd .. && node scripts/rebuild-dist.mjs");
  });

  it("rebuilds alone for a failed build", () => {
    expect(unblockCommand({ target: "api", reason: "failed" })).toBe("node scripts/rebuild-dist.mjs");
  });
});

describe("the selo plugins' failed update (`project` BR-43)", () => {
  const now = new Date(2026, 11, 22, 15, 0).getTime();
  const since = new Date(2026, 11, 22, 12, 41).toISOString();

  it("runs the script alone, whatever the reason", () => {
    expect(unblockCommand({ target: "plugins", reason: "failed" })).toBe("node scripts/rebuild-dist.mjs");
    expect(unblockCommand({ target: "plugins", reason: "install" })).toBe("node scripts/rebuild-dist.mjs");
  });

  it("is said in its own words, a build in the build's", () => {
    expect(pendingTitle({ target: "plugins", reason: "failed", since }, now)).toBe("Mise à jour des plugins selo en échec, l'ancienne version reste installée");
    expect(pendingTitle({ target: "api", reason: "failed", since }, now)).toBe("Build api en échec, l'ancien build est servi");
    expect(pendingTitle({ target: "web", reason: "install", since }, now)).toBe("Build web en attente depuis 12:41");
  });

  it("gives the exit code only when it tells a failure", () => {
    expect(lastFailureText({ at: since, exitCode: 1 }, now)).toBe("Dernier échec 12:41 · code 1");
    expect(lastFailureText({ at: since, exitCode: 0 }, now)).toBe("Dernier échec 12:41");
    expect(lastFailureText({ at: since, exitCode: null }, now)).toBe("Dernier échec 12:41");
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
