// sessions-live FR-161: a session referenced in the conversation by its full id or its 8-hex short form, never part of
// a longer word (a 40-hex sha, a path segment joined by « - » or « _ »).
const REF = /(?<![0-9A-Za-z_-])[0-9a-f]{8}(?:-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?(?![0-9A-Za-z_-])/g;
const FULL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// The chip shows the start of the session's title.
const TITLE_MAX = 40;

export interface SessionRef {
  id: string;
  title: string;
}

// sessions-live FR-181: a ticket's « #n », never inside a word (any script), an HTML entity (« &#123; ») or a path, nor
// before letters or « - »; never inside a plain text's inline code (« `#12` »).
const TICKET_REF = /(?<![\p{L}\p{N}_&#/])#(\d+)(?![\p{L}\p{N}_-])/u;
const ANY_REF = new RegExp(`${REF.source}|${TICKET_REF.source}`, "gu");
const INLINE_CODE = /`[^`\n]+`/g;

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
  const codes = [...text.matchAll(INLINE_CODE)].map((m) => [m.index, m.index + m[0].length] as const);
  for (const match of text.matchAll(ANY_REF)) {
    if (match[1] !== undefined && codes.some(([start, end]) => match.index > start && match.index < end)) continue;
    if (match.index > from) pieces.push({ text: text.slice(from, match.index), isRef: false });
    pieces.push(match[1] === undefined ? { text: match[0], isRef: true } : { text: match[0], isRef: false, ticket: Number(match[1]) });
    from = match.index + match[0].length;
  }
  if (from < text.length) pieces.push({ text: text.slice(from), isRef: false });
  return pieces;
}

// Inline code that holds a reference alone.
export const isRefText = (text: string) => {
  const pieces = splitRefs(text);
  return pieces.length === 1 && pieces[0]?.isRef === true;
};

// The full ids a text holds, to look up the sessions the list does not hold.
export const fullIdsIn = (text: string): string[] => [...text.matchAll(REF)].map((m) => m[0]).filter((ref) => FULL_ID.test(ref));

// A full id names its session; a short one the only session whose id starts with it; else none.
export function resolveRef(ref: string, sessions: readonly SessionRef[]): SessionRef | null {
  if (FULL_ID.test(ref)) return sessions.find((s) => s.id === ref) ?? null;
  const matches = sessions.filter((s) => s.id.startsWith(ref));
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
// chip; never in a code block (no text node there) nor inside a link.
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
