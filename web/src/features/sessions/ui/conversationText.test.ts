import { describe, expect, it } from "vitest";
import { bugTicketsUnder, condenseMessages, groupTools, markdownOf, pasteLineCount, previewOf, rowsOf, type ToolPart } from "./conversationText.ts";
import type { ConversationMessage, ReceivedMessage } from "../data/conversation.ts";

describe("pasteLineCount", () => {
  it("counts a paste's lines, a trailing line break not counted", () => {
    expect(pasteLineCount("one")).toBe(1);
    expect(pasteLineCount("one\ntwo\nthree")).toBe(3);
    expect(pasteLineCount("one\n\nthree\n")).toBe(3);
  });
});

const tool = (name: string, target: string | null = null): ToolPart => ({ kind: "tool", name, target });
const message = (offset: number, role: "person" | "claude", parts: ConversationMessage["parts"]): ConversationMessage => ({ offset, role, at: null, parts, received: null });
const received = (overrides: Partial<ReceivedMessage> = {}): ReceivedMessage => ({ kind: "report", sender: "runner", sessionId: null, isFailed: false, text: "Result: OK", frame: "…", typed: [], ...overrides });

describe("rowsOf", () => {
  const typed = { kind: "text", text: "Tiens-en compte." } as const;
  const from = (offset: number, overrides?: Partial<ReceivedMessage>): ConversationMessage => ({ ...message(offset, "person", []), received: received(overrides) });

  it("puts the received messages in a row together, and a message between them apart", () => {
    const [one, two, three] = [from(1), from(2), from(4)];
    const claude = message(3, "claude", [{ kind: "text", text: "Noté." }]);
    expect(rowsOf([one, two, claude, three])).toEqual([{ received: [one, two] }, { message: claude }, { received: [three] }]);
  });

  it("shows what the person typed in a received message as theirs, after it, ending the run", () => {
    const [one, two] = [from(1, { typed: [typed] }), from(2)];
    expect(rowsOf([one, two])).toEqual([{ received: [one] }, { message: { ...one, parts: [typed], received: null } }, { received: [two] }]);
  });
});

describe("previewOf", () => {
  it("drops italic, struck and image marks, and keeps an identifier's underscores", () => {
    expect(previewOf(received({ text: "*Vu* : ~~non~~ ![schéma](u.png) `max_due_date`, 2 * 3" }))).toBe("Vu : non schéma max_due_date, 2 * 3");
  });

  it("gives the text on one line without its Markdown marks", () => {
    const text = "**Result:** OK\n\n## Où\n\n- `a.ts:4` lit [le seuil](https://x.test)\n\n| Panier | Échéances |\n|---|---|\n| 99 € | aucune |\n```ts\nconst a = 1;\n```";
    expect(previewOf(received({ text }))).toBe("Result: OK Où a.ts:4 lit le seuil Panier Échéances 99 € aucune const a = 1;");
  });

  it("separates an event's lines with « · »", () => {
    expect(previewOf(received({ kind: "selo-ops", text: "1. Child abc · state job-done\n   Request: Trier" }))).toBe("Child abc · state job-done · Request: Trier");
  });
});

describe("markdownOf", () => {
  it("keeps an event's lines and its path's backslashes, and a report as written", () => {
    const text = "folder C:\\demo\\.claude\n   Request: Trier";
    expect(markdownOf(received({ kind: "selo-ops", text }))).toBe("folder C:\\\\demo\\\\.claude  \n   Request: Trier");
    expect(markdownOf(received({ text }))).toBe(text);
  });
});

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
