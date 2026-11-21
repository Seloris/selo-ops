import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { ValidationError } from "../../shared/errors.js";
import { isImageName } from "../attachments/attachments.service.js";
import { relayedMessageOf } from "./sessions.transcript.js";
import type { Conversation, ConversationMessage, ConversationPart, ConversationQuery } from "./sessions.schema.js";

// `session` BR-27: a session's conversation, read from its own transcript only, never written. A transcript grows to
// megabytes: a page reads backwards from its end (or from `before`) until its messages are whole, so it costs its tail.

export const CONVERSATION_PAGE = 200;
const CHUNK_BYTES = 64 * 1024;
const NEWLINE = 0x0a;

export interface ConversationReader {
  // Null when the transcript is missing or unreadable. An offset past the end or not at a line start is a 400.
  read(path: string, query: ConversationQuery): Omit<Conversation, "isAvailable"> | null;
}

interface Line {
  offset: number;
  bytes: Buffer;
}

type Item =
  | { kind: "person"; offset: number; at: string | null; parts: ConversationPart[] }
  | { kind: "claude"; offset: number; at: string | null; id: string; blocks: unknown[]; isToolStop: boolean };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const stringOf = (value: unknown) => (typeof value === "string" ? value : null);

const COMMAND_NAME = /<command-name>([\s\S]*?)<\/command-name>/;
const COMMAND_ARGS = /<command-args>([\s\S]*?)<\/command-args>/;
// A shell command the person typed in bash mode (`!`), shown as typed; its output stays a wrapper.
const BASH_INPUT = /<bash-input>([\s\S]*?)<\/bash-input>/g;
const PASTED = /<pasted_content(?:\s[^>]*)?>([\s\S]*?)<\/pasted_content>/g;
// What Claude Code wraps in the person's name (a reminder, a view context, a command's output, a task notification):
// custom tags, a hyphen or an underscore in their name, which no tag a person types in prose has.
const WRAPPER = /<([a-z]+(?:[-_][a-z]+)+)(?:\s[^>]*)?>[\s\S]*?<\/\1>/g;
// Claude Code writes it as the person's line when they interrupt a turn.
const INTERRUPTED = "[Request interrupted by user";

// sessions-live FR-69: a slash command as typed; a paste folded apart; Claude Code's wrappers dropped.
function textParts(raw: string): ConversationPart[] {
  const command = COMMAND_NAME.exec(raw);
  if (command) {
    const args = COMMAND_ARGS.exec(raw)?.[1]?.trim() ?? "";
    // The arguments may hold a paste: folded as in any prompt.
    return textParts(`${(command[1] ?? "").trim()}${args ? ` ${args}` : ""}`);
  }
  if (raw.trimStart().startsWith(INTERRUPTED)) return [];
  const parts: ConversationPart[] = [];
  const pushText = (text: string) => {
    const kept = text
      .replace(BASH_INPUT, (_, command: string) => `! ${command.trim()}`)
      .replace(WRAPPER, "")
      .trim();
    if (kept !== "") parts.push({ kind: "text", text: kept });
  };
  let last = 0;
  for (const paste of raw.matchAll(PASTED)) {
    pushText(raw.slice(last, paste.index));
    const text = (paste[1] ?? "").replace(/^\n+|\n+$/g, "");
    if (text.trim() !== "") parts.push({ kind: "pasted", text });
    last = paste.index + paste[0].length;
  }
  pushText(raw.slice(last));
  return parts;
}

// A person's message: a main-thread user line with text, never a tool result nor a line Claude Code added.
function personParts(line: Record<string, unknown>): ConversationPart[] | null {
  if (line.isMeta === true || line.isCompactSummary === true || line.isVisibleInTranscriptOnly === true) return null;
  const content = isRecord(line.message) ? line.message.content : undefined;
  if (typeof content === "string") return textParts(content);
  if (!Array.isArray(content)) return null;
  const blocks = content.filter(isRecord);
  if (blocks.some((b) => b.type === "tool_result")) return null;
  return blocks.flatMap((b): ConversationPart[] => (b.type === "image" ? [{ kind: "image" }] : b.type === "text" ? textParts(stringOf(b.text) ?? "") : []));
}

const TARGET_FIELDS = ["file_path", "command", "pattern", "url", "description", "skill"] as const;

// What the call aims at, its first line: the file, the command, the search pattern, the URL, the subagent's task, the skill.
function targetOf(input: unknown): string | null {
  if (!isRecord(input)) return null;
  for (const field of TARGET_FIELDS) {
    const value = stringOf(input[field])?.trim();
    if (value) return value.split("\n")[0] ?? null;
  }
  return null;
}

// sessions-live FR-70: one reply of the model, its text and tool calls in order; its thinking only when nothing else shows
// and the reply was not stopped for a tool call (that call, on a line of its own, is not written yet).
function claudeParts(blocks: unknown[], isToolStop: boolean): ConversationPart[] {
  const parts: ConversationPart[] = [];
  const thinking: string[] = [];
  for (const block of blocks) {
    if (!isRecord(block)) continue;
    const text = block.type === "text" ? stringOf(block.text)?.trim() : null;
    if (text) parts.push({ kind: "text", text });
    if ((block.type === "tool_use" || block.type === "server_tool_use") && typeof block.name === "string") parts.push({ kind: "tool", name: block.name, target: targetOf(block.input) });
    const thought = block.type === "thinking" ? stringOf(block.thinking)?.trim() : null;
    if (thought) thinking.push(thought);
  }
  return parts.length > 0 || thinking.length === 0 || isToolStop ? parts : [{ kind: "text", text: thinking.join("\n\n") }];
}

// One line as an item of the thread, null when it is none (a tool result, a meta line, a subagent's, Claude Code's own).
function itemOf({ offset, bytes }: Line): Item | null {
  // A tool result weighs up to megabytes and is never shown: not parsed. Escaped in any text, the raw form is structural.
  if (bytes.includes('"type":"tool_result"')) return null;
  let value: unknown;
  try {
    value = JSON.parse(bytes.toString("utf8"));
  } catch {
    return null;
  }
  if (!isRecord(value) || value.isSidechain === true) return null;
  const at = stringOf(value.timestamp);
  if (value.type === "user") {
    // `session` BR-27: another session's message opens a turn as a meta line; it shows as the turn's prompt, its origin named.
    const relayed = relayedMessageOf(bytes.toString("utf8"));
    if (relayed) return { kind: "person", offset, at, parts: [{ kind: "text", text: `Message de la session « ${relayed.from} » :\n${relayed.text}` }] };
    const parts = personParts(value);
    return parts && parts.length > 0 ? { kind: "person", offset, at, parts } : null;
  }
  if (value.type !== "assistant" || !isRecord(value.message)) return null;
  // `<synthetic>`: a message Claude Code wrote itself, no model answered it.
  if (value.message.model === "<synthetic>" || !Array.isArray(value.message.content)) return null;
  // Claude Code writes each line of a reply with the reply's final stop reason.
  const isToolStop = value.message.stop_reason === "tool_use";
  return { kind: "claude", offset, at, id: stringOf(value.message.id) ?? `line:${offset}`, blocks: value.message.content, isToolStop };
}

// A reply is the assistant lines sharing one `message.id`, placed at its first line; a person's message closes it.
function messagesOf(items: Item[]): ConversationMessage[] {
  type Reply = ConversationMessage & { blocks: unknown[]; isToolStop: boolean };
  const messages: (ConversationMessage | Reply)[] = [];
  let replies = new Map<string, Reply>();
  for (const item of items) {
    if (item.kind === "person") {
      messages.push({ offset: item.offset, role: "person", at: item.at, parts: item.parts });
      replies = new Map();
      continue;
    }
    const open = replies.get(item.id);
    if (open) {
      open.blocks.push(...item.blocks);
      open.isToolStop ||= item.isToolStop;
      continue;
    }
    const reply: Reply = { offset: item.offset, role: "claude", at: item.at, parts: [], blocks: [...item.blocks], isToolStop: item.isToolStop };
    replies.set(item.id, reply);
    messages.push(reply);
  }
  return messages.flatMap((message): ConversationMessage[] => {
    if (!("blocks" in message)) return [message];
    const { offset, role, at, blocks, isToolStop } = message;
    const parts = claudeParts(blocks, isToolStop);
    return parts.length > 0 ? [{ offset, role, at, parts }] : [];
  });
}

const readAt = (fd: number, start: number, end: number) => {
  const buffer = Buffer.alloc(end - start);
  const length = readSync(fd, buffer, 0, buffer.length, start);
  return buffer.subarray(0, length);
};

// Whole lines only: the bytes after the last newline are a line Claude Code is still writing, read on the next refresh.
function itemsOf(buffer: Buffer, base: number): Item[] {
  return linesOf(buffer, base).flatMap((line) => itemOf(line) ?? []);
}

function linesOf(buffer: Buffer, base: number): Line[] {
  const lines: Line[] = [];
  let start = 0;
  for (let nl = buffer.indexOf(NEWLINE); nl >= 0; nl = buffer.indexOf(NEWLINE, start)) {
    if (nl > start) lines.push({ offset: base + start, bytes: buffer.subarray(start, nl) });
    start = nl + 1;
  }
  return lines;
}

// Backwards from `end` in chunks until more than a page of messages is whole (the oldest of them may lack its first
// lines), or the file's start. A line longer than a chunk widens the next read, so it is read once.
function readPage(fd: number, end: number): Omit<Conversation, "isAvailable"> {
  let pos = end;
  // The bytes [pos, pending end): an unfinished line's head, then whole lines already split.
  let head = Buffer.alloc(0);
  let items: Item[] = [];
  let messages: ConversationMessage[] = [];
  while (pos > 0) {
    const start = Math.max(0, pos - Math.max(CHUNK_BYTES, head.length));
    const buffer = Buffer.concat([readAt(fd, start, pos), head]);
    pos = start;
    // At the file's start the first line is whole; otherwise it begins after the first newline of the read.
    const first = pos === 0 ? 0 : buffer.indexOf(NEWLINE) + 1;
    if (pos > 0 && first === 0) {
      head = buffer;
      continue;
    }
    head = buffer.subarray(0, first);
    items = [...itemsOf(buffer.subarray(first), pos + first), ...items];
    messages = messagesOf(items);
    if (messages.length > CONVERSATION_PAGE) break;
  }
  if (messages.length <= CONVERSATION_PAGE) return { messages, before: null };
  const page = messages.slice(-CONVERSATION_PAGE);
  return { messages: page, before: page[0]?.offset ?? null };
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// `session` BR-55: a reference to a file of Selo Ops' attachments folder becomes its own part; any other stays text.
function attachmentSplitter(dir: string): (message: ConversationMessage) => ConversationMessage {
  const folder = escapeRegExp(dir.replace(/[\\/]+$/, "")).replace(/\\\\|\//g, "[\\\\/]");
  const reference = new RegExp(`\\[attached: ${folder}[\\\\/]([0-9a-f-]{36})[\\\\/]([^\\]\\\\/]+)\\]`, "gi");
  const split = (part: ConversationPart): ConversationPart[] => {
    if (part.kind !== "text") return [part];
    const parts: ConversationPart[] = [];
    const pushText = (text: string) => {
      if (text.trim() !== "") parts.push({ kind: "text", text: text.trim() });
    };
    let last = 0;
    for (const match of part.text.matchAll(reference)) {
      pushText(part.text.slice(last, match.index));
      const name = match[2] ?? "";
      parts.push({ kind: "attachment", id: (match[1] ?? "").toLowerCase(), name, isImage: isImageName(name) });
      last = match.index + match[0].length;
    }
    pushText(part.text.slice(last));
    return parts;
  };
  return (message) => (message.role === "person" ? { ...message, parts: message.parts.flatMap(split) } : message);
}

// `attachmentsDir`: Selo Ops' attachments folder, whose references show as files (`session` BR-55); none, they stay text.
export function createConversationReader(attachmentsDir?: string): ConversationReader {
  const withAttachments = attachmentsDir === undefined ? null : attachmentSplitter(attachmentsDir);
  const read = (path: string, query: ConversationQuery): Omit<Conversation, "isAvailable"> | null => {
    const page = readTranscript(path, query);
    return page === null || withAttachments === null ? page : { ...page, messages: page.messages.map(withAttachments) };
  };
  return { read };
}

function readTranscript(path: string, { before, from }: ConversationQuery): Omit<Conversation, "isAvailable"> | null {
  let fd: number;
  try {
    fd = openSync(path, "r");
  } catch {
    return null;
  }
  try {
    const { size } = fstatSync(fd);
    const offset = from ?? before;
    // Every offset the thread gives is a line's start: anything else is the caller's.
    if (offset !== undefined && (offset > size || (offset > 0 && readAt(fd, offset - 1, offset)[0] !== NEWLINE))) {
      throw new ValidationError({ [from !== undefined ? "query.from" : "query.before"]: ["Not at a line start of the transcript"] });
    }
    if (from !== undefined) {
      // shortcut: the refresh reads its whole span each time (the page shown and what came after), fine for a
      // local transcript; cache it by size when a thread left open for hours weighs too much.
      return { messages: messagesOf(itemsOf(readAt(fd, from, size), from)), before: from > 0 ? from : null };
    }
    // The end of the file, minus a line still being written, else the oldest page shown.
    return readPage(fd, before ?? size);
  } catch (error) {
    if (error instanceof ValidationError) throw error;
    // locked or gone between the open and the read: unavailable until the next read
    return null;
  } finally {
    closeSync(fd);
  }
}
