import { isolateHistory } from "@codemirror/commands";
import { EditorState, StateEffect, StateField, Transaction, type ChangeSpec, type Extension, type TransactionSpec } from "@codemirror/state";
import { insertDictation } from "./dictation.ts";

// The state behind PillField (sessions-live FR-250): which parts of its plain text show as pills. No DOM.

export interface PillRange {
  from: number;
  to: number;
}

// The parts of a text to show as pills, in order.
export type Recognise = (text: string) => readonly PillRange[];

export const setRecognise = StateEffect.define<Recognise>();
// The field lost the focus: what was being typed is ended.
export const settlePills = StateEffect.define<null>();

interface Pills {
  recognise: Recognise;
  pills: readonly PillRange[];
  // Where the last character was typed or removed: a reference around it may not be ended, so it stays text.
  typedAt: number | null;
}

const field = StateField.define<Pills>({
  create: () => ({ recognise: () => [], pills: [], typedAt: null }),
  update(value, tr) {
    let { recognise, typedAt } = value;
    let isStale = tr.docChanged;
    if (tr.docChanged) typedAt = tr.isUserEvent("input.type") || tr.isUserEvent("delete") ? tr.newSelection.main.head : null;
    for (const effect of tr.effects) {
      if (effect.is(setRecognise)) {
        recognise = effect.value;
        isStale = true;
      } else if (effect.is(settlePills) && typedAt !== null) {
        typedAt = null;
        isStale = true;
      }
    }
    if (!isStale) return value;
    // A pill already there stays one when its neighbour goes.
    const kept = new Set(value.pills.map((p) => `${tr.changes.mapPos(p.from, 1)}-${tr.changes.mapPos(p.to, -1)}`));
    const isTyped = (p: PillRange) => typedAt !== null && p.from < typedAt && typedAt <= p.to && !kept.has(`${p.from}-${p.to}`);
    return { recognise, typedAt, pills: recognise(tr.newDoc.toString()).filter((p) => !isTyped(p)) };
  },
});

export const pillsOf = (state: EditorState): readonly PillRange[] => state.field(field).pills;

// A pill removed is an undo step of its own: « Annuler » brings it back alone.
const isolateRemoval = EditorState.transactionExtender.of((tr) =>
  tr.isUserEvent("delete") && pillsOf(tr.startState).some((p) => tr.changes.mapPos(p.from, 1) >= tr.changes.mapPos(p.to, -1)) ? { annotations: isolateHistory.of("full") } : null,
);

export const pillState: Extension = [field, isolateRemoval];

// The text beyond the limit is cut, as a text area's `maxLength` does.
export const limitTo = (max: number): Extension =>
  EditorState.transactionFilter.of((tr) => {
    if (!tr.docChanged || !tr.isUserEvent("input") || tr.newDoc.length <= max) return tr;
    let room = max - tr.startState.doc.length;
    tr.changes.iterChanges((from, to) => void (room += to - from));
    const changes: ChangeSpec[] = [];
    let cursor = 0;
    let shift = 0;
    tr.changes.iterChanges((from, to, _fromB, _toB, inserted) => {
      // Half of a character of two units is no character.
      const insert = inserted.sliceString(0, Math.max(0, room), "\n").replace(/[\uD800-\uDBFF]$/, "");
      room -= insert.length;
      changes.push({ from, to, insert });
      cursor = from + shift + insert.length;
      shift += insert.length - (to - from);
    });
    const userEvent = tr.annotation(Transaction.userEvent);
    return { changes, selection: { anchor: cursor }, scrollIntoView: true, ...(userEvent === undefined ? {} : { userEvent }) };
  });

// app FR-19: the text heard put at the cursor, as in a text area.
export function dictated(state: EditorState, heard: string, max: number): TransactionSpec {
  const { from, to } = state.selection.main;
  const { value, cursor } = insertDictation(state.doc.toString(), from, to, heard, max);
  return { changes: { from, to, insert: value.slice(from, cursor) }, selection: { anchor: cursor }, scrollIntoView: true, userEvent: "input.dictate" };
}
