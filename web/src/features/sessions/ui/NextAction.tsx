import { useEffect, useRef, useState } from "react";
import { copyText } from "../../../shared/lib/clipboard.ts";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { CheckIcon, PromptIcon, TerminalIcon } from "../../../shared/ui/icons.tsx";
import type { Session } from "../data/sessionView.ts";
import { nextCommand } from "./sessionText.ts";
import styles from "./NextAction.module.css";

// sessions-live FR-21: the row's « Action suivante » button copies the command as soon as the pointer rests on it;
// its card shows the command and whether it is copied; a click copies it, or opens the start's confirmation (FR-66)
// when `onStart` is given. A row without one keeps the slot, so the columns stay aligned.
export function NextButton({ session, onCopy, onStart }: { session: Session; onCopy: (session: Session) => void; onStart?: (session: Session) => void }) {
  const [isCopied, setIsCopied] = useState(false);
  const timer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const command = nextCommand(session);
  if (!command) return <span className={styles.slot} aria-hidden="true" />;
  const icon = isCopied ? <CheckIcon /> : <PromptIcon />;
  return (
    <span className={`${styles.slot} ${isCopied ? styles.copied : ""}`}>
      <IconButton
        label={t("sessions.actions.next")}
        tooltip={
          <span className={styles.tip}>
            <span className={styles.tipTitle}>
              {icon}
              {isCopied ? t("sessions.toast.nextCopied") : t("sessions.actions.next")}
            </span>
            <code className={styles.command}>{command}</code>
          </span>
        }
        onMouseEnter={(e) => {
          const button = e.currentTarget;
          // The pointer must rest a moment: sliding down the list does not copy every row it crosses.
          timer.current = window.setTimeout(() => {
            void copyText(command).then((isDone) => setIsCopied(isDone && button.matches(":hover")));
          }, 300);
        }}
        onMouseLeave={() => {
          window.clearTimeout(timer.current);
          setIsCopied(false);
        }}
        onClick={() => (onStart ?? onCopy)(session)}
      >
        {icon}
      </IconButton>
    </span>
  );
}

// sessions-live FR-66: « Lancer » beside « Copier » on an « Action suivante », in the card and the detail.
export function StartNextButton({ onClick }: { onClick: () => void }) {
  return (
    <Button size="sm" onClick={onClick}>
      <TerminalIcon />
      {t("sessions.actions.start")}
    </Button>
  );
}

// sessions-live FR-66: what the confirmation starts, where and in which permission mode.
export function NextStartFacts({ folder, command, isAutoMode }: { folder: string; command: string; isAutoMode: boolean }) {
  return (
    <dl className={styles.facts}>
      <dt>{t("sessions.recap.command")}</dt>
      <dd className={styles.mono}>{command}</dd>
      <dt>{t("sessions.recap.folder")}</dt>
      <dd className={styles.mono}>{folder}</dd>
      <dt>{t("sessions.nextStart.mode")}</dt>
      <dd>{t(isAutoMode ? "sessions.recap.autoMode" : "sessions.nextStart.usualMode")}</dd>
    </dl>
  );
}
