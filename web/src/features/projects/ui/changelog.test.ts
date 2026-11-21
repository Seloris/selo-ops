import { describe, expect, it } from "vitest";
import { dayTimes, frenchDate, frenchTime, kindCounts, localDay, parseChangelog, parseEntry, relativeDay, timelineDays } from "./changelog.ts";

describe("parseEntry", () => {
  it("reads the three kinds", () => {
    // Act
    const kinds = ["Added — A.", "Changed — B.", "Fixed — C."].map((l) => parseEntry(l).kind);

    // Assert
    expect(kinds).toEqual(["added", "changed", "fixed"]);
  });

  it("reads the blueprint link as a path from the project's root, out of the text", () => {
    // Act
    const entry = parseEntry("Added — Tags on a todo. ([blueprint](blueprints/2026-01-02-tags.md))");

    // Assert
    expect(entry).toEqual({ kind: "added", label: null, text: "Tags on a todo.", blueprint: ".planning/blueprints/2026-01-02-tags.md" });
  });

  it("accepts a bold kind, an en dash, a hyphen or a colon, in any case", () => {
    // Act
    const entries = ["**Added** — A.", "fixed – B.", "Changed - C.", "ADDED: D."].map(parseEntry);

    // Assert
    expect(entries.map((e) => [e.kind, e.text])).toEqual([["added", "A."], ["fixed", "B."], ["changed", "C."], ["added", "D."]]);
  });

  it("keeps an unknown kind as a note with its word", () => {
    // Act
    const entry = parseEntry("Removed — The old export.");

    // Assert
    expect(entry).toEqual({ kind: "other", label: "Removed", text: "The old export.", blueprint: null });
  });

  it("keeps a line with no kind as a note, whole", () => {
    // Act
    const entry = parseEntry("Header moved to the top.");

    // Assert
    expect(entry).toEqual({ kind: "other", label: null, text: "Header moved to the top.", blueprint: null });
  });

  it("reads the kinds written in French, accented or not", () => {
    // Act
    const kinds = ["Ajouté — A.", "Modifié — B.", "Corrigé — C.", "CORRECTION : D.", "Ajoute — E."].map((l) => parseEntry(l).kind);

    // Assert
    expect(kinds).toEqual(["added", "changed", "fixed", "fixed", "added"]);
  });

  it("keeps a colon after an unknown word in the text", () => {
    // Act
    const entries = ["API: the export is faster.", "**Title:** text."].map(parseEntry);

    // Assert
    expect(entries.map((e) => [e.kind, e.label, e.text])).toEqual([
      ["other", null, "API: the export is faster."],
      ["other", null, "**Title:** text."],
    ]);
  });

  it("does not take a hyphenated word for a kind", () => {
    // Act
    const entry = parseEntry("Side-panel now opens wider.");

    // Assert
    expect(entry.kind).toBe("other");
    expect(entry.text).toBe("Side-panel now opens wider.");
  });
});

describe("parseChangelog", () => {
  it("reads the days newest first, their entries in order, the intro left out", () => {
    // Arrange
    const source = [
      "# Changelog",
      "",
      "What changed. Format: `- {Added|Changed|Fixed} — …`.",
      "- Not an entry: the intro.",
      "",
      "## 2026-10-27",
      "",
      "- Fixed — One.",
      "- Added — Two.",
      "",
      "## 2026-10-20",
      "",
      "- Changed — Three.",
    ].join("\r\n");

    // Act
    const days = parseChangelog(source);

    // Assert
    expect(days.map((d) => [d.date, d.entries.map((e) => e.text)])).toEqual([
      ["2026-10-27", ["One.", "Two."]],
      ["2026-10-20", ["Three."]],
    ]);
  });

  it("reads a version heading with its date, and the dated days under a version, a `###` that is no date skipped", () => {
    // Arrange
    const source = [
      "## 0.2 — 2026-11-18",
      "- Added — Version.",
      "## 0.1 — 2026-10-27 to 2026-11-18",
      "### 2026-11-18",
      "- Fixed — One.",
      "### Added",
      "- Added — Two.",
      "### 2026-10-27",
      "- Changed — Three.",
      "## 2026-10-01",
      "- Fixed — Four.",
    ].join("\n");

    // Act
    const days = parseChangelog(source);

    // Assert
    expect(days.map((d) => [d.version, d.date, d.entries.map((e) => e.text)])).toEqual([
      ["0.2", "2026-11-18", ["Version."]],
      ["0.1", "2026-11-18", ["One.", "Two."]],
      ["0.1", "2026-10-27", ["Three."]],
      [null, "2026-10-01", ["Four."]],
    ]);
  });

  it("puts the newest day first when the file misplaces one, an undated heading on top", () => {
    // Act
    const days = parseChangelog("## 2026-10-20\n- Added — A.\n## 2026-10-27\n- Added — B.\n## Unreleased\n- Added — C.\n## 2026-10-24\n- Added — D.\n");

    // Assert
    expect(days.map((d) => d.heading)).toEqual(["Unreleased", "2026-10-27", "2026-10-24", "2026-10-20"]);
  });

  it("joins an entry's continuation lines", () => {
    // Act
    const days = parseChangelog("## 2026-10-27\n\n- Added — A long\n  entry on two lines.\n");

    // Assert
    expect(days[0]?.entries[0]?.text).toBe("A long entry on two lines.");
  });

  it("keys an entry by its first line without the bullet, as its landing commit and session are found", () => {
    // Act
    const days = parseChangelog("## 2026-10-27\n\n- Added — A long\n  entry. ([blueprint](blueprints/x.md))\n-   Fixed — Short.  \n");

    // Assert
    expect(days[0]?.entries.map((e) => e.key)).toEqual(["Added — A long", "Fixed — Short."]);
  });

  it("reads French and English entries side by side, each keyed and shown as written", () => {
    // Act
    const days = parseChangelog("## 0.3 — 2026-11-20\n- Ajouté — Journal en français.\n- Modifié — Libellés.\n- Corrigé — Lien.\n- Fixed — Old link.\n");

    // Assert
    expect(days[0]?.entries.map((e) => [e.kind, e.text, e.key])).toEqual([
      ["added", "Journal en français.", "Ajouté — Journal en français."],
      ["changed", "Libellés.", "Modifié — Libellés."],
      ["fixed", "Lien.", "Corrigé — Lien."],
      ["fixed", "Old link.", "Fixed — Old link."],
    ]);
  });

  it("keeps a heading that is not a date, and drops a day with no entry", () => {
    // Act
    const days = parseChangelog("## Unreleased\n\n- Added — A.\n\n## 2026-02-30\n\n- Fixed — B.\n\n## 2026-01-01\n");

    // Assert
    expect(days.map((d) => [d.date, d.heading])).toEqual([
      [null, "Unreleased"],
      [null, "2026-02-30"],
    ]);
  });

  it("keeps a loose line under a day as a note", () => {
    // Act
    const days = parseChangelog("## 2026-10-27\n\nSomething happened.\n");

    // Assert
    expect(days[0]?.entries).toEqual([{ kind: "other", label: null, text: "Something happened.", blueprint: null, key: "Something happened." }]);
  });

  it("reads nothing from an empty or headless file", () => {
    // Act / Assert
    expect(parseChangelog("")).toEqual([]);
    expect(parseChangelog("# Changelog\n\n- Added — Orphan.\n")).toEqual([]);
  });
});

describe("kindCounts", () => {
  it("counts each kind over every day", () => {
    // Arrange
    const days = parseChangelog("## 2026-10-27\n- Added — A.\n- Added — B.\n- Fixed — C.\n## 2026-10-26\n- Note.\n");

    // Act / Assert
    expect(kindCounts(days)).toEqual({ added: 2, changed: 0, fixed: 1, other: 1 });
  });
});

describe("dates", () => {
  it("names today and yesterday, across a month", () => {
    // Act / Assert
    expect(relativeDay("2026-11-01", "2026-11-01")).toBe("today");
    expect(relativeDay("2026-10-31", "2026-11-01")).toBe("yesterday");
    expect(relativeDay("2026-10-30", "2026-11-01")).toBeNull();
  });

  it("gives the local day of a timestamp", () => {
    // Act / Assert
    expect(localDay(new Date(2026, 0, 5, 23, 30).getTime())).toBe("2026-01-05");
  });

  it("writes a date in French", () => {
    // Act / Assert
    expect(frenchDate("2026-10-27")).toBe("27 octobre 2026");
    expect(frenchDate("2026-10-01")).toBe("1er octobre 2026");
  });
});

describe("timelineDays", () => {
  it("merges the version headings of one date into one day, each entry keeping its version, an undated heading apart", () => {
    // Arrange
    const days = parseChangelog("## Unreleased\n- Added — U.\n## 0.3 — 2026-11-21\n- Added — C.\n## 0.2 — 2026-11-21\n- Fixed — B.\n- Fixed — B2.\n## 0.1 — 2026-11-20\n- Changed — A.\n");

    // Act
    const timeline = timelineDays(days);

    // Assert
    expect(timeline.map((d) => [d.date, d.entries.map((e) => [e.version, e.text])])).toEqual([
      [null, [[null, "U."]]],
      ["2026-11-21", [["0.3", "C."], ["0.2", "B."], ["0.2", "B2."]]],
      ["2026-11-20", [["0.1", "A."]]],
    ]);
  });
});

describe("dayTimes", () => {
  // Built from local time, so that the expected text holds in any time zone.
  const at = (h: number, m: number, s: number) => new Date(2026, 10, 21, h, m, s).toISOString();

  it("takes the day's time from its first entry with one, and shows an entry's own time only when it differs", () => {
    // Act
    const times = dayTimes([null, at(14, 5, 9), at(14, 5, 9), at(9, 30, 0)]);

    // Assert
    expect(times).toEqual({ day: "14:05:09", own: [null, null, null, "09:30:00"] });
  });

  it("gives no time to a day none of whose entries has one", () => {
    // Act / Assert
    expect(dayTimes([null, null])).toEqual({ day: null, own: [null, null] });
  });

  it("writes a time in 24 h with its seconds", () => {
    // Act / Assert
    expect(frenchTime(at(23, 0, 7))).toBe("23:00:07");
  });
});
