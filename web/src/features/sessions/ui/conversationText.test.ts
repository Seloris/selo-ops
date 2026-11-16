import { describe, expect, it } from "vitest";
import { pasteLineCount } from "./conversationText.ts";

describe("pasteLineCount", () => {
  it("counts a paste's lines, a trailing line break not counted", () => {
    expect(pasteLineCount("one")).toBe(1);
    expect(pasteLineCount("one\ntwo\nthree")).toBe(3);
    expect(pasteLineCount("one\n\nthree\n")).toBe(3);
  });
});
