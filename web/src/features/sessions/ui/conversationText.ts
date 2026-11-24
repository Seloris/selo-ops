import type { ConversationMessage, ConversationPart } from "../data/conversation.ts";

// sessions-live FR-69: « Texte collé (N lignes) », a last empty line not counted.
export const pasteLineCount = (text: string) => text.replace(/\n+$/, "").split("\n").length;

// sessions-live FR-70: a reply of Claude made of tool calls alone joins the Claude message before it, so a run of calls
// reads as one message, headed with the time of its first.
export function condenseMessages(messages: readonly ConversationMessage[]): ConversationMessage[] {
  const condensed: ConversationMessage[] = [];
  for (const message of messages) {
    const last = condensed[condensed.length - 1];
    if (last && message.role === "claude" && last.role === "claude" && message.parts.every((p) => p.kind === "tool")) condensed[condensed.length - 1] = { ...last, parts: [...last.parts, ...message.parts] };
    else condensed.push(message);
  }
  return condensed;
}

export type ToolPart = Extract<ConversationPart, { kind: "tool" }>;

// sessions-live FR-70: calls of the same tool on the same target in a row, as one line with their count.
export function groupTools(tools: readonly ToolPart[]): { tool: ToolPart; count: number }[] {
  const lines: { tool: ToolPart; count: number }[] = [];
  for (const tool of tools) {
    const last = lines[lines.length - 1];
    if (last && last.tool.name === tool.name && last.tool.target === tool.target) last.count += 1;
    else lines.push({ tool, count: 1 });
  }
  return lines;
}

// `researcher` BR-08: the fenced block a bug research's reply ends with, as the API reads it (`ticket` BR-12).
const BUG_REPORT = /^```bug-report[ \t]*\r?\n([\s\S]*?)\r?\n```[ \t]*$/gm;
// `ticket` BR-12: the ticket's title from the report's, its spaces folded, 200 characters at most.
const ticketTitleOf = (title: string) => title.replace(/\s+/g, " ").trim().slice(0, 200);

// sessions-live FR-152: each bug ticket under the message of Claude holding the report it was created from, matched on its
// title; a block not parsed, or whose ticket does not exist yet, gets none. Keyed by the message's offset.
export function bugTicketsUnder<T extends { title: string }>(messages: readonly ConversationMessage[], tickets: readonly T[]): Map<number, T[]> {
  const left = [...tickets];
  const under = new Map<number, T[]>();
  for (const message of messages) {
    if (message.role !== "claude") continue;
    for (const part of message.parts) {
      if (part.kind !== "text") continue;
      for (const [, body] of part.text.matchAll(BUG_REPORT)) {
        let title: unknown;
        try {
          title = (JSON.parse(body ?? "") as { title?: unknown }).title;
        } catch {
          continue;
        }
        if (typeof title !== "string") continue;
        const i = left.findIndex((t) => t.title === ticketTitleOf(title));
        if (i < 0) continue;
        under.set(message.offset, [...(under.get(message.offset) ?? []), ...left.splice(i, 1)]);
      }
    }
  }
  return under;
}
