import { describe, expect, it } from "vitest";
import { parseIdeas } from "../../src/features/projects/projects.landings.js";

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
