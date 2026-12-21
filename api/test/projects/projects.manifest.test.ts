import { describe, expect, it } from "vitest";
import { baseBranchOf, isProjectPlanning, withBaseBranch } from "../../src/features/projects/projects.manifest.js";

// `project` BR-15: the base branch read from and written to the manifest's `base_branch` key alone.

describe("baseBranchOf", () => {
  it("reads the key's plain, quoted or commented value, main when absent or empty, null without a manifest", () => {
    // Arrange
    const cases: [string | null, string | null][] = [
      ["selo: 3.10.0\nname: shop\nbase_branch: develop\n", "develop"],
      ["name: shop\r\nbase_branch: \"release/2\"  # the train\r\ncomponents:\r\n", "release/2"],
      ["base_branch: 'trunk'", "trunk"],
      ["name: shop\nbase_branch:\n", "main"],
      ["name: shop\n", "main"],
      [null, null],
    ];

    // Act
    const read = cases.map(([text]) => baseBranchOf(text));

    // Assert
    expect(read).toEqual(cases.map(([, expected]) => expected));
  });
});

// `project` BR-41: `planning: project` keeps a detached project's `.planning/` at its checkout's root.
describe("isProjectPlanning", () => {
  it("is true for the key's plain, quoted or commented `project` alone, CRLF included", () => {
    // Arrange
    const cases: [string, boolean][] = [
      ["name: d\nplanning: project\n", true],
      ["name: d\nplanning: \"project\"\ncomponents:\n", true],
      ["planning: 'project'   # the team's specs", true],
      ["name: d\r\nplanning: project\r\ncomponents:\r\n", true],
      ["name: d\r\nplanning: \"project\" # specs\r\n", true],
      ["name: d\nplanning: home\n", false],
      ["name: d\nplanning: projet\n", false],
      ["name: d\nplanning:\n", false],
      ["name: d\n# planning: project\n", false],
      ["name: d\n  planning: project\n", false],
      ["name: d\n", false],
    ];

    // Act
    const read = cases.map(([text]) => isProjectPlanning(text));

    // Assert
    expect(read).toEqual(cases.map(([, expected]) => expected));
  });
});

describe("withBaseBranch", () => {
  it("replaces only the value, the comment and every other byte kept, CRLF included", () => {
    // Arrange
    const text = "selo: 3.10.0\r\nname: shop\r\nbase_branch: \"main\"   # base\r\nlanguage:\r\n  chat: fr\r\n";

    // Act
    const written = withBaseBranch(text, "develop");

    // Assert
    expect(written).toBe("selo: 3.10.0\r\nname: shop\r\nbase_branch: develop   # base\r\nlanguage:\r\n  chat: fr\r\n");
    expect(baseBranchOf(written)).toBe("develop");
  });

  it("puts one space after a key written bare or holding only a comment, and writes the line selo reads, the last one", () => {
    // Arrange
    const texts = ["name: a\nbase_branch:\n", "name: a\nbase_branch: # none yet\n", "base_branch: main#x\n", "base_branch: main\nbase_branch: trunk\n"];

    // Act
    const written = texts.map((text) => withBaseBranch(text, "develop"));

    // Assert
    expect(written).toEqual(["name: a\nbase_branch: develop\n", "name: a\nbase_branch: develop # none yet\n", "base_branch: develop\n", "base_branch: main\nbase_branch: develop\n"]);
    expect(texts.map(baseBranchOf)).toEqual(["main", "main", "main#x", "trunk"]);
  });

  it("adds the key after the name line when the manifest has none, in the file's line ending", () => {
    // Arrange
    const lf = "selo: 3.10.0\nname: shop\ncomponents:\n  - name: api\n";
    const noBreak = "name: shop";

    // Act
    const written = [withBaseBranch(lf, "develop"), withBaseBranch(noBreak, "develop"), withBaseBranch("components: []\r\n", "develop")];

    // Assert
    expect(written).toEqual([
      "selo: 3.10.0\nname: shop\nbase_branch: develop\ncomponents:\n  - name: api\n",
      "name: shop\nbase_branch: develop\n",
      "base_branch: develop\r\ncomponents: []\r\n",
    ]);
  });
});
