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
  "- Size: M · 3 h · estimated",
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
  "- Size: S · < 1 h · chosen",
  "",
].join("\n");

describe("todo.md", () => {
  it("reads one item per section with an id, skipping the others, the description unescaped", () => {
    // Act
    const items = itemsOf(parseTodos(FILE));

    // Assert
    expect(items).toEqual([
      item({ size: "M", duration: "3 h", launchedOn: "2026-11-18", description: "Filtrer la liste.\n\n## pas une section" }),
      item({ id: "e5f6a7b8", title: "Thème sombre", size: "S", duration: "< 1 h", isSizeChosen: true }),
    ]);
  });

  it("writes the file back unchanged when nothing changed, and an edit touches its section alone", () => {
    // Arrange
    const doc = parseTodos(FILE.replace(/\n/g, "\r\n"));

    // Act
    const same = textOf(doc);
    const edited = textOf(withItem(doc, item({ id: "e5f6a7b8", title: "Thème clair", size: "S", duration: "< 1 h", isSizeChosen: true })));

    // Assert
    expect(same).toBe(FILE.replace(/\n/g, "\r\n"));
    expect(edited).toContain("Hand-written intro.\r\n");
    expect(edited).toContain("## Written by hand, no id\r\n\r\nSome notes.\r\n");
    expect(edited).toContain("## Thème clair\r\n\r\n- Id: e5f6a7b8\r\n- Size: S · < 1 h · chosen\r\n");
    expect(edited).not.toContain("Thème sombre");
  });

  it("round-trips an item appended, a heading in its description escaped", () => {
    // Arrange
    const added = item({ id: "c0ffee00", title: "Export", description: "Deux lignes.\n## pas une section\n- Id: faux", size: "XL", duration: "4 j" });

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
