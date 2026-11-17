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
