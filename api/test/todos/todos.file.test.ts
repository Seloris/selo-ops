import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { appended, itemsOf, parseTodos, readTodos, textOf, withItem, withoutItem, writeTodos, type TodoItem } from "../../src/features/todos/todos.file.js";

// `todo` BR-01: `.planning/todo.md`, one item per `## {title}` section, the rest of the file kept as it is.

const item = (overrides: Partial<TodoItem> = {}): TodoItem => ({
  id: "a1b2c3d4",
  title: "Filtre par branche",
  description: null,
  size: null,
  weeklyPercent: null,
  fiveHourPercent: null,
  duration: null,
  isSizeChosen: false,
  launchedOn: null,
  ...overrides,
});

const FILE = [
  "# To-do",
  "",
  "Hand-written intro.",
  "",
  "## Filtre par branche",
  "",
  "- Id: a1b2c3d4",
  "- Size: M · 2% week, 30% 5h · estimated",
  "- Launched: 2026-11-18",
  "",
  "Filtrer la liste.",
  "",
  "\\## pas une section",
  "",
  "## Written by hand, no id",
  "",
  "Some notes.",
  "",
  "## Thème sombre",
  "",
  "- Id: e5f6a7b8",
  "- Size: S · chosen",
  "",
].join("\n");

describe("todo.md", () => {
  it("reads one item per section with an id, skipping the others, the description unescaped", () => {
    // Act
    const items = itemsOf(parseTodos(FILE));

    // Assert
    expect(items).toEqual([
      item({ size: "M", weeklyPercent: 0.9, fiveHourPercent: 6, launchedOn: "2026-11-18", description: "Filtrer la liste.\n\n## pas une section" }),
      item({ id: "e5f6a7b8", title: "Thème sombre", size: "S", weeklyPercent: 0.6, fiveHourPercent: 4, isSizeChosen: true }),
    ]);
  });

  it("writes the file back unchanged when nothing changed, and an edit touches its section alone", () => {
    // Arrange
    const doc = parseTodos(FILE.replace(/\n/g, "\r\n"));

    // Act
    const same = textOf(doc);
    const edited = textOf(withItem(doc, item({ id: "e5f6a7b8", title: "Thème clair", size: "S", weeklyPercent: 0.6, fiveHourPercent: 4, isSizeChosen: true })));

    // Assert
    expect(same).toBe(FILE.replace(/\n/g, "\r\n"));
    expect(edited).toContain("Hand-written intro.\r\n");
    expect(edited).toContain("## Written by hand, no id\r\n\r\nSome notes.\r\n");
    expect(edited).toContain("## Thème clair\r\n\r\n- Id: e5f6a7b8\r\n- Size: S · 0.6% week, 4% 5h · chosen\r\n");
    expect(edited).not.toContain("Thème sombre");
  });

  it("round-trips an item appended, a heading in its description escaped", () => {
    // Arrange
    const added = item({ id: "c0ffee00", title: "Export", description: "Deux lignes.\n## pas une section\n- Id: faux", size: "XL", weeklyPercent: 4, fiveHourPercent: 30 });

    // Act
    const doc = parseTodos(textOf(appended(parseTodos(FILE), added)));

    // Assert
    expect(itemsOf(doc).at(-1)).toEqual(added);
    expect(itemsOf(doc)).toHaveLength(3);
  });

  it("removes an item's section only", () => {
    // Act
    const text = textOf(withoutItem(parseTodos(FILE), "a1b2c3d4"));

    // Assert
    expect(text).not.toContain("Filtre par branche");
    expect(text).toContain("## Written by hand, no id");
    expect(itemsOf(parseTodos(text)).map((i) => i.id)).toEqual(["e5f6a7b8"]);
  });

  // `todo` BR-01: a duration written before the quota shares stays readable, shown as it is, never rewritten.
  const LEGACY = [
    "## Ancien format estimé",
    "",
    "- Id: 01d00001",
    "- Size: S · 30 min · estimated",
    "",
    "## Ancien format choisi",
    "",
    "- Id: 01d00002",
    "- Size: L · ~1 j · chosen",
    "- Launched: 2026-11-02",
    "",
    "Une description.",
    "",
  ].join("\n");

  it("reads an old-format duration as a legacy value, and keeps it through an edit, a launch and a size chosen", () => {
    // Arrange
    const doc = parseTodos(LEGACY);
    const [estimated, chosen] = itemsOf(doc);

    // Act
    const edited = estimated === undefined ? "" : textOf(withItem(doc, { ...estimated, title: "Renommé", launchedOn: "2026-11-21", size: "XL", isSizeChosen: true }));

    // Assert
    expect(estimated).toEqual(item({ id: "01d00001", title: "Ancien format estimé", size: "S", duration: "30 min" }));
    expect(chosen).toEqual(item({ id: "01d00002", title: "Ancien format choisi", size: "L", duration: "~1 j", isSizeChosen: true, launchedOn: "2026-11-02", description: "Une description." }));
    expect(textOf(doc)).toBe(LEGACY);
    expect(edited).toContain("## Renommé\n\n- Id: 01d00001\n- Size: XL · 30 min · chosen\n- Launched: 2026-11-21\n");
    expect(edited).toContain("## Ancien format choisi\n\n- Id: 01d00002\n- Size: L · ~1 j · chosen\n");
  });

  it("reads the size's own shares whatever was written, and a size line it cannot read as no size (BR-02)", () => {
    // Act
    const items = itemsOf(parseTodos(["## A", "- Id: aa", "- Size: M · 0.5% week, 12.5% 5h · estimated", "## B", "- Id: bb", "- Size: XXL · chosen", "## C", "- Id: cc", "- Size: M · estimated", ""].join("\n")));

    // Assert
    expect(items.map((i) => [i.size, i.weeklyPercent, i.fiveHourPercent, i.duration])).toEqual([
      ["M", 0.9, 6, null],
      [null, null, null, null],
      [null, null, null, null],
    ]);
  });

  describe("on disk", () => {
    let root: string;
    beforeEach(() => {
      root = mkdtempSync(join(tmpdir(), "selo-ops-todo-"));
    });
    afterEach(() => {
      rmSync(root, { recursive: true, force: true });
    });

    it("reads an absent file as an empty list, and creates it with its intro on the first write", () => {
      // Act
      const empty = readTodos(root);
      writeTodos(root, appended(empty, item()));

      // Assert
      expect(itemsOf(empty)).toEqual([]);
      const text = readFileSync(join(root, ".planning/todo.md"), "utf8");
      expect(text.startsWith("# To-do\n")).toBe(true);
      expect(itemsOf(parseTodos(text))).toEqual([item()]);
      expect(existsSync(join(root, ".planning"))).toBe(true);
    });

    it("keeps the foreign text of a file it rewrites", () => {
      // Arrange
      mkdirSync(join(root, ".planning"));
      writeFileSync(join(root, ".planning/todo.md"), FILE);

      // Act
      writeTodos(root, withoutItem(readTodos(root), "e5f6a7b8"));

      // Assert
      const text = readFileSync(join(root, ".planning/todo.md"), "utf8");
      expect(text.startsWith("# To-do\n\nHand-written intro.\n")).toBe(true);
      expect(text).toContain("## Written by hand, no id\n\nSome notes.\n");
    });
  });
});
