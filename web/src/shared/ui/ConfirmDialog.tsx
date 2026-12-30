import { type ReactNode, useEffect, useId, useRef } from "react";
import { useFocusReturn } from "../lib/useFocusReturn.ts";
import { Button } from "./Button.tsx";
import styles from "./ConfirmDialog.module.css";
import { ErrorMessage } from "./ErrorMessage.tsx";

export function ConfirmDialog({
  isOpen,
  size = "md",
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
  // "lg": wide enough for a list to read before confirming (`workbench` FR-87).
  size?: "md" | "lg";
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
    // What had the focus went with a render (a confirmation shown no more): the focus stays in the dialog.
    else if (isOpen && document.activeElement === document.body) dialog.focus();
  });

  // Escape does nothing while the action runs. Stopped at the key: a repeated one closes the dialog whatever `onCancel`
  // does, and once opened again by `onClose`, the browser may close with it the window it was opened from.
  const isHeld = isOpen && isPending;
  useEffect(() => {
    if (!isHeld) return;
    const hold = (event: KeyboardEvent) => {
      if (event.key === "Escape") event.preventDefault();
    };
    document.addEventListener("keydown", hold, true);
    return () => document.removeEventListener("keydown", hold, true);
  }, [isHeld]);

  return (
    <dialog
      ref={ref}
      className={size === "lg" ? `${styles.dialog} ${styles.lg}` : styles.dialog}
      aria-labelledby={titleId}
      tabIndex={-1}
      onCancel={(event) => {
        // Escape: the page decides whether the dialog closes; never while the action runs.
        event.preventDefault();
        if (!isPending) onCancel();
      }}
      // The browser may still close it (a repeated Escape, a phone's back gesture): opened again at once while the action
      // runs, else the page decides, and the effect, run on every render, opens it again if the page keeps it open.
      onClose={() => {
        if (!isOpen) return;
        if (isPending) ref.current?.showModal();
        else onCancel();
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
          // Never `disabled`: the browser would take the focus out of the dialog while the action runs.
          <Button variant={confirmVariant} onClick={isPending ? undefined : onConfirm} aria-disabled={isPending || undefined}>
            {confirmLabel}
          </Button>
        )}
      </div>
    </dialog>
  );
}
