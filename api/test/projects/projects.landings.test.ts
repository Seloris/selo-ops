import { describe, expect, it } from "vitest";
import { landingVersionOf, parseIdeas } from "../../src/features/projects/projects.landings.js";

// `project` BR-08: the ideas of `.planning/ideas.md`, read in the file's order.

describe("parseIdeas", () => {
  it("reads one scope per section and one idea per dated line, its bold title apart", () => {
    // Arrange
    const text = ["# Ideas", "", "The person's ideas.", "", "## catalog", "", "- 2026-10-20 — **Wishlist:** keep products for later.", "", "## app", "", "- 2026-10-21 — **Dark theme**: a dark theme."].join("\n");

    // Act
    const ideas = parseIdeas(text);

    // Assert
    expect(ideas).toEqual([
      { scope: "catalog", date: "2026-10-20", title: "Wishlist", text: "keep products for later." },
      { scope: "app", date: "2026-10-21", title: "Dark theme", text: "a dark theme." },
    ]);
  });

  it("reads a line with - in place of — and no bold, its title the words before the first colon, else none", () => {
    // Arrange
    const text = ["## app", "- 2026-10-22 - Terminal mode: drive sessions from a terminal.", "- 2026-10-23 — just a thought with no title", "- not dated — ignored", "  - 2026-10-24 — nested, ignored"].join("\r\n");

    // Act
    const ideas = parseIdeas(text);

    // Assert
    expect(ideas).toEqual([
      { scope: "app", date: "2026-10-22", title: "Terminal mode", text: "drive sessions from a terminal." },
      { scope: "app", date: "2026-10-23", title: null, text: "just a thought with no title" },
    ]);
  });
});

// sessions-live FR-105: the version a landing gives.
describe("landingVersionOf", () => {
  const line = "Added — Tag filter.";
  const base = (lines: string[]) => ({ lines, version: "0.10" });
  const intro = ["# Changelog", `Example: - ${line}`, ""];

  it("reads the heading that holds the whole line, with or without its dash", () => {
    expect(landingVersionOf(base([...intro, "## 1.0 — 2026-11-18", "", `- ${line}`]), line, false)).toEqual({ version: "1.0", isPlanned: false });
    expect(landingVersionOf(base([...intro, "## 1.0 — 2026-11-18", "", line]), `- ${line}`, false)).toEqual({ version: "1.0", isPlanned: false });
  });

  it("gives the planned version while the line is under Unreleased or not on the base yet, for a live landing", () => {
    expect(landingVersionOf(base([...intro, "## Unreleased", "", `- ${line}`]), line, true)).toEqual({ version: "0.10", isPlanned: true });
    expect(landingVersionOf(base([...intro, "## 0.9 — 2026-11-01"]), line, true)).toEqual({ version: "0.10", isPlanned: true });
  });

  it("gives none for a failed or dropped landing whose line never reached the base", () => {
    expect(landingVersionOf(base([...intro, "## 0.9 — 2026-11-01"]), line, false)).toBeNull();
  });

  it("gives none without a changelog line, and ignores a line that only contains it or sits above the first heading", () => {
    expect(landingVersionOf(base(["## 1.0 — 2026-11-18", `- ${line}`]), null, true)).toBeNull();
    expect(landingVersionOf(base([...intro, "## 1.0 — 2026-11-18", `- ${line} More.`]), line, false)).toBeNull();
    expect(landingVersionOf(base([`- ${line}`, "## 1.0 — 2026-11-18"]), line, false)).toBeNull();
  });
});
