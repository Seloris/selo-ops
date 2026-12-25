import { useEffect, useId, useRef, useState } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { useFocusReturn } from "../../../shared/lib/useFocusReturn.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { CommandBox } from "../../../shared/ui/CommandBox.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import styles from "./TrustStepDialog.module.css";
import { declaredGroups, isNothingDeclared, type Declared } from "./trustStep.ts";

// app FR-47: « Faire confiance à ce dossier ? », open while mounted. The focus opens on its title, never on a button:
// Entrée alone does nothing.
export function TrustStepDialog({
  root,
  declared,
  loadError,
  isAgain,
  isPending,
  isOpening,
  error,
  terminal,
  onTrust,
  onOpenTerminal,
  onCopy,
  onRetry,
  onCancel,
}: {
  root: string;
  // null while unread: nothing is trusted before the person can see it.
  declared: Declared | null;
  loadError: string | null;
  // Refused again since the last « Faire confiance » or « Réessayer ».
  isAgain: boolean;
  // The trust is being recorded.
  isPending: boolean;
  isOpening: boolean;
  error: string | null;
  // « Ouvrir Claude Code ici » asked: a window opened, else the command to copy.
  terminal: { isOpened: boolean; command: string | null } | null;
  onTrust(): void;
  onOpenTerminal(): void;
  onCopy(text: string): Promise<boolean>;
  onRetry(): void;
  onCancel(): void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const keepOpener = useFocusReturn();
  const titleId = useId();
  const [copyState, setCopyState] = useState<"idle" | "copied" | "blocked">("idle");

  useEffect(() => {
    const dialog = ref.current;
    // Guarded: StrictMode runs effects twice, and showModal() throws on an open dialog.
    if (dialog && !dialog.open) {
      keepOpener();
      dialog.showModal();
    }
    titleRef.current?.focus();
  }, [keepOpener]);

  const command = terminal !== null && !terminal.isOpened ? terminal.command : null;
  const canRetry = isAgain || terminal !== null || loadError !== null || error !== null;
  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!isPending) onCancel();
      }}
      // The browser may still close it (a repeated Escape cannot be prevented): « Annuler », but while the trust is recorded.
      onClose={() => {
        if (isPending) ref.current?.showModal();
        else onCancel();
      }}
    >
      <h2 id={titleId} ref={titleRef} tabIndex={-1} className={styles.title}>
        {t("trust.title")}
      </h2>
      <p className={styles.root}>{root}</p>
      <p className={styles.text}>{t("trust.allows")}</p>
      <h3 className={styles.heading}>{t("trust.declared")}</h3>
      {loadError !== null ? (
        <ErrorMessage>{loadError}</ErrorMessage>
      ) : declared === null ? (
        <LoadingState>{t("trust.loading")}</LoadingState>
      ) : (
        <DeclaredList declared={declared} />
      )}
      {isAgain && error === null && terminal === null && <ErrorMessage>{t("trust.still")}</ErrorMessage>}
      {error !== null && <ErrorMessage>{error}</ErrorMessage>}
      {terminal !== null && (
        <p className={styles.text} role="status">
          {t(terminal.isOpened ? "trust.opened" : "trust.notOpened")}
        </p>
      )}
      {command !== null && (
        <CommandBox
          command={command}
          copyLabel={t(copyState === "copied" ? "trust.copied" : copyState === "blocked" ? "trust.copyBlocked" : "trust.copy")}
          onCopy={() => void onCopy(command).then((isDone) => setCopyState(isDone ? "copied" : "blocked"))}
        />
      )}
      <div className={styles.actions}>
        <Button onClick={onCancel} disabled={isPending}>
          {t("trust.cancel")}
        </Button>
        <Button onClick={onOpenTerminal} disabled={isPending || isOpening || loadError !== null}>
          {t("trust.open")}
        </Button>
        {canRetry && (
          <Button onClick={onRetry} disabled={isPending}>
            {t("trust.retry")}
          </Button>
        )}
        <Button variant="primary" onClick={onTrust} disabled={isPending || declared === null}>
          {t(isPending ? "trust.pending" : "trust.confirm")}
        </Button>
      </div>
    </dialog>
  );
}

function DeclaredList({ declared }: { declared: Declared }) {
  return (
    <div className={styles.declared}>
      {isNothingDeclared(declared) && <p className={styles.text}>{t("trust.nothing")}</p>}
      {declaredGroups(declared).map(({ label, items }) => (
        <section key={label}>
          <h4 className={styles.label}>{label}</h4>
          <ul className={styles.items}>
            {items.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
        </section>
      ))}
      {declared.unreadable.map((file) => (
        <p key={file} className={styles.unreadable}>
          {t("trust.unreadable", { file })}
        </p>
      ))}
      <p className={styles.text}>{t("trust.subfolders")}</p>
    </div>
  );
}
