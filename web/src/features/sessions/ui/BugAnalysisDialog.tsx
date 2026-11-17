import { useEffect, useRef, useState } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { Field } from "../../../shared/ui/Field.tsx";
import { TextArea } from "../../../shared/ui/TextArea.tsx";
import { BUG_ANALYSIS_MAX } from "./bugAnalysis.ts";
// The « Note » dialog's recipe (FR-40).
import styles from "./NoteDialog.module.css";

// sessions-live FR-99: « Analyser le bug », a small dialog with the person's optional text; open while mounted, like
// « Note » (FR-40). A refused send keeps it and its text, its reason under the button.
export function BugAnalysisDialog({
  isPending,
  error,
  onSend,
  onClose,
}: {
  isPending: boolean;
  error: string | null;
  onSend(text: string): void;
  onClose(): void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState("");
  const send = () => {
    if (!isPending) onSend(text.trim());
  };

  useEffect(() => {
    const dialog = ref.current;
    // Guarded: StrictMode runs effects twice, and showModal() throws on an open dialog.
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-labelledby="bug-analysis-dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!isPending) onClose();
      }}
      // A repeated Échap closes it whatever `cancel` does: the page forgets it, the next click mounts a new one.
      onClose={onClose}
    >
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <h2 id="bug-analysis-dialog-title">{t("sessions.bugAnalysis.title")}</h2>
        <p className={styles.hint}>{t("sessions.bugAnalysis.hint")}</p>
        <Field label={t("sessions.bugAnalysis.label")} error={null}>
          {(control) => (
            <TextArea
              {...control}
              rows={4}
              value={text}
              maxLength={BUG_ANALYSIS_MAX}
              autoFocus
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                  event.preventDefault();
                  send();
                }
              }}
            />
          )}
        </Field>
        <span className={styles.count}>{t("sessions.bugAnalysis.count", { count: text.length, max: BUG_ANALYSIS_MAX })}</span>
        <div className={styles.actions}>
          <Button variant="quiet" disabled={isPending} onClick={onClose}>
            {t("sessions.bugAnalysis.cancel")}
          </Button>
          <Button type="submit" variant="primary" disabled={isPending} title={t("sessions.bugAnalysis.shortcut")}>
            {t("sessions.bugAnalysis.send")}
          </Button>
        </div>
        {error !== null && <ErrorMessage>{error}</ErrorMessage>}
      </form>
    </dialog>
  );
}
