import { useRef, type ComponentProps } from "react";
import { insertDictation } from "../lib/dictation.ts";
import { Dictated } from "./Dictated.tsx";
import inputStyles from "./TextInput.module.css";
import styles from "./TextArea.module.css";

// The text heard put into the field as if typed, so that the caller's onChange runs (setting `.value` alone does not).
function insertHeard(el: HTMLTextAreaElement, heard: string) {
  const next = insertDictation(el.value, el.selectionStart, el.selectionEnd, heard, el.maxLength >= 0 ? el.maxLength : null);
  if (next.value !== el.value) {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(el, next.value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }
  el.focus();
  el.setSelectionRange(next.cursor, next.cursor);
}

// The text field's recipe, on several lines, with its « Dicter » button inside the app shell (app FR-19, FR-20);
// `isGrowing`, with one row: one line that grows with its text up to six, then scrolls (sessions-live FR-71).
export function TextArea({ ref, isGrowing = false, ...props }: Omit<ComponentProps<"textarea">, "className"> & { isGrowing?: boolean }) {
  const field = useRef<HTMLTextAreaElement | null>(null);
  const setRef = (element: HTMLTextAreaElement | null) => {
    field.current = element;
    if (typeof ref === "function") ref(element);
    else if (ref) ref.current = element;
  };
  const area = `${inputStyles.input} ${styles.area} ${isGrowing ? styles.growing : ""}`;
  return (
    <Dictated insert={(heard) => field.current && insertHeard(field.current, heard)} disabled={props.disabled === true}>
      {(hasMic) => <textarea ref={setRef} className={hasMic ? `${area} ${styles.withMic}` : area} {...props} />}
    </Dictated>
  );
}
