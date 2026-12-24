import { closeSync, fstatSync, openSync, readSync, statSync } from "node:fs";
import { ValidationError } from "../../shared/errors.js";
import { isImageName } from "../attachments/attachments.service.js";
import { isSeloOpsPrompt } from "./sessions.bugmonitor.js";
import { receivedFromPeer, receivedFromSeloOps, taskEndOf, type TaskEnd } from "./sessions.received.js";
import { relayedMessageOf } from "./sessions.transcript.js";
import type { Conversation, ConversationMessage, ConversationPart, ConversationQuery, ReceivedMessage } from "./sessions.schema.js";

// `session` BR-27: a session's conversation, read from its own transcript only, never written. A transcript grows to
// megabytes: a page reads backwards from its end (or from `before`) until its messages are whole, so it costs its tail.

export const CONVERSATION_PAGE = 200;
const CHUNK_BYTES = 64 * 1024;
// sessions-live FR-162: how far after an older page the ends of its last reports' tasks are looked for.
// shortcut: a task that ended further reads as not failed; widen it if that shows.
const TASK_ENDS_BYTES = 1024 * 1024;
const NEWLINE = 0x0a;
// The pages kept while their transcript stays as it is: those of the few threads open at once, read again every 5 s.
const PAGES_KEPT = 8;

export interface ConversationReader {
  // Null when the transcript is missing or unreadable. An offset past the end or not at a line start is a 400.
  read(path: string, query: ConversationQuery): Omit<Conversation, "isAvailable"> | null;
  // sessions-live FR-182: the transcript's first message, a slash command as typed, its text null when the person did not
  // type it; null when unreadable or none.
  firstPrompt(path: string): { text: string | null } | null;
  // `dev-agent` BR-15: what the messages from `from` on do not say; null when unreadable.
  marks(path: string, from: number): ExchangeMarks | null;
}

// A question asked through Claude Code's question tool, null with no answer; `endedAt`: where the last turn that ended did, null when none.
export interface ExchangeMarks {
  asked: { offset: number; question: string; answer: string | null }[];
  endedAt: number | null;
}

interface Line {
  offset: number;
  bytes: Buffer;
}

type Item =
  | { kind: "person"; offset: number; at: string | null; parts: ConversationPart[]; received: ReceivedMessage | null; taskId: string | null }
  // Never a message: how a subagent's task ended, for its report (sessions-live FR-162).
  | ({ kind: "task-end"; offset: number } & TaskEnd)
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

const blockParts = (b: Record<string, unknown>): ConversationPart[] => (b.type === "image" ? [{ kind: "image" }] : b.type === "text" ? textParts(stringOf(b.text) ?? "") : []);

// A person's message: a main-thread user line with text, never a tool result nor a line Claude Code added.
function personParts(line: Record<string, unknown>): ConversationPart[] | null {
  if (line.isMeta === true || line.isCompactSummary === true || line.isVisibleInTranscriptOnly === true) return null;
  const content = isRecord(line.message) ? line.message.content : undefined;
  if (typeof content === "string") return textParts(content);
  if (!Array.isArray(content)) return null;
  const blocks = content.filter(isRecord);
  if (blocks.some((b) => b.type === "tool_result")) return null;
  return blocks.flatMap(blockParts);
}

const PEER_FRAME = /<(?:agent|cross-session)-message[\s>]/;

// sessions-live FR-162: the text of the block `isReceived` recognises, empty when none is, and what the person typed beside
// it: the other blocks, the only split the transcript's structure proves.
function splitContent(line: Record<string, unknown>, isReceived: (text: string) => boolean): { raw: string; typed: ConversationPart[] } {
  const content = isRecord(line.message) ? line.message.content : undefined;
  const blocks = typeof content === "string" ? [{ type: "text", text: content }] : Array.isArray(content) ? content.filter(isRecord) : [];
  const received = blocks.find((b) => b.type === "text" && isReceived(stringOf(b.text) ?? ""));
  return received === undefined ? { raw: "", typed: [] } : { raw: stringOf(received.text) ?? "", typed: blocks.filter((b) => b !== received).flatMap(blockParts) };
}

const TARGET_FIELDS = ["file_path", "command", "pattern", "url", "description", "skill"] as const;

// sessions-live FR-185: Claude Code's prefix of Selo Ops' tools (`session` BR-76).
const SELO_OPS_PREFIX = "mcp__plugin_selo-flow_selo-ops__";
const joined = (...parts: unknown[]) => parts.map((p) => stringOf(p)?.trim() ?? "").filter((p) => p !== "").join(" ") || null;

// sessions-live FR-185: a Selo Ops tool's target, which web words: a launch's child name, else its command; the child's id
// then the start of the message for a reply, an answer, a chained work, a conversation read; « #{n} » for a ticket; a new
// ticket's title; the project's id then the text for a hand-off or a research; the worktrees of a merge (« a +2 » for a
// train), the worktree of a removal, the count of worktrees a cleanup removes; null for the lists, the archive, a drop
// and a cleanup's preview.
function seloOpsTargetOf(tool: string, input: Record<string, unknown>): string | null {
  const answers = isRecord(input.answers) ? Object.values(input.answers).map((a) => (Array.isArray(a) ? a.join(", ") : a)) : [];
  const worktrees = Array.isArray(input.worktrees) ? input.worktrees.filter((w): w is string => typeof w === "string") : null;
  switch (tool) {
    case "launch_child":
      return joined(input.name) ?? joined(input.command);
    case "reply_child":
      return joined(input.childId, input.prompt);
    case "answer_wait":
      return joined(input.childId, answers[0] ?? input.message ?? input.behavior);
    case "chain_after":
      return joined(input.childId ?? input.afterSessionId, input.work);
    case "read_conversation":
      return joined(input.childId);
    case "update_ticket":
    case "delete_ticket":
    case "research_ticket":
    case "launch_ticket":
      return typeof input.ticketId === "number" ? `#${String(input.ticketId)}` : null;
    case "create_ticket":
      return joined(input.title);
    case "hand_off":
      return joined(input.projectId, input.request);
    case "ask_research":
      return joined(input.projectId, input.text);
    case "land":
      return worktrees === null || worktrees.length === 0 ? null : worktrees.length === 1 ? (worktrees[0] ?? null) : `${worktrees[0] ?? ""} +${String(worktrees.length - 1)}`;
    case "remove_landing":
      return joined(input.worktree);
    case "clean_worktrees":
      return worktrees === null ? null : String(worktrees.length);
    default:
      return null;
  }
}

// What the call aims at, its first line: the file, the command, the search pattern, the URL, the subagent's task, the skill;
// a Selo Ops tool's own (sessions-live FR-185).
function targetOf(name: string, input: unknown): string | null {
  if (!isRecord(input)) return null;
  if (name.startsWith(SELO_OPS_PREFIX)) return seloOpsTargetOf(name.slice(SELO_OPS_PREFIX.length), input)?.split("\n")[0] ?? null;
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
    if ((block.type === "tool_use" || block.type === "server_tool_use") && typeof block.name === "string") parts.push({ kind: "tool", name: block.name, target: targetOf(block.name, block.input) });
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
  const ended = taskEndOf(value);
  if (ended) return { kind: "task-end", offset, ...ended };
  const at = stringOf(value.timestamp);
  if (value.type === "user") {
    // `session` BR-27: another session's message opens a turn as a meta line; it shows as the turn's prompt, its origin named.
    const relayed = relayedMessageOf(bytes.toString("utf8"));
    if (relayed && isRecord(value.origin)) {
      const { raw, typed } = splitContent(value, (text) => PEER_FRAME.test(text));
      return { kind: "person", offset, at, parts: [{ kind: "text", text: `Message de la session « ${relayed.from} » :\n${relayed.text}` }], ...receivedFromPeer(value.origin, relayed, raw, typed) };
    }
    const parts = personParts(value);
    if (parts === null || parts.length === 0) return null;
    const { raw, typed } = splitContent(value, isSeloOpsPrompt);
    return { kind: "person", offset, at, parts, received: raw === "" ? null : receivedFromSeloOps(raw, typed), taskId: null };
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
  // Each subagent's latest report, until its task's end is read.
  const reports = new Map<string, ReceivedMessage>();
  for (const item of items) {
    if (item.kind === "task-end") {
      const report = reports.get(item.taskId);
      if (report && item.isFailed) report.isFailed = true;
      reports.delete(item.taskId);
      continue;
    }
    if (item.kind === "person") {
      // A copy: the items are read again with each older chunk.
      const received = item.received && { ...item.received };
      if (received && item.taskId !== null) reports.set(item.taskId, received);
      messages.push({ offset: item.offset, role: "person", at: item.at, parts: item.parts, received });
      replies = new Map();
      continue;
    }
    const open = replies.get(item.id);
    if (open) {
      open.blocks.push(...item.blocks);
      open.isToolStop ||= item.isToolStop;
      continue;
    }
    const reply: Reply = { offset: item.offset, role: "claude", at: item.at, parts: [], received: null, blocks: [...item.blocks], isToolStop: item.isToolStop };
    replies.set(item.id, reply);
    messages.push(reply);
  }
  return messages.flatMap((message): ConversationMessage[] => {
    if (!("blocks" in message)) return [message];
    const { offset, role, at, blocks, isToolStop } = message;
    const parts = claudeParts(blocks, isToolStop);
    return parts.length > 0 ? [{ offset, role, at, parts, received: null }] : [];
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
function readPage(fd: number, end: number, size: number): Omit<Conversation, "isAvailable"> {
  // The task of an older page's last report may end after it: those ends, and the reports they may belong to instead.
  const after = itemsOf(readAt(fd, end, Math.min(size, end + TASK_ENDS_BYTES)), end).filter((i) => i.kind === "task-end" || (i.kind === "person" && i.taskId !== null));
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
    messages = messagesOf([...items, ...after]).filter((m) => m.offset < end);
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
  return (message) =>
    message.role === "person" ? { ...message, parts: message.parts.flatMap(split), received: message.received && { ...message.received, typed: message.received.typed.flatMap(split) } } : message;
}

// `attachmentsDir`: Selo Ops' attachments folder, whose references show as files (`session` BR-55); none, they stay text.
export function createConversationReader(attachmentsDir?: string): ConversationReader {
  const withAttachments = attachmentsDir === undefined ? null : attachmentSplitter(attachmentsDir);
  type Page = Omit<Conversation, "isAvailable">;
  // Oldest used first. A caller never changes a page it was given.
  const kept = new Map<string, { stamp: string; page: Page }>();
  const read = (path: string, query: ConversationQuery): Page | null => {
    const key = JSON.stringify([path, query.before, query.from]);
    // Taken before the read: a line written during it changes the stamp, so the next read is a real one.
    const stamp = stampOf(path);
    const last = kept.get(key);
    kept.delete(key);
    if (last !== undefined && last.stamp === stamp) {
      kept.set(key, last);
      return last.page;
    }
    const whole = readTranscript(path, query);
    const page = whole === null || withAttachments === null ? whole : { ...whole, messages: whole.messages.map(withAttachments) };
    if (page !== null && stamp !== null) kept.set(key, { stamp, page });
    for (const oldest of [...kept.keys()].slice(0, Math.max(0, kept.size - PAGES_KEPT))) kept.delete(oldest);
    return page;
  };
  return { read, firstPrompt, marks };
}

// A transcript only grows: its size and time tell whether anything was written. Null when it cannot be looked at.
const stampOf = (path: string): string | null => {
  try {
    const { size, mtimeMs } = statSync(path);
    return `${String(size)}:${String(mtimeMs)}`;
  } catch {
    return null;
  }
};

// shortcut: a first prompt past the transcript's first 256 KB reads as none; widen it if that shows.
const FIRST_PROMPT_BYTES = 256 * 1024;

function firstPrompt(path: string): { text: string | null } | null {
  let fd: number;
  try {
    fd = openSync(path, "r");
  } catch {
    return null;
  }
  try {
    const first = messagesOf(itemsOf(readAt(fd, 0, FIRST_PROMPT_BYTES), 0)).find((m) => m.role === "person");
    if (first === undefined) return null;
    // A first message the person did not type (Selo Ops' own, another session's) is no request to start again.
    return { text: first.received === null ? first.parts.flatMap((p) => (p.kind === "text" || p.kind === "pasted" ? [p.text] : [])).join("\n\n") : null };
  } catch {
    return null;
  } finally {
    closeSync(fd);
  }
}

// The person's answer to `question`, from the result Claude Code writes; null for any other result (refused, its process gone).
function answerOf(line: Record<string, unknown>, content: unknown, question: string, next: string | undefined): string | null {
  const answers = isRecord(line.toolUseResult) ? line.toolUseResult.answers : undefined;
  if (isRecord(answers)) {
    const answer = answers[question];
    return Array.isArray(answer) ? answer.join(", ") : stringOf(answer);
  }
  // A resumed transcript may hold the result's text alone: `"{question}"="{answer}", … . {what Claude Code adds}`.
  const text = typeof content === "string" ? content : Array.isArray(content) ? content.filter(isRecord).map((b) => stringOf(b.text) ?? "").join("\n") : "";
  const mark = `"${question}"="`;
  const start = text.indexOf(mark);
  if (start < 0) return null;
  const rest = text.slice(start + mark.length);
  const end = next === undefined ? rest.search(/"\. (?:You can now|Read the answers)/) : rest.indexOf(`", "${next}"="`);
  return end < 0 ? rest : rest.slice(0, end);
}

function marksOf(lines: Line[]): ExchangeMarks {
  const asked: ExchangeMarks["asked"] = [];
  let endedAt: number | null = null;
  const open = new Map<string, ExchangeMarks["asked"]>();
  for (const { offset, bytes } of lines) {
    // As `itemOf`: a tool result is parsed only when it answers a question.
    const isRead = bytes.includes('"type":"tool_result"') ? [...open.keys()].some((id) => bytes.includes(id)) : bytes.includes('"type":"assistant"');
    if (!isRead) continue;
    let line: unknown;
    try {
      line = JSON.parse(bytes.toString("utf8"));
    } catch {
      continue;
    }
    if (!isRecord(line) || line.isSidechain === true || !isRecord(line.message) || line.message.model === "<synthetic>" || !Array.isArray(line.message.content)) continue;
    for (const block of line.message.content.filter(isRecord)) {
      if (block.type === "tool_use" && block.name === "AskUserQuestion" && typeof block.id === "string" && isRecord(block.input) && Array.isArray(block.input.questions)) {
        const questions = block.input.questions.filter(isRecord).flatMap((q) => (typeof q.question === "string" ? [{ offset, question: q.question, answer: null }] : []));
        open.set(block.id, questions);
        asked.push(...questions);
      }
      if (block.type === "tool_result" && typeof block.tool_use_id === "string") {
        const questions = open.get(block.tool_use_id) ?? [];
        for (const [i, q] of questions.entries()) q.answer = answerOf(line, block.content, q.question, questions[i + 1]?.question);
        open.delete(block.tool_use_id);
      }
    }
    // Claude Code writes each line of a reply with the reply's final stop reason, none while it is cut.
    const stop = line.message.stop_reason;
    if (line.type === "assistant" && typeof stop === "string" && stop !== "tool_use" && stop !== "pause_turn") endedAt = offset;
  }
  return { asked, endedAt };
}

function marks(path: string, from: number): ExchangeMarks | null {
  let fd: number;
  try {
    fd = openSync(path, "r");
  } catch {
    return null;
  }
  try {
    return marksOf(linesOf(readAt(fd, from, fstatSync(fd).size), from));
  } catch {
    return null;
  } finally {
    closeSync(fd);
  }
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
    return readPage(fd, before ?? size, size);
  } catch (error) {
    if (error instanceof ValidationError) throw error;
    // locked or gone between the open and the read: unavailable until the next read
    return null;
  } finally {
    closeSync(fd);
  }
}
