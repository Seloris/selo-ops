import type { ConversationPart, ReceivedMessage } from "./sessions.schema.js";
import type { RelayedMessage } from "./sessions.transcript.js";

// sessions-live FR-162: a message the person did not type, told from the structure Claude Code and Selo Ops write, its
// useful text apart from its technical frame.

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

// Claude Code frames a subagent's final report with this line, then indents every line of the report by two spaces.
const HANDBACK_HEAD = /^\[Subagent hand-back\][^\n]*\n/m;
// The desktop app's own session, or Claude Code's: never a `uds:` address, never a task.
const SENDER_ID = /^(?:local_)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// The runner's agent, whatever plugin it comes from (`selo-flow:runner`).
const RUNNER = /(?:^|:)runner$/;

// What is left of a message around its useful text, so that nothing is lost.
const around = (raw: string, start: number, end: number) => [raw.slice(0, start).trim(), raw.slice(end).trim()].filter((s) => s !== "").join("\n\n");

// `raw`: the block holding the frame; `taskId`: the subagent's task, whose end is paired with its report.
export function receivedFromPeer(origin: Record<string, unknown>, relayed: RelayedMessage, raw: string, typed: ConversationPart[]): { received: ReceivedMessage; taskId: string | null } {
  const sender = relayed.from === "" ? null : relayed.from;
  const start = raw.indexOf(relayed.text);
  const common = { sender, sessionId: null, isFailed: false, typed };
  const frame = start < 0 ? raw.trim() : around(raw, start, start + relayed.text.length);
  if (origin.handback === true) {
    const head = HANDBACK_HEAD.exec(relayed.text);
    const from = head ? head.index + head[0].length : 0;
    const text = head ? relayed.text.slice(from).replace(/^ {2}/gm, "").trim() : relayed.text;
    const isFailed = sender !== null && RUNNER.test(sender) && text.startsWith("Result: FAILED");
    return {
      received: { ...common, kind: "report", isFailed, text, frame: start < 0 || !head ? frame : around(raw, start + from, start + relayed.text.length) },
      taskId: typeof origin.senderTaskId === "string" ? origin.senderTaskId : null,
    };
  }
  if (typeof origin.senderTaskId === "string") return { received: { ...common, kind: "agent", text: relayed.text, frame }, taskId: null };
  const sessionId = typeof origin.from === "string" && SENDER_ID.test(origin.from) ? origin.from : null;
  return { received: { ...common, kind: "session", sessionId, text: relayed.text, frame }, taskId: null };
}

// The first event of an orchestrator's or the bug monitor's prompt, and the last line of its last event.
const FIRST_EVENT = /^1\. (?:Child |Session |Work the person handed you )/m;
const LAST_LINES = /^ {3}(?:Recap: |Start it as a new subject|Launch choices ).*$/gm;

// The events of a prompt Selo Ops sent; for one with none (an agent resumed, the API's address), what its title says.
export function receivedFromSeloOps(raw: string, typed: ConversationPart[]): ReceivedMessage {
  const common = { kind: "selo-ops" as const, sender: null, sessionId: null, isFailed: false, typed };
  const first = FIRST_EVENT.exec(raw)?.index;
  if (first !== undefined) {
    const last = [...raw.matchAll(LAST_LINES)].at(-1);
    const end = last && last.index > first ? last.index + last[0].length : raw.length;
    return { ...common, text: raw.slice(first, end), frame: around(raw, first, end) };
  }
  const title = (raw.split("\n")[0] ?? "").replace(/^Selo Ops : /, "").trim();
  return { ...common, text: title.charAt(0).toUpperCase() + title.slice(1), frame: raw.trim() };
}

export interface TaskEnd {
  taskId: string;
  isFailed: boolean;
}

// How a subagent's task ended, from Claude Code's notification: a turn of its own, or one read during a turn.
export function taskEndOf(line: Record<string, unknown>): TaskEnd | null {
  const attachment = line.type === "attachment" && isRecord(line.attachment) && line.attachment.type === "queued_command" ? line.attachment : null;
  const origin = attachment ? attachment.origin : line.type === "user" ? line.origin : null;
  if (!isRecord(origin) || origin.kind !== "task-notification") return null;
  const text = attachment ? attachment.prompt : isRecord(line.message) ? line.message.content : null;
  if (typeof text !== "string") return null;
  const taskId = /<task-id>([^<]*)<\/task-id>/.exec(text)?.[1];
  const status = /<status>([^<]*)<\/status>/.exec(text)?.[1];
  return taskId === undefined || status === undefined ? null : { taskId, isFailed: status === "failed" || status === "killed" };
}
