import { describe, expect, it } from "vitest";
import { highlight } from "./highlight.ts";

describe("highlight", () => {
  it("colours keywords, strings and line comments, the rest left plain", () => {
    expect(highlight('const a = "x"; // keep', "ts")).toEqual([
      { text: "const", kind: "keyword" },
      { text: " a = ", kind: null },
      { text: '"x"', kind: "string" },
      { text: "; ", kind: null },
      { text: "// keep", kind: "comment" },
    ]);
  });

  it("reads « # » as a comment in a shell, never in TypeScript", () => {
    expect(highlight("echo hi # note", "bash").at(-1)).toEqual({ text: "# note", kind: "comment" });
    expect(highlight("a # b", "ts")).toEqual([{ text: "a # b", kind: null }]);
  });

  it("marks a diff's added and removed lines, not its file headers", () => {
    expect(highlight("--- a\n+++ b\n-old\n+new\n same", "diff").map((t) => t.kind)).toEqual([null, null, "removed", "added", null]);
  });

  it("keeps the code whole, a template string included", () => {
    const code = "if (x) {\n  return `t${y}`;\n}\n/* end */";
    expect(highlight(code, null).map((t) => t.text).join("")).toBe(code);
    expect(highlight("`a`", "js")).toEqual([{ text: "`a`", kind: "string" }]);
  });

  it("colours nothing in a block with no language, a URL and an apostrophe included", () => {
    expect(highlight("see https://host/path, it's done", null)).toEqual([{ text: "see https://host/path, it's done", kind: null }]);
  });
});
