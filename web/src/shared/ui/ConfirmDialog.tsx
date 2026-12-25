import { type ReactNode, useEffect, useId, useRef } from "react";
import { useFocusReturn } from "../lib/useFocusReturn.ts";
import { Button } from "./Button.tsx";
import styles from "./ConfirmDialog.module.css";
import { ErrorMessage } from "./ErrorMessage.tsx";

export function ConfirmDialog({
  isOpen,
  title,
  message,
  confirmLabel,
  confirmVariant = "danger",
  cancelLabel,
  isPending,
  error,
  onConfirm,
  onCancel,
  children,
  choices,
}: {
  isOpen: boolean;
  title: string;
  message: string;
  // None: the dialog's own buttons are its `choices` (`workbench` FR-44).
  confirmLabel?: string;
  // A start, not a loss: "primary".
  confirmVariant?: "primary" | "danger";
  cancelLabel: string;
  isPending: boolean;
  error: string | null;
  onConfirm?: () => void;
  onCancel(): void;
  // Shown under the message, such as the text the action would put away.
  children?: ReactNode;
  // Buttons of their own between « Annuler » and the confirmation.
  choices?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const keepOpener = useFocusReturn();
  // One id per dialog: a page may hold several.
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    // Guarded: StrictMode runs effects twice, and showModal() throws on an open dialog.
    if (isOpen && !dialog.open) {
      keepOpener();
      dialog.showModal();
    } else if (!isOpen && dialog.open) dialog.close();
  });

  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        // Escape: the page decides whether the dialog closes; never while the action runs.
        event.preventDefault();
        if (!isPending) onCancel();
      }}
      // The browser may still close it (a repeated Escape cannot be prevented): the page decides, and the
      // effect, run on every render, opens it again if the page keeps it open (a failed action shows its error).
      onClose={() => {
        if (isOpen) onCancel();
      }}
    >
      <h2 id={titleId}>{title}</h2>
      <p>{message}</p>
      {children}
      {error && <ErrorMessage>{error}</ErrorMessage>}
      <div className={styles.actions}>
        <Button variant="quiet" onClick={onCancel} disabled={isPending}>
          {cancelLabel}
        </Button>
        {choices}
        {confirmLabel !== undefined && (
          <Button variant={confirmVariant} onClick={onConfirm} disabled={isPending}>
            {confirmLabel}
          </Button>
        )}
      </div>
    </dialog>
  );
}
