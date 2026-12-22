import { history, redo, undo } from "@codemirror/commands";
import { EditorState, type TransactionSpec } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { dictated, limitTo, pillState, pillsOf, setRecognise, settlePills, type PillRange } from "./pillState.ts";

// « #304 », « #30 » and « #3 » are known, any other number is not.
const known = (numbers: string[]) => (text: string): PillRange[] =>
  [...text.matchAll(/#(\d+)/g)].flatMap((m) => (numbers.includes(m[1]!) ? [{ from: m.index, to: m.index + m[0].length }] : []));
const recognise = known(["3", "30", "304"]);

function editor(doc = "", max = 2000) {
  let state = EditorState.create({ doc, selection: { anchor: doc.length }, extensions: [history(), limitTo(max), pillState] });
  const dispatch = (spec: TransactionSpec) => void (state = state.update(spec).state);
  dispatch({ effects: setRecognise.of(recognise) });
  const target = () => ({ state, dispatch: (tr: { state: EditorState }) => void (state = tr.state) });
  const insert = (text: string, userEvent: string) => dispatch({ ...state.replaceSelection(text), userEvent });
  return {
    dispatch,
    type: (text: string) => [...text].forEach((char) => insert(char, "input.type")),
    paste: (text: string) => insert(text, "input.paste"),
    remove: (from: number, to: number) => dispatch({ changes: { from, to }, userEvent: "delete.backward" }),
    move: (anchor: number) => dispatch({ selection: { anchor }, userEvent: "select" }),
    dictate: (heard: string) => dispatch(dictated(state, heard, max)),
    undo: () => undo(target()),
    redo: () => redo(target()),
    text: () => state.doc.toString(),
    cursor: () => state.selection.main.head,
    pills: () => pillsOf(state).map((p) => state.sliceDoc(p.from, p.to)),
  };
}

describe("a reference typed", () => {
  it("stays text until the next character ends it, #30 never in the place of #304", () => {
    const e = editor();
    e.type("voir #30");
    expect(e.pills()).toEqual([]);
    e.type("4");
    expect(e.pills()).toEqual([]);
    e.type(" ");
    expect(e.pills()).toEqual(["#304"]);
  });

  it("is ended by punctuation and by a line break too", () => {
    const e = editor();
    e.type("#304,#30");
    expect(e.pills()).toEqual(["#304"]);
    e.dispatch({ changes: { from: 8, insert: "\n" }, selection: { anchor: 9 }, userEvent: "input" });
    expect(e.pills()).toEqual(["#304", "#30"]);
  });

  it("becomes a pill once the field loses the focus", () => {
    const e = editor();
    e.type("#304");
    e.dispatch({ effects: settlePills.of(null) });
    expect(e.pills()).toEqual(["#304"]);
  });

  it("stays text while the cursor moves, then a pill once typed elsewhere", () => {
    const e = editor();
    e.type("a #304");
    e.move(4);
    expect(e.pills()).toEqual([]);
    e.move(0);
    e.type("b");
    expect(e.pills()).toEqual(["#304"]);
  });

  it("stays text while completed in its middle, before other text", () => {
    const e = editor("voir #34 demain");
    e.move(7);
    e.type("0");
    expect(e.text()).toBe("voir #304 demain");
    expect(e.pills()).toEqual([]);
  });

  it("stays text when it is learnt only once typed", () => {
    const e = editor();
    e.type("#99");
    e.dispatch({ effects: setRecognise.of(known(["99"])) });
    expect(e.pills()).toEqual([]);
    e.type(" ");
    expect(e.pills()).toEqual(["#99"]);
  });

  it("goes back to text once a letter or a digit makes it another word", () => {
    const e = editor("#304");
    expect(e.pills()).toEqual(["#304"]);
    e.type("5");
    expect(e.pills()).toEqual([]);
  });
});

describe("a reference that comes whole", () => {
  it("is a pill at once when pasted, dictated or already there", () => {
    const pasted = editor();
    pasted.paste("#304");
    expect(pasted.pills()).toEqual(["#304"]);
    const spoken = editor("voir");
    spoken.dictate("#304");
    expect(spoken.text()).toBe("voir #304");
    expect(spoken.pills()).toEqual(["#304"]);
    expect(editor("#30 et #304").pills()).toEqual(["#30", "#304"]);
  });

  it("appears once known, and leaves when no longer known", () => {
    const e = editor("#99");
    expect(e.pills()).toEqual([]);
    e.dispatch({ effects: setRecognise.of(known(["99"])) });
    expect(e.pills()).toEqual(["#99"]);
    e.dispatch({ effects: setRecognise.of(() => []) });
    expect(e.pills()).toEqual([]);
  });

  it("follows the text put before it", () => {
    const e = editor("#304");
    e.move(0);
    e.type("a ");
    expect(e.text()).toBe("a #304");
    expect(e.pills()).toEqual(["#304"]);
  });
});

describe("a pill removed", () => {
  it("stays a pill when only the space after it goes", () => {
    const e = editor();
    e.type("#304 ");
    e.remove(4, 5);
    expect(e.pills()).toEqual(["#304"]);
  });

  it("comes back alone on « Annuler », whatever was typed just before", () => {
    const e = editor();
    e.type("voir #304 ");
    e.remove(9, 10);
    e.remove(5, 9);
    expect(e.text()).toBe("voir ");
    e.undo();
    expect(e.text()).toBe("voir #304");
    expect(e.pills()).toEqual(["#304"]);
    e.redo();
    expect(e.text()).toBe("voir ");
  });
});

describe("limitTo", () => {
  it("cuts what goes beyond, typed, pasted or dictated, the cursor after it", () => {
    const e = editor("abc", 5);
    e.paste("defg");
    expect(e.text()).toBe("abcde");
    expect(e.cursor()).toBe(5);
    e.type("x");
    expect(e.text()).toBe("abcde");
    e.dictate("y");
    expect(e.text()).toBe("abcde");
  });

  it("counts the text replaced as room, and a line break as one character", () => {
    const e = editor("abcde", 5);
    e.dispatch({ changes: { from: 1, to: 4, insert: "1\n234" }, selection: { anchor: 6 }, userEvent: "input.paste" });
    expect(e.text()).toBe("a1\n2e");
    expect(e.cursor()).toBe(4);
  });

  it("never leaves half an emoji", () => {
    const e = editor("ab", 3);
    e.paste("😀");
    expect(e.text()).toBe("ab");
  });

  it("counts a pill as the text it sends", () => {
    const e = editor("", 5);
    e.paste("#304 #30");
    expect(e.text()).toBe("#304 ");
    expect(e.pills()).toEqual(["#304"]);
  });
});

describe("dictated", () => {
  it("replaces the selection, the cursor after what was heard", () => {
    const e = editor("Ajoute X ici");
    e.dispatch({ selection: { anchor: 7, head: 8 } });
    e.dictate("un test");
    expect(e.text()).toBe("Ajoute un test ici");
    expect(e.cursor()).toBe(14);
  });

  it("changes nothing when nothing was heard", () => {
    const e = editor("abc");
    e.dispatch({ selection: { anchor: 1, head: 2 } });
    e.dictate("  ");
    expect(e.text()).toBe("abc");
  });
});
