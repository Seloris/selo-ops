import { describe, expect, it } from "vitest";
import changelog from "../../../../.planning/changelog.md?raw";
import version from "../../../../VERSION?raw";

// app FR-03: the header shows the repository's VERSION (vite.config.ts); a landing bumps it with the changelog's
// version heading (CLAUDE.md, « Versioning »), so both must agree.
describe("app version", () => {
  it("is the changelog's newest version heading", () => {
    // Act
    const newest = /^## (\d+\.\d+) — /m.exec(changelog)?.[1];

    // Assert
    expect(newest).toBe(version.trim());
  });
});
