import { useRef, type ComponentProps } from "react";
import { t } from "../lib/i18n/index.ts";
import { useDictation } from "../lib/useDictation.ts";
import { useNow } from "../lib/useNow.ts";
import { ErrorMessage } from "./ErrorMessage.tsx";
import { MicIcon, StopIcon } from "./icons.tsx";
import inputStyles from "./TextInput.module.css";
import styles from "./TextArea.module.css";

// app FR-19: « 0:12 ».
function Elapsed({ since }: { since: number }) {
  const seconds = Math.max(0, Math.floor((useNow(1000) - since) / 1000));
  return <span>{`${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, "0")}`}</span>;
}

// The text field's recipe, on several lines, with its « Dicter » button inside the app shell (app FR-19, FR-20).
export function TextArea({ ref, ...props }: Omit<ComponentProps<"textarea">, "className">) {
  const field = useRef<HTMLTextAreaElement | null>(null);
  const dictation = useDictation(field);
  const setRef = (element: HTMLTextAreaElement | null) => {
    field.current = element;
    if (typeof ref === "function") ref(element);
    else if (ref) ref.current = element;
  };
  if (dictation === null) return <textarea ref={setRef} className={`${inputStyles.input} ${styles.area}`} {...props} />;
  const { phase, startedAt, note, isBlocked, toggle } = dictation;
  const label = phase === "recording" ? t("app.dictation.stop") : phase === "transcribing" ? t("app.dictation.transcribing") : t("app.dictation.start");
  return (
    <div className={styles.dictated}>
      <div className={styles.wrap}>
        <textarea ref={setRef} className={`${inputStyles.input} ${styles.area} ${styles.withMic}`} {...props} />
        <button
          type="button"
          className={`${styles.mic} ${isBlocked ? styles.blocked : ""} ${phase === "recording" ? styles.recording : ""}`}
          aria-label={label}
          aria-pressed={phase === "recording"}
          title={label}
          // A field disabled while it records (a reply sent) still lets the recording stop.
          disabled={(props.disabled === true && phase !== "recording") || phase === "transcribing"}
          onClick={toggle}
        >
          {phase === "recording" ? <StopIcon /> : <MicIcon />}
          {phase === "recording" && (
            <>
              <span>{label}</span>
              <Elapsed since={startedAt} />
            </>
          )}
          {phase === "transcribing" && <span>{t("app.dictation.transcribing")}</span>}
        </button>
      </div>
      {note !== null && <ErrorMessage>{t(`app.dictation.${note}`)}</ErrorMessage>}
    </div>
  );
}
