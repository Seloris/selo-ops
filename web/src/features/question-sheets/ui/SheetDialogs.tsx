import { useEffect, useRef, useState, type ReactNode } from "react";
import { dayTime } from "../../../shared/lib/dayTime.ts";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Checkbox } from "../../../shared/ui/Checkbox.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { SendIcon } from "../../../shared/ui/icons.tsx";
import { answerText, picksOf, statusText, type SheetPoint } from "./sheetView.ts";
import styles from "./SheetDialogs.module.css";

// A native dialog, open while mounted; Échap closes it unless an action runs.
function Dialog({ title, isPending, onClose, children }: { title: string; isPending: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    // Guarded: StrictMode runs effects twice, and showModal() throws on an open dialog.
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        if (!isPending) onClose();
      }}
      onClose={onClose}
    >
      <h2>{title}</h2>
      {children}
    </dialog>
  );
}

// sessions-live FR-173: « Part maintenant » checked, « Déjà envoyés » unchecked with their time, « Reste ouvert »;
// « Voir le message » shows exactly what goes.
export function SendDialog({
  title,
  points,
  now,
  isQueue,
  isPending,
  error,
  preview,
  onPreview,
  onSend,
  onClose,
}: {
  title: string;
  points: SheetPoint[];
  now: number;
  isQueue: boolean;
  isPending: boolean;
  error: string | null;
  preview: { text: string | null; isPending: boolean; error: string | null };
  onPreview: (numbers: string[]) => void;
  onSend: (numbers: string[]) => void;
  onClose: () => void;
}) {
  const [picks] = useState(() => picksOf(points));
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set(picks.now.map((p) => p.number)));
  const [isPreviewShown, setPreviewShown] = useState(false);
  const numbers = points.filter((p) => picked.has(p.number)).map((p) => p.number);
  const toggle = (number: string) => {
    const next = new Set(picked);
    if (!next.delete(number)) next.add(number);
    setPicked(next);
    setPreviewShown(false);
  };
  const line = (p: SheetPoint, tag: string | null) => (
    <label key={p.number} className={styles.pick}>
      <Checkbox checked={picked.has(p.number)} aria-label={t("questionSheets.sendDialog.pick", { number: p.number })} onChange={() => toggle(p.number)} />
      <span className={styles.num}>{p.number}</span>
      <span className={styles.sub}>
        {p.title}
        {p.text !== "" && <small>{answerText(p)}</small>}
      </span>
      {tag !== null && <span className={styles.tag}>{tag}</span>}
      <span className={styles.status}>{statusText(p)}</span>
    </label>
  );
  return (
    <Dialog title={title} isPending={isPending} onClose={onClose}>
      {picks.now.length > 0 && (
        <>
          <h3 className={styles.group}>
            {t("questionSheets.sendDialog.now")}
            <span className={styles.count}>{picks.now.length}</span>
          </h3>
          {picks.now.map((p) => line(p, p.send?.state === "changed" ? t("questionSheets.send.changedShort") : null))}
        </>
      )}
      {picks.sent.length > 0 && (
        <>
          <h3 className={styles.group}>
            {t("questionSheets.sendDialog.sent")}
            <span className={styles.count}>{picks.sent.length}</span>
          </h3>
          {picks.sent.map((p) =>
            line(p, p.send?.state === "queued" ? t("questionSheets.send.queued") : p.send?.at ? t("questionSheets.send.sentAt", { time: dayTime(p.send.at, now).time }) : t("questionSheets.send.sent")),
          )}
        </>
      )}
      {picks.open.length > 0 && (
        <>
          <h3 className={styles.group}>
            {t("questionSheets.sendDialog.open")}
            <span className={styles.count}>{picks.open.length}</span>
          </h3>
          <ul className={styles.open}>
            {picks.open.map((p) => (
              <li key={p.number}>
                <span className={styles.num}>{p.number}</span>
                <span className={styles.sub}>{p.title}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <span>
        <button
          type="button"
          className={styles.link}
          disabled={numbers.length === 0 || preview.isPending}
          onClick={() => {
            if (!isPreviewShown) onPreview(numbers);
            setPreviewShown(!isPreviewShown);
          }}
        >
          {t(isPreviewShown ? "questionSheets.sendDialog.previewHide" : "questionSheets.sendDialog.preview")}
        </button>
      </span>
      {isPreviewShown && preview.error !== null && <ErrorMessage>{preview.error}</ErrorMessage>}
      {isPreviewShown && preview.text !== null && <pre className={styles.raw}>{preview.text}</pre>}
      {error !== null && <ErrorMessage>{error}</ErrorMessage>}
      <div className={styles.actions}>
        <Button variant="ghost" disabled={isPending} onClick={onClose}>
          {t("questionSheets.sendDialog.cancel")}
        </Button>
        <Button variant="primary" disabled={isPending || numbers.length === 0} onClick={() => onSend(numbers)}>
          <SendIcon />
          {isQueue ? t("questionSheets.sendDialog.queue") : tn("questionSheets.sendDialog.submit", numbers.length)}
        </Button>
      </div>
    </Dialog>
  );
}

// sessions-live FR-174: « Clore la fiche ? » with what is left; « Envoyer et clore » greyed with `sendBlock`.
export function CloseDialog({
  left,
  sendBlock,
  isPending,
  error,
  onClose,
  onCancel,
}: {
  left: { unsent: number; open: number; discussions: number };
  sendBlock: string | null;
  isPending: boolean;
  error: string | null;
  onClose: (isSending: boolean) => void;
  onCancel: () => void;
}) {
  return (
    <Dialog title={t("questionSheets.closeDialog.title")} isPending={isPending} onClose={onCancel}>
      <p>{t("questionSheets.closeDialog.left")}</p>
      <ul className={styles.left}>
        {left.unsent > 0 && <li>{tn("questionSheets.closeDialog.unsent", left.unsent)}</li>}
        {left.open > 0 && <li>{tn("questionSheets.closeDialog.open", left.open)}</li>}
        {left.discussions > 0 && <li>{tn("questionSheets.closeDialog.discussions", left.discussions)}</li>}
      </ul>
      {error !== null && <ErrorMessage>{error}</ErrorMessage>}
      <div className={styles.actions}>
        <Button variant="ghost" disabled={isPending} onClick={onCancel}>
          {t("questionSheets.closeDialog.cancel")}
        </Button>
        <Button disabled={isPending} onClick={() => onClose(false)}>
          {t("questionSheets.closeDialog.withoutSend")}
        </Button>
        <Button variant="primary" disabled={isPending || sendBlock !== null} title={sendBlock ?? undefined} onClick={() => onClose(true)}>
          <SendIcon />
          {t("questionSheets.closeDialog.sendClose")}
        </Button>
      </div>
    </Dialog>
  );
}
