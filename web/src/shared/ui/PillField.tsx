import { history, historyKeymap, insertNewline, standardKeymap } from "@codemirror/commands";
import { Compartment, EditorState, Prec, StateField } from "@codemirror/state";
import { Decoration, EditorView, keymap, placeholder, WidgetType, type DecorationSet } from "@codemirror/view";
import { useEffect, useEffectEvent, useId, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { createPortal } from "react-dom";
import { dictated, limitTo, pillsOf, pillState, setRecognise, settlePills, type Recognise } from "../lib/pillState.ts";
import { closePick, picked, pickOf, pickState, pickTriggers, type Pick } from "../lib/pillPick.ts";
import { Dictated } from "./Dictated.tsx";
import { optionId, PillList, type PillOption } from "./PillList.tsx";
import inputStyles from "./TextInput.module.css";
import styles from "./TextArea.module.css";

export interface PillFieldHandle {
  // Empties the field, with nothing left to undo.
  clear: () => void;
}

// The lists a sign typed opens, by that sign (sessions-live FR-251, FR-252): what each gives for what is typed after it,
// and its words when that is nothing.
export type PillLists = Readonly<Record<string, { label: string; options: (query: string) => PillOption[]; none: (query: string) => string }>>;

// The pills shown, each element of the editor with the text it stands for: React draws in them, `key` its own.
type Shown = ReadonlyMap<HTMLElement, { key: string; text: string }>;
type SetShown = (change: (shown: Shown) => Shown) => void;

let lastKey = 0;

class PillWidget extends WidgetType {
  private readonly text: string;
  private readonly setShown: SetShown;

  constructor(text: string, setShown: SetShown) {
    super();
    this.text = text;
    this.setShown = setShown;
  }

  override eq(other: PillWidget) {
    return other.text === this.text;
  }

  override toDOM() {
    const element = document.createElement("span");
    const key = String(++lastKey);
    this.setShown((shown) => new Map(shown).set(element, { key, text: this.text }));
    return element;
  }

  override destroy(element: HTMLElement) {
    this.setShown((shown) => new Map([...shown].filter(([each]) => each !== element)));
  }

  // A press on a pill puts the cursor beside it.
  override ignoreEvent() {
    return false;
  }
}

function pillDecorations(setShown: SetShown) {
  const decorate = (state: EditorState) =>
    Decoration.set(pillsOf(state).map(({ from, to }) => Decoration.replace({ widget: new PillWidget(state.sliceDoc(from, to), setShown) }).range(from, to)));
  const field: StateField<DecorationSet> = StateField.define<DecorationSet>({
    create: decorate,
    update: (value, tr) => (pillsOf(tr.state) === pillsOf(tr.startState) ? value : decorate(tr.state)),
    // Atomic: the cursor steps over a pill, « Retour arrière » and « Suppr » take it whole.
    provide: (self) => [EditorView.decorations.from(self), EditorView.atomicRanges.of((view) => view.state.field(self))],
  });
  return field;
}

const hasFiles = (data: DataTransfer | null) => data !== null && data.files.length > 0;
// With nothing selected, a text area copies nothing, where CodeMirror takes the whole line.
const copiesNothing = (_event: ClipboardEvent, view: EditorView) => view.state.selection.main.empty;

// A text field on one line that grows up to six, as TextArea's `isGrowing`, whose text shows parts of itself as pills
// (sessions-live FR-250): `recognise` says where, `drawPill` draws one from its text. What it holds, copies and gives to
// `onChange` is the plain text. Its text is its own, emptied through `ref`. `lists`: a sign typed opens its list, to pick a
// reference from.
export function PillField({
  ref,
  label,
  isInvalid,
  describedBy,
  maxLength,
  disabled,
  recognise,
  drawPill,
  lists,
  listHint,
  onChange,
  onSubmit,
  "data-give": give,
}: {
  ref: Ref<PillFieldHandle>;
  // Its name and its placeholder.
  label: string;
  isInvalid: boolean;
  describedBy: string | undefined;
  maxLength: number;
  disabled: boolean;
  recognise: Recognise;
  drawPill: (text: string) => ReactNode;
  lists: PillLists;
  // The lists' keys, in words.
  listHint: string;
  onChange: (text: string) => void;
  // Ctrl+Entrée.
  onSubmit: () => void;
  "data-give"?: number;
}) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView | null>(null);
  const [parts] = useState(() => ({ props: new Compartment(), list: new Compartment(), history: new Compartment() }));
  const [shown, setShown] = useState<Shown>(new Map());
  const changed = useEffectEvent(onChange);
  const submitted = useEffectEvent(onSubmit);
  const [pick, setPick] = useState<Pick | null>(null);
  // The option chosen: the first one as the list opens or the query changes, then the arrows'. Kept by its text, so that a
  // list sorted again under the person never changes what Entrée inserts.
  const [chosen, setChosen] = useState<string | null>(null);
  const listId = useId();
  const list = pick === null || disabled ? undefined : lists[pick.trigger];
  const options = pick === null ? [] : (list?.options(pick.query) ?? []);
  // Nothing to list at all before anything is typed: no list.
  const isListOpen = list !== undefined && (options.length > 0 || pick?.query.trim() !== "");
  const activeIndex = Math.max(0, options.findIndex((option) => option.text === chosen));
  const activeText = options[activeIndex]?.text;
  if (activeText !== undefined && activeText !== chosen) setChosen(activeText);

  const insertPicked = (text: string) => {
    const view = editor.current;
    if (view === null) return;
    view.dispatch(picked(view.state, text, maxLength));
    view.focus();
  };
  const pressedInList = useEffectEvent((event: KeyboardEvent) => {
    if (!isListOpen || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return false;
    if (event.key === "Escape") {
      // The page's own Échap never sees it.
      event.stopPropagation();
      editor.current?.dispatch({ effects: closePick.of(null) });
      return true;
    }
    const active = options[activeIndex];
    if (active === undefined) return false;
    if (event.key === "Enter") insertPicked(active.text);
    else if (event.key === "ArrowDown") setChosen(options[(activeIndex + 1) % options.length]?.text ?? null);
    else if (event.key === "ArrowUp") setChosen(options[(activeIndex + options.length - 1) % options.length]?.text ?? null);
    else return false;
    return true;
  });

  useEffect(() => {
    if (host.current === null) return;
    const view = new EditorView({
      parent: host.current,
      extensions: [
        Prec.highest(
          EditorView.domEventHandlers({
            keydown: (event, view) => {
              if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey)) return pressedInList(event);
              // Sent as typed, a list open or not.
              view.dispatch({ effects: closePick.of(null) });
              submitted();
              return true;
            },
            // A file goes to the drop target around the field, never read as text.
            paste: (event) => hasFiles(event.clipboardData),
            drop: (event) => hasFiles(event.dataTransfer),
            copy: copiesNothing,
            cut: copiesNothing,
          }),
        ),
        parts.props.of([]),
        parts.list.of([]),
        parts.history.of(history()),
        pillState,
        pickState,
        pillDecorations(setShown),
        EditorView.lineWrapping,
        // Entrée alone: no indentation carried over.
        keymap.of([{ key: "Enter", run: insertNewline, shift: insertNewline }, ...historyKeymap, ...standardKeymap]),
        EditorView.focusChangeEffect.of((_state, isFocused) => (isFocused ? null : settlePills.of(null))),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) changed(update.state.doc.toString());
          const next = pickOf(update.state);
          if (next === pickOf(update.startState)) return;
          setPick(next);
          setChosen(null);
        }),
      ],
    });
    editor.current = view;
    return () => {
      editor.current = null;
      view.destroy();
    };
  }, [parts]);

  useEffect(() => {
    editor.current?.dispatch({
      effects: parts.props.reconfigure([
        limitTo(maxLength),
        placeholder(label),
        EditorState.readOnly.of(disabled),
        EditorView.editable.of(!disabled),
        EditorView.contentAttributes.of({
          "aria-label": label,
          "aria-invalid": String(isInvalid),
          "aria-disabled": String(disabled),
          ...(describedBy === undefined ? {} : { "aria-describedby": describedBy }),
          spellcheck: "true",
          autocorrect: "on",
          autocapitalize: "sentences",
        }),
      ]),
    });
  }, [parts, label, isInvalid, describedBy, maxLength, disabled]);

  const triggers = Object.keys(lists).join("");
  const activeId = isListOpen && options.length > 0 ? optionId(listId, activeIndex) : null;
  useEffect(() => {
    editor.current?.dispatch({
      effects: parts.list.reconfigure([
        pickTriggers.of([...triggers]),
        EditorView.contentAttributes.of({ "aria-autocomplete": "list", "aria-haspopup": "listbox", ...(activeId === null ? {} : { "aria-controls": listId, "aria-activedescendant": activeId }) }),
      ]),
    });
  }, [parts, triggers, listId, activeId]);

  useEffect(() => editor.current?.dispatch({ effects: setRecognise.of(recognise) }), [recognise]);

  // Drawn after the editor's own update, a pill changes the width it measured.
  useLayoutEffect(() => editor.current?.requestMeasure(), [shown]);

  useImperativeHandle(
    ref,
    () => ({
      clear: () => {
        const view = editor.current;
        view?.dispatch({ changes: { from: 0, to: view.state.doc.length }, effects: parts.history.reconfigure([]) });
        view?.dispatch({ effects: parts.history.reconfigure(history()) });
      },
    }),
    [parts],
  );

  const insertHeard = (heard: string) => {
    const view = editor.current;
    if (view === null) return;
    view.dispatch(dictated(view.state, heard, maxLength));
    view.focus();
  };

  return (
    <>
      <Dictated insert={insertHeard} disabled={disabled}>
        {(hasMic) => <div ref={host} className={`${inputStyles.input} ${styles.pills} ${hasMic ? styles.withMic : ""}`} data-give={give} />}
      </Dictated>
      {isListOpen && <PillList anchor={host} id={listId} label={list.label} hint={listHint} none={list.none(pick?.query.trim() ?? "")} options={options} activeIndex={activeIndex} onPick={insertPicked} />}
      {[...shown].map(([element, { key, text }]) => createPortal(drawPill(text), element, key))}
    </>
  );
}
