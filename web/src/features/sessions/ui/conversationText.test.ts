import { describe, expect, it } from "vitest";
import { bugTicketsUnder, condenseMessages, groupTools, pasteLineCount, type ToolPart } from "./conversationText.ts";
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

describe("bugTicketsUnder", () => {
  const report = (title: string) => `Bug qualifié.\n\n\`\`\`bug-report\n${JSON.stringify({ title, steps: "s" })}\n\`\`\``;
  const text = (offset: number, role: "person" | "claude", body: string) => message(offset, role, [{ kind: "text", text: body }]);

  it("puts each report's ticket under the Claude message holding its block, matched on its title", () => {
    const tickets = [
      { id: 7, title: "Le port 3000 est appelé" },
      { id: 9, title: "Second bug" },
    ];
    const messages = [text(1, "claude", report("Le  port 3000\nest appelé ")), text(2, "claude", "Rien."), text(3, "claude", report("Second bug"))];
    expect(bugTicketsUnder(messages, tickets)).toEqual(
      new Map([
        [1, [tickets[0]]],
        [3, [tickets[1]]],
      ]),
    );
  });

  it("gives a ticket to one block only, the first holding its title", () => {
    const tickets = [{ id: 7, title: "Titre" }];
    expect(bugTicketsUnder([text(1, "claude", report("Titre")), text(2, "claude", report("Titre"))], tickets)).toEqual(new Map([[1, [tickets[0]]]]));
  });

  it("shows nothing before the ticket exists, for a malformed block, nor for the person's own text", () => {
    const tickets = [{ id: 7, title: "Titre" }];
    const malformed = text(2, "claude", "```bug-report\n{oops\n```");
    expect(bugTicketsUnder([text(1, "person", report("Titre")), malformed, text(3, "claude", report("Autre"))], tickets)).toEqual(new Map());
  });
});
