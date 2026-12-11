import { useEffect, useId, useRef, type ReactNode } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import styles from "./LifeDialog.module.css";

// `life` FR-02 to FR-05: a LifeOS window, the app's small native dialog, open while mounted; « Supprimer » when editing.
export function LifeDialog({
  title,
  submitLabel,
  isPending,
  error,
  onSubmit,
  onDelete,
  onClose,
  children,
}: {
  title: string;
  submitLabel: string;
  isPending: boolean;
  // A refusal no field holds.
  error: string | null;
  onSubmit(): void;
  onDelete?: () => void;
  onClose(): void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    // Guarded: StrictMode runs effects twice, and showModal() throws on an open dialog.
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-labelledby={titleId}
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
          onSubmit();
        }}
      >
        <h2 id={titleId}>{title}</h2>
        {children}
        {error !== null && <ErrorMessage>{error}</ErrorMessage>}
        <div className={styles.actions}>
          {onDelete && (
            <span className={styles.push}>
              <Button variant="danger" disabled={isPending} onClick={onDelete}>
                {t("life.dialog.delete")}
              </Button>
            </span>
          )}
          <Button variant="quiet" disabled={isPending} onClick={onClose}>
            {t("life.dialog.cancel")}
          </Button>
          <Button type="submit" variant="primary" disabled={isPending}>
            {submitLabel}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
