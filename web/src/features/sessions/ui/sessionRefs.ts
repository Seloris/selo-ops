import type { DotTone } from "../../../shared/ui/StatusDot.tsx";

// sessions-live FR-161: a session referenced by its full id or its 8-hex short form, with or without its « @ » (`session`
// BR-114), never part of a longer word (a 40-hex sha, a path segment joined by « - » or « _ ») nor of an e-mail address.
const REF = /(?:(?<![\p{L}\p{N}_%+@-])@|(?<![0-9A-Za-z_@-]))[0-9a-f]{8}(?:-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?(?![0-9A-Za-z_-]|@[\p{L}\p{N}])/u;
const FULL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// The pill shows the start of the session's title.
const TITLE_MAX = 40;

// `state`: its word and its dot's tone; absent for a session known by its name alone (a message's sender).
export interface SessionRef {
  id: string;
  title: string;
  state?: { text: string; tone: DotTone };
}

// `session` BR-114: a session's reference as written, copied and sent.
export const atRef = (id: string): string => `@${id}`;
const withoutAt = (ref: string): string => ref.replace(/^@/, "");

// sessions-live FR-181: a ticket's « #n », never inside a word (any script), an HTML entity (« &#123; ») or a path, nor
// before letters or « - »; never inside a plain text's inline code (« `#12` »).
const TICKET_REF = /(?<![\p{L}\p{N}_&#/])#(\d+)(?![\p{L}\p{N}_-])/u;
const ANY_REF = new RegExp(`${REF.source}|${TICKET_REF.source}`, "gu");
const INLINE_CODE = /`[^`\n]+`/g;
// A plain text's fenced block, in a list or a quote too, to its end when never closed, and a web address: nothing in them
// is a reference.
const AS_WRITTEN = /^[ \t]*(?:(?:>|(?:[-*+]|\d{1,9}[.)])(?=[ \t]))[ \t]*)*(`{3,}|~{3,})[^`\n]*\n(?:[\s\S]*?^[ \t>]*\1[`~]*[ \t]*$|[\s\S]*)|\b(?:https?:\/\/|www\.)[^\s<>`]+/gim;

const rangesOf = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map((m) => [m.index, m.index + m[0].length] as const);

// A piece of text: `isRef` a session's id, `ticket` a ticket's number.
export interface RefPiece {
  text: string;
  isRef: boolean;
  ticket?: number;
}

// The text cut around each reference, in order: plain strings and the references' own text.
export function splitRefs(text: string): RefPiece[] {
  const pieces: RefPiece[] = [];
  let from = 0;
  const codes = rangesOf(text, INLINE_CODE);
  const asWritten = rangesOf(text, AS_WRITTEN);
  for (const match of text.matchAll(ANY_REF)) {
    const isIn = ([start, end]: readonly [number, number]) => match.index > start && match.index < end;
    if (asWritten.some(isIn) || (match[1] !== undefined && codes.some(isIn))) continue;
    if (match.index > from) pieces.push({ text: text.slice(from, match.index), isRef: false });
    pieces.push(match[1] === undefined ? { text: match[0], isRef: true } : { text: match[0], isRef: false, ticket: Number(match[1]) });
    from = match.index + match[0].length;
  }
  if (from < text.length) pieces.push({ text: text.slice(from), isRef: false });
  return pieces;
}

// sessions-live FR-250: where the reply field shows a pill, the references `isKnown` accepts.
export function refRanges(text: string, isKnown: (piece: RefPiece) => boolean): { from: number; to: number }[] {
  let to = 0;
  return splitRefs(text).flatMap((piece) => {
    const from = to;
    to += piece.text.length;
    return (piece.isRef || piece.ticket !== undefined) && isKnown(piece) ? [{ from, to }] : [];
  });
}

// Inline code that holds a reference alone.
export const isRefText = (text: string) => {
  const pieces = splitRefs(text);
  return pieces.length === 1 && pieces[0]?.isRef === true;
};

// The full ids a text holds, to look up the sessions the list does not hold.
export const fullIdsIn = (text: string): string[] => splitRefs(text).flatMap((piece) => (piece.isRef && FULL_ID.test(withoutAt(piece.text)) ? [withoutAt(piece.text)] : []));

// A full id names its session; a short one the only session whose id starts with it; else none.
export function resolveRef(ref: string, sessions: readonly SessionRef[]): SessionRef | null {
  const id = withoutAt(ref);
  if (FULL_ID.test(id)) return sessions.find((s) => s.id === id) ?? null;
  const matches = sessions.filter((s) => s.id.startsWith(id));
  return matches.length === 1 && matches[0] !== undefined ? matches[0] : null;
}

export const refTitleText = (title: string): string => {
  const flat = title.replace(/\s+/g, " ").trim();
  return flat.length > TITLE_MAX ? `${flat.slice(0, TITLE_MAX).trimEnd()}…` : flat;
};

export interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
  data?: { hName: string; hProperties: Record<string, string> };
}

const refNode = (ref: string, isCode: boolean): MdNode => ({
  type: "sessionRef",
  data: { hName: "span", hProperties: isCode ? { dataSessionRef: ref, dataCode: "true" } : { dataSessionRef: ref } },
  children: [{ type: "text", value: ref }],
});

const ticketNode = (text: string, ticket: number): MdNode => ({
  type: "ticketRef",
  data: { hName: "span", hProperties: { dataTicketRef: String(ticket) } },
  children: [{ type: "text", value: text }],
});

// A remark transform: each ticket's « #n » and session id in the text, and inline code holding one alone, as a span the page draws as its
// pill; never in a code block (no text node there) nor inside a link.
export function markRefs(node: MdNode): void {
  if (node.children === undefined || node.type === "link" || node.type === "linkReference") return;
  node.children = node.children.flatMap((child): MdNode[] => {
    if (child.type === "inlineCode" && child.value !== undefined && isRefText(child.value)) return [refNode(child.value, true)];
    if (child.type !== "text" || child.value === undefined) {
      markRefs(child);
      return [child];
    }
    return splitRefs(child.value).map((piece) => (piece.isRef ? refNode(piece.text, false) : piece.ticket !== undefined ? ticketNode(piece.text, piece.ticket) : { type: "text", value: piece.text }));
  });
}
