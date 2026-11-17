import { useEffect, useRef, useState } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Field } from "../../../shared/ui/Field.tsx";
import { TextInput } from "../../../shared/ui/TextInput.tsx";
import { NAME_MAX } from "./newSession.ts";
import styles from "./NoteDialog.module.css";

// sessions-live FR-87: a small dialog to give, change or clear a session's name, the request under it; open while mounted.
export function RenameDialog({
  name,
  request,
  isPending,
  error,
  onSave,
  onClose,
}: {
  name: string | null;
  request: string;
  isPending: boolean;
  error: string | null;
  onSave(text: string): void;
  onClose(): void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState(name ?? "");

  useEffect(() => {
    const dialog = ref.current;
    // Guarded: StrictMode runs effects twice, and showModal() throws on an open dialog.
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-labelledby="rename-dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!isPending) onClose();
      }}
      onClose={onClose}
    >
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          onSave(text.trim());
        }}
      >
        <h2 id="rename-dialog-title">{t("sessions.rename.title")}</h2>
        <p className={styles.hint}>{t("sessions.rename.hint")}</p>
        <Field label={t("sessions.rename.label")} error={error}>
          {(control) => <TextInput {...control} value={text} maxLength={NAME_MAX} autoFocus onChange={(event) => setText(event.target.value)} />}
        </Field>
        <span className={styles.count}>{t("sessions.rename.count", { count: text.trim().length, max: NAME_MAX })}</span>
        <p className={styles.hint}>{t("sessions.rename.request", { request })}</p>
        <div className={styles.actions}>
          {name !== null && (
            <span className={styles.push}>
              <Button variant="quiet" disabled={isPending} onClick={() => onSave("")}>
                {t("sessions.rename.clear")}
              </Button>
            </span>
          )}
          <Button variant="quiet" disabled={isPending} onClick={onClose}>
            {t("sessions.rename.cancel")}
          </Button>
          <Button type="submit" variant="primary" disabled={isPending}>
            {t("sessions.rename.save")}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
