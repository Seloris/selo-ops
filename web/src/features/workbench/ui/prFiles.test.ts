import { describe, expect, it } from "vitest";
import { startsFolded } from "./prFiles.ts";

const file = (name: string, added: number | null, removed: number | null) => ({ file: name, added, removed });

describe("startsFolded (workbench FR-28)", () => {
  it("unfolds a small text file", () => {
    expect(startsFolded(file("web/src/App.tsx", 300, 200))).toBe(false);
  });
  it("folds a file beyond 500 lines changed, added plus removed", () => {
    expect(startsFolded(file("api/src/big.ts", 400, 101))).toBe(true);
  });
  it("folds a binary file", () => {
    expect(startsFolded(file("web/public/logo.png", null, null))).toBe(true);
  });
  it("folds a lockfile, wherever it sits", () => {
    for (const name of ["package-lock.json", "web/package-lock.json", "pnpm-lock.yaml", "yarn.lock", "desktop/Cargo.lock", "Gemfile.lock"]) expect(startsFolded(file(name, 1, 0))).toBe(true);
  });
  it("does not take a name merely holding « lock » for a lockfile", () => {
    expect(startsFolded(file("src/lockScreen.ts", 1, 0))).toBe(false);
  });
});
