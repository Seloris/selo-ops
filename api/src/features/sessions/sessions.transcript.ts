import { closeSync, fstatSync, openSync, readSync, statSync } from "node:fs";

// The first dated line sits in the transcript's first lines; its head only is read, never the megabytes after it.
const HEAD_BYTES = 16 * 1024;

// When Claude Code wrote the transcript's first dated line: the session's creation (`session` BR-15). Null when its
// full head holds no date; its last line may be cut, it then fails to parse. Undefined when the file is gone or its head
// not full yet: its next lines may date it.
function readStart(path: string): number | null | undefined {
  let head: string;
  let isFull: boolean;
  try {
    const fd = openSync(path, "r");
    try {
      const buffer = Buffer.alloc(HEAD_BYTES);
      const length = readSync(fd, buffer, 0, HEAD_BYTES, 0);
      isFull = length === HEAD_BYTES;
      head = buffer.toString("utf8", 0, length);
    } finally {
      closeSync(fd);
    }
  } catch {
    return undefined;
  }
  for (const line of head.split("\n")) {
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      continue;
    }
    if (typeof value !== "object" || value === null || !("timestamp" in value) || typeof value.timestamp !== "string") continue;
    const at = Date.parse(value.timestamp);
    if (Number.isFinite(at)) return at;
  }
  return isFull ? null : undefined;
}

export type TranscriptStartReader = (path: string) => number | null;

// A transcript's first lines never change once written: what a full head gives, a date or none, is kept, so the 5 s poll
// opens each file once. A short head with no date yet is read again, a session that just started writes it soon.
export function createTranscriptStartReader(): TranscriptStartReader {
  const starts = new Map<string, number | null>();
  return (path) => {
    const known = starts.get(path);
    if (known !== undefined) return known;
    const start = readStart(path);
    if (start === undefined) return null;
    starts.set(path, start);
    return start;
  };
}

// A run's prompt sits at the export's offset into the transcript; its head is enough, an image's data follows it.
function readPromptLine(path: string, from: number): string | undefined {
  let head: string;
  try {
    const fd = openSync(path, "r");
    try {
      const buffer = Buffer.alloc(HEAD_BYTES);
      const length = readSync(fd, buffer, 0, HEAD_BYTES, from);
      head = buffer.toString("utf8", 0, length);
    } finally {
      closeSync(fd);
    }
  } catch {
    return undefined;
  }
  // The line may be cut inside the image's data: matched as text, parsed only by the reader that needs it.
  return head.split("\n").find((line) => line.includes('"role":"user"'));
}

// A run's prompt never changes: each is read once, whatever the question asked of it.
function memoPrompt<T>(read: (line: string | undefined) => T): (path: string, from: number) => T {
  const known = new Map<string, T>();
  return (path, from) => {
    const key = `${path}:${from}`;
    if (!known.has(key)) known.set(key, read(readPromptLine(path, from)));
    return known.get(key) as T;
  };
}

export type ImagePromptReader = (path: string, from: number) => boolean;

// `session` BR-10: a prompt with no text whose first block is an image.
export const createImagePromptReader = (): ImagePromptReader => memoPrompt((line) => line !== undefined && line.includes('"content":[{"type":"image"'));

export interface RelayedMessage {
  from: string;
  text: string;
}

// The message of another Claude session that opened a turn: Claude Code writes it as a meta prompt whose `origin` names
// the peer and holds its text (`session` BR-10). Null for any other prompt.
// shortcut: a line over 16 KB (a very long message) is cut, never parsed, and reads as none; widen HEAD_BYTES if that shows.
export function relayedMessageOf(line: string | undefined): RelayedMessage | null {
  if (line === undefined || !line.includes('"kind":"peer"')) return null;
  try {
    const origin = (JSON.parse(line) as { origin?: { kind?: unknown; name?: unknown; body?: unknown } }).origin;
    if (origin?.kind !== "peer" || typeof origin.body !== "string" || origin.body.trim() === "") return null;
    return { from: typeof origin.name === "string" ? origin.name : "", text: origin.body.trim() };
  } catch {
    return null;
  }
}

export type RelayedPromptReader = (path: string, from: number) => RelayedMessage | null;

export const createRelayedPromptReader = (): RelayedPromptReader => memoPrompt(relayedMessageOf);

const TAIL_BYTES = 256 * 1024;

// The last bytes only: a transcript grows to megabytes; the first line of the tail may be cut, it then fails to parse.
export function readTail(path: string): { lines: string[]; modifiedAt: number } {
  const fd = openSync(path, "r");
  try {
    const { size, mtimeMs } = fstatSync(fd);
    const length = Math.min(size, TAIL_BYTES);
    const buffer = Buffer.alloc(length);
    readSync(fd, buffer, 0, length, size - length);
    return { lines: buffer.toString("utf8").split("\n"), modifiedAt: mtimeMs };
  } finally {
    closeSync(fd);
  }
}

const usageNumber = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);

// `session` BR-45: what the model read at the transcript's last main call (input, cache read, cache written), the tokens
// its context holds; undefined when the lines hold no such call nor compaction, older lines may. A cut line fails to parse.
function scanContext(lines: string[]): number | null | undefined {
  for (let i = lines.length - 1; i >= 0; i--) {
    const text = lines[i] ?? "";
    // The request snapshots between two calls weigh hundreds of KB: never parsed.
    if (!text.includes('"assistant"') && !text.includes('"compact_boundary"')) continue;
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      continue;
    }
    if (typeof value !== "object" || value === null) continue;
    const line = value as { type?: unknown; subtype?: unknown; compactMetadata?: { postTokens?: unknown }; isSidechain?: unknown; message?: { model?: unknown; usage?: Record<string, unknown> } };
    // A compaction after the last call: the context holds what it kept, not what that call read.
    if (line.type === "system" && line.subtype === "compact_boundary") return usageNumber(line.compactMetadata?.postTokens) || null;
    if (line.type !== "assistant" || line.isSidechain === true || line.message?.model === "<synthetic>") continue;
    const usage = line.message?.usage;
    if (typeof usage !== "object" || usage === null) continue;
    const tokens = usageNumber(usage.input_tokens) + usageNumber(usage.cache_read_input_tokens) + usageNumber(usage.cache_creation_input_tokens);
    if (tokens > 0) return tokens;
  }
  return undefined;
}

// Claude Code writes request snapshots of hundreds of KB between two calls, so the last call can sit megabytes from the
// end: read backwards a tail at a time until one holds it.
// shortcut: the last 4 MB only, a last call further back reads as none; widen it if that shows.
const CONTEXT_MAX_BYTES = 4 * 1024 * 1024;

// `session` BR-45 from the transcript's file; null when it is gone or its last 4 MB hold no main call.
export function readContext(path: string): number | null {
  const fd = openSync(path, "r");
  try {
    const { size } = fstatSync(fd);
    let end = size;
    // The bytes before the first line break of the chunk read last: a line cut by the chunk's start, joined to the next.
    let carry = Buffer.alloc(0);
    while (end > 0 && size - end < CONTEXT_MAX_BYTES) {
      const start = Math.max(0, end - TAIL_BYTES);
      const chunk = Buffer.alloc(end - start);
      readSync(fd, chunk, 0, chunk.length, start);
      const bytes = Buffer.concat([chunk, carry]);
      end = start;
      // A chunk inside one long line holds no whole line yet: all of it waits for the next.
      const cut = start > 0 ? bytes.indexOf(10) + 1 : 0;
      if (start > 0 && cut === 0) {
        carry = bytes;
        continue;
      }
      carry = bytes.subarray(0, cut);
      const tokens = scanContext(bytes.subarray(cut).toString("utf8").split("\n"));
      if (tokens !== undefined) return tokens;
    }
    return null;
  } finally {
    closeSync(fd);
  }
}

export type ContextReader = (path: string) => number | null;

// Read again only when the transcript changed (size or time): the 5 s poll leaves an idle session's file alone.
export function createContextReader(): ContextReader {
  const known = new Map<string, { stamp: string; tokens: number | null }>();
  return (path) => {
    try {
      const { size, mtimeMs } = statSync(path);
      const stamp = `${size}:${mtimeMs}`;
      const cached = known.get(path);
      if (cached?.stamp === stamp) return cached.tokens;
      const tokens = readContext(path);
      known.set(path, { stamp, tokens });
      return tokens;
    } catch {
      return null;
    }
  };
}
