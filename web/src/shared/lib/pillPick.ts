import { Facet, StateEffect, StateField, type EditorState, type TransactionSpec } from "@codemirror/state";
import { pillsOf, settlePills } from "./pillState.ts";

// When PillField opens a list to pick a reference from (sessions-live FR-251, FR-252): a sign typed (« @ », « # ») opens it,
// what follows filters it. No DOM.

export interface Pick {
  trigger: string;
  // The sign and what was typed after it.
  from: number;
  to: number;
  query: string;
}

// The signs that open a list now.
export const pickTriggers = Facet.define<readonly string[], readonly string[]>({ combine: (values) => values.flat() });
export const closePick = StateEffect.define<null>();

// The start of the text or of a line, a space, an opening bracket.
const OPENS_AFTER = /^$|[\s([{]/;
// « # » then a space, or « ## »: a Markdown heading.
const HEADING = /^#[\s#]/;

export const pickState = StateField.define<Pick | null>({
  create: () => null,
  update(pick, tr) {
    if (tr.effects.some((effect) => effect.is(closePick) || effect.is(settlePills)) || tr.isUserEvent("input.complete")) return null;
    const { doc, selection } = tr.state;
    const { head, empty } = selection.main;
    if (tr.docChanged && tr.isUserEvent("input.type") && empty && head > 0) {
      const trigger = doc.sliceString(head - 1, head);
      if (tr.state.facet(pickTriggers).includes(trigger) && OPENS_AFTER.test(doc.sliceString(Math.max(0, head - 2), head - 1))) return { trigger, from: head - 1, to: head, query: "" };
    }
    if (pick === null) return null;
    const from = tr.changes.mapPos(pick.from, 1);
    const to = tr.changes.mapPos(pick.to, 1);
    const text = doc.sliceString(from, to);
    const isLeft = !empty || head <= from || head > to;
    if (isLeft || !text.startsWith(pick.trigger) || text.includes("\n") || HEADING.test(text) || pillsOf(tr.state).some((p) => p.from === from)) return null;
    return tr.docChanged ? { trigger: pick.trigger, from, to, query: text.slice(1) } : pick;
  },
});

export const pickOf = (state: EditorState): Pick | null => state.field(pickState);

// The reference picked and a space, in the place of what was typed; not inserted when the limit would cut it.
export function picked(state: EditorState, text: string, max: number): TransactionSpec {
  const pick = pickOf(state);
  if (pick === null) return {};
  const to = state.sliceDoc(pick.to, pick.to + 1) === " " ? pick.to + 1 : pick.to;
  if (state.doc.length - (to - pick.from) + text.length > max) return { effects: closePick.of(null) };
  return { changes: { from: pick.from, to, insert: `${text} ` }, selection: { anchor: pick.from + text.length + 1 }, scrollIntoView: true, userEvent: "input.complete" };
}
