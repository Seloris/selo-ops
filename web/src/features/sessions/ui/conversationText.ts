import type { ConversationMessage, ConversationPart, ReceivedMessage } from "../data/conversation.ts";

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

export type Received = ConversationMessage & { received: ReceivedMessage };
export type ThreadRow = { message: ConversationMessage } | { received: Received[] };

const isReceived = (message: ConversationMessage): message is Received => message.received !== null;

// sessions-live FR-163: the messages the person did not type that follow each other as one row; what the person typed in one
// of them as theirs, after it.
export function rowsOf(messages: readonly ConversationMessage[]): ThreadRow[] {
  const rows: ThreadRow[] = [];
  for (const message of messages) {
    if (!isReceived(message)) {
      rows.push({ message });
      continue;
    }
    const last = rows[rows.length - 1];
    if (last && "received" in last) last.received.push(message);
    else rows.push({ received: [message] });
    if (message.received.typed.length > 0) rows.push({ message: { ...message, parts: message.received.typed, received: null } });
  }
  return rows;
}

// The openings of `orchestratorInstructionsOf`, of `devAgentInstructionsOf` and of a handover (in the launch message, or in
// an event before), as the API writes them.
const INSTRUCTIONS = "Selo Ops' orchestrator instructions: you are an orchestrator session.";
const DEV_AGENT_RULES = "You are this project's dev agent (";
const HANDED_OVER = /^\d+\. Handed over from your predecessor /m;
// What Selo Ops writes in place of a request when it starts a dev agent.
const DEV_AGENT_REQUEST = "Agent dev";

export interface Launch {
  offset: number;
  kind: "devAgent" | "devAgentAgain" | "orchestrator";
  // The person's own request.
  parts: ConversationPart[];
  // What folds.
  prompt: string;
}

// sessions-live FR-239: the launch of a dev agent or an orchestrator, read in the transcript's first message, null in a
// session of another kind, which may quote them, or when that message holds no instructions of Selo Ops.
// They end the prompt, so their last opening is theirs.
export function launchOf(messages: readonly ConversationMessage[], isOrchestrator: boolean): Launch | null {
  const first = messages[0];
  if (!isOrchestrator || first === undefined || first.role !== "person" || first.received !== null) return null;
  const last = first.parts[first.parts.length - 1];
  if (last?.kind !== "text") return null;
  const start = last.text.lastIndexOf(INSTRUCTIONS);
  if (start < 0 || (start > 0 && !last.text.slice(0, start).endsWith("\n\n"))) return null;
  const request = last.text.slice(0, start).trim();
  const instructions = last.text.slice(start);
  const isDevAgent = instructions.includes(DEV_AGENT_RULES);
  const isBare = isDevAgent && request === DEV_AGENT_REQUEST;
  return {
    offset: first.offset,
    kind: !isDevAgent ? "orchestrator" : HANDED_OVER.test(instructions) || messages.some((m) => m.received?.kind === "selo-ops" && HANDED_OVER.test(m.received.frame)) ? "devAgentAgain" : "devAgent",
    parts: [...first.parts.slice(0, -1), ...(request === "" || isBare ? [] : [{ kind: "text" as const, text: request }])],
    prompt: isBare ? last.text : instructions,
  };
}

const PREVIEW_MAX = 300;

// sessions-live FR-162: the start of the useful text on one line, its Markdown marks left out.
export function previewOf({ kind, text }: ReceivedMessage): string {
  return (kind === "selo-ops" ? text.replace(/\n {3}(?=\S)/g, " · ") : text)
    .slice(0, PREVIEW_MAX * 4)
    .replace(/^\s*```.*$/gm, "")
    .replace(/^[\s|:-]+$/gm, "")
    .replace(/^\s*(?:#{1,6}|[-*+>]|\d+\.)\s+/gm, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\*\*|~~|`/g, "")
    .replace(/\*(\S(?:[^*\n]*\S)?)\*/g, "$1")
    .replace(/[\s|]+/g, " ")
    .trim()
    .slice(0, PREVIEW_MAX);
}

// Selo Ops writes one fact per line: each kept on its own line by a Markdown hard break, a Windows path's backslashes kept.
export const markdownOf = ({ kind, text }: ReceivedMessage) => (kind === "selo-ops" ? text.replace(/\\/g, "\\\\").replace(/\n/g, "  \n") : text);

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
