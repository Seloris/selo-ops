import { history, undo } from "@codemirror/commands";
import { EditorState, type TransactionSpec } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { closePick, picked, pickOf, pickState, pickTriggers } from "./pillPick.ts";
import { limitTo, pillState, pillsOf, setRecognise, settlePills } from "./pillState.ts";

const MAX = 60;

// « #304 » and « @bob » are known.
function editor(doc = "", triggers = ["@", "#"]) {
  let state = EditorState.create({ doc, selection: { anchor: doc.length }, extensions: [history(), limitTo(MAX), pillState, pickTriggers.of(triggers), pickState] });
  const dispatch = (spec: TransactionSpec) => void (state = state.update(spec).state);
  dispatch({ effects: setRecognise.of((text) => [...text.matchAll(/#304|@bob/g)].map((m) => ({ from: m.index, to: m.index + m[0].length }))) });
  const insert = (text: string, userEvent: string) => dispatch({ ...state.replaceSelection(text), userEvent });
  return {
    dispatch,
    type: (text: string) => [...text].forEach((char) => insert(char, "input.type")),
    insert,
    back: () => dispatch({ changes: { from: state.selection.main.head - 1, to: state.selection.main.head }, userEvent: "delete.backward" }),
    move: (anchor: number, head = anchor) => dispatch({ selection: { anchor, head }, userEvent: "select" }),
    pick: (text: string) => dispatch(picked(state, text, MAX)),
    undo: () => undo({ state, dispatch: (tr) => void (state = tr.state) }),
    text: () => state.doc.toString(),
    cursor: () => state.selection.main.head,
    pills: () => pillsOf(state).map((p) => state.sliceDoc(p.from, p.to)),
    open: () => {
      const pick = pickOf(state);
      return pick === null ? null : `${pick.trigger}${pick.query}`;
    },
  };
}

describe("where a list opens", () => {
  it("opens at the start, after a space, a line break and an opening bracket", () => {
    for (const before of ["", "voir ", "voir\n", "(", "[", "{"]) {
      const e = editor(before);
      e.type("@");
      expect(e.open()).toBe("@");
    }
  });

  it("does not open inside a word nor after another sign", () => {
    for (const before of ["lea", "4", "/", "@", "»"]) {
      const e = editor(before);
      e.type("@");
      expect(e.open()).toBeNull();
    }
  });

  it("opens only when typed, never pasted nor already there", () => {
    const e = editor("@");
    expect(e.open()).toBeNull();
    e.insert(" @", "input.paste");
    expect(e.open()).toBeNull();
  });

  it("does not open for a sign that has no list", () => {
    const e = editor("", ["@"]);
    e.type("#");
    expect(e.open()).toBeNull();
  });

  it("opens before other text, which it does not take", () => {
    const e = editor("voir  demain");
    e.move(5);
    e.type("@co");
    expect(e.open()).toBe("@co");
  });
});

describe("what keeps it open", () => {
  it("follows what is typed, spaces included, and what is removed", () => {
    const e = editor();
    e.type("@facture mars");
    expect(e.open()).toBe("@facture mars");
    e.back();
    expect(e.open()).toBe("@facture mar");
  });

  it("stays open while the cursor moves inside it, its whole text kept", () => {
    const e = editor("voir ");
    e.type("@abc");
    e.move(7);
    expect(e.open()).toBe("@abc");
  });

  it("starts again at another sign typed after a space", () => {
    const e = editor();
    e.type("@abc #12");
    expect(e.open()).toBe("#12");
  });
});

describe("what closes it", () => {
  it("closes on Échap and stays closed as the text goes on", () => {
    const e = editor();
    e.type("@ab");
    e.dispatch({ effects: closePick.of(null) });
    expect(e.open()).toBeNull();
    e.type("c");
    expect(e.open()).toBeNull();
    expect(e.text()).toBe("@abc");
  });

  it("closes when the cursor leaves it, or selects", () => {
    for (const [anchor, head] of [[5, 5], [0, 0], [6, 8]] as const) {
      const e = editor("voir ");
      e.type("@abc");
      e.move(anchor, head);
      expect(e.open()).toBeNull();
      e.move(9);
      expect(e.open()).toBeNull();
    }
  });

  it("closes on a line break, on its sign removed, on the focus lost and on the field emptied", () => {
    const broken = editor();
    broken.type("@ab");
    broken.insert("\n", "input");
    expect(broken.open()).toBeNull();
    const removed = editor();
    removed.type("@");
    removed.back();
    expect(removed.open()).toBeNull();
    const left = editor();
    left.type("@ab");
    left.dispatch({ effects: settlePills.of(null) });
    expect(left.open()).toBeNull();
    const emptied = editor();
    emptied.type("@ab");
    emptied.dispatch({ changes: { from: 0, to: 3 } });
    expect(emptied.open()).toBeNull();
  });

  it("closes once its text is a pill", () => {
    const typed = editor();
    typed.type("#304");
    expect(typed.open()).toBe("#304");
    typed.type(" ");
    expect(typed.open()).toBeNull();
    const pasted = editor();
    pasted.type("@");
    pasted.insert("bob", "input.paste");
    expect(pasted.open()).toBeNull();
  });

  it("leaves a Markdown heading to be typed", () => {
    const e = editor();
    e.type("# ");
    expect(e.open()).toBeNull();
    const second = editor();
    second.type("##");
    expect(second.open()).toBeNull();
  });
});

describe("picked", () => {
  it("puts the reference and a space in the place of what was typed, as a pill at once", () => {
    const e = editor("voir ");
    e.type("@bo");
    e.pick("@bob");
    expect(e.text()).toBe("voir @bob ");
    expect(e.cursor()).toBe(10);
    expect(e.pills()).toEqual(["@bob"]);
    expect(e.open()).toBeNull();
  });

  it("takes the whole text typed, the cursor in its middle, and adds no second space", () => {
    const e = editor("voir  demain");
    e.move(5);
    e.type("@bxx");
    e.move(7);
    e.pick("@bob");
    expect(e.text()).toBe("voir @bob demain");
    expect(e.cursor()).toBe(10);
  });

  it("is undone alone, back to what was typed", () => {
    const e = editor();
    e.type("@bo");
    e.pick("@bob");
    e.undo();
    expect(e.text()).toBe("@bo");
    expect(e.open()).toBeNull();
  });

  it("never cuts the reference at the limit: its space goes first, else nothing is inserted", () => {
    const fits = editor("x".repeat(MAX - 5) + " ");
    fits.type("@b");
    fits.pick("@bob");
    expect(fits.text().endsWith(" @bob")).toBe(true);
    expect(fits.text()).toHaveLength(MAX);
    const full = editor("x".repeat(MAX - 4) + " ");
    full.type("@b");
    full.pick("@bob");
    expect(full.text().endsWith(" @b")).toBe(true);
    expect(full.open()).toBeNull();
  });

  it("changes nothing once the list is closed", () => {
    const e = editor("abc");
    e.pick("@bob");
    expect(e.text()).toBe("abc");
  });
});
