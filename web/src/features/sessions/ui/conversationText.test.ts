import { describe, expect, it } from "vitest";
import { condenseMessages, groupTools, pasteLineCount, type ToolPart } from "./conversationText.ts";
import type { ConversationMessage } from "../data/conversation.ts";

describe("pasteLineCount", () => {
  it("counts a paste's lines, a trailing line break not counted", () => {
    expect(pasteLineCount("one")).toBe(1);
    expect(pasteLineCount("one\ntwo\nthree")).toBe(3);
    expect(pasteLineCount("one\n\nthree\n")).toBe(3);
  });
});

const tool = (name: string, target: string | null = null): ToolPart => ({ kind: "tool", name, target });
const message = (offset: number, role: "person" | "claude", parts: ConversationMessage["parts"]): ConversationMessage => ({ offset, role, at: null, parts });

describe("condenseMessages", () => {
  it("joins a reply of tool calls alone to the Claude message before it", () => {
    const first = message(1, "claude", [{ kind: "text", text: "Je lis." }, tool("Read", "a.ts")]);
    const calls = message(2, "claude", [tool("Grep", "x"), tool("Bash", "ls")]);
    expect(condenseMessages([first, calls])).toEqual([{ ...first, parts: [...first.parts, ...calls.parts] }]);
  });

  it("keeps a reply with text, the first reply after the person, and the person's messages apart", () => {
    const person = message(1, "person", [{ kind: "text", text: "Go" }]);
    const calls = message(2, "claude", [tool("Read", "a.ts")]);
    const text = message(3, "claude", [{ kind: "text", text: "Fait." }]);
    expect(condenseMessages([person, calls, text])).toEqual([person, calls, text]);
  });
});

describe("groupTools", () => {
  it("counts the calls of one tool on one target in a row", () => {
    expect(groupTools([tool("Edit", "a.ts"), tool("Edit", "a.ts"), tool("Edit", "b.ts"), tool("Edit", "a.ts")])).toEqual([
      { tool: tool("Edit", "a.ts"), count: 2 },
      { tool: tool("Edit", "b.ts"), count: 1 },
      { tool: tool("Edit", "a.ts"), count: 1 },
    ]);
  });
});
