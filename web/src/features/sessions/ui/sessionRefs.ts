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

// The text cut around each reference, in order: plain strings and the references' own text.
export function splitRefs(text: string): { text: string; isRef: boolean }[] {
  const pieces: { text: string; isRef: boolean }[] = [];
  let from = 0;
  for (const match of text.matchAll(REF)) {
    if (match.index > from) pieces.push({ text: text.slice(from, match.index), isRef: false });
    pieces.push({ text: match[0], isRef: true });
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

// A remark transform: each session id in the text, and inline code holding one alone, as a span the page draws as its
// chip; never in a code block (no text node there) nor inside a link.
export function markRefs(node: MdNode): void {
  if (node.children === undefined || node.type === "link" || node.type === "linkReference") return;
  node.children = node.children.flatMap((child): MdNode[] => {
    if (child.type === "inlineCode" && child.value !== undefined && isRefText(child.value)) return [refNode(child.value, true)];
    if (child.type !== "text" || child.value === undefined) {
      markRefs(child);
      return [child];
    }
    return splitRefs(child.value).map((piece) => (piece.isRef ? refNode(piece.text, false) : { type: "text", value: piece.text }));
  });
}
