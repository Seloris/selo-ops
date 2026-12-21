import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import type { ScratchpadSaver } from "./scratchpadSaver.ts";

const SAVE_DELAY_MS = 1000;
const SCRATCHPAD_MAX = 20_000;

// `life-project` FR-02, `sessions-live` FR-234: a « Bloc-notes » field's props, saved by itself a second after the last
// keystroke, on blur, once the field goes and when the window closes; `state`, what to read beside it.
export function useScratchpad(saver: ScratchpadSaver) {
  const [text, setText] = useState(saver.text);
  const [state, setState] = useState(saver.state);
  const timer = useRef<number | undefined>(undefined);
  const flush = useCallback(
    (isLeaving = false) => {
      window.clearTimeout(timer.current);
      saver.flush(isLeaving);
    },
    [saver],
  );
  useEffect(() => {
    saver.listen(setState);
    const leave = () => flush(true);
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      flush();
    };
  }, [saver, flush]);
  return {
    state,
    field: {
      maxLength: SCRATCHPAD_MAX,
      value: text,
      onChange: (e: ChangeEvent<HTMLTextAreaElement>) => {
        setText(e.target.value);
        saver.edit(e.target.value);
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => flush(), SAVE_DELAY_MS);
      },
      onBlur: () => flush(),
    },
  };
}
