import { useEffect, useRef, useState } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Card } from "../../../shared/ui/Card.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { Field } from "../../../shared/ui/Field.tsx";
import { Select } from "../../../shared/ui/Select.tsx";
import { launchModelOf, optionOf, pickedOrPreset, presetModelOptions, type LaunchModel, type LaunchModels } from "../../settings/ui/launchModels.ts";
import { TextArea } from "../../../shared/ui/TextArea.tsx";
import { FEEDBACK_MAX } from "./feedback.ts";
// The « Note » dialog's recipe (FR-40).
import styles from "./NoteDialog.module.css";

export type FeedbackKind = "bug" | "other";

// sessions-live FR-99: « Faire un retour de bug », the session joined and the person's text, required; FR-147: « Faire un
// autre retour », the person's text, required, and « Modèle ». Open while mounted, like « Note » (FR-40). A refused send
// keeps it and its text, its reason under the button.
export function FeedbackDialog({
  kind,
  project,
  sessionTitle,
  isPending,
  error,
  models,
  onSend,
  onClose,
}: {
  kind: FeedbackKind;
  // « bug »: the project whose board gets the ticket, and the session joined.
  project: string;
  sessionTitle: string;
  isPending: boolean;
  error: string | null;
  // « other »'s « Modèle », preset with « Modèle des sessions » (`settings` BR-11); undefined while unread: none sent.
  models: LaunchModels | undefined;
  onSend(text: string, model?: LaunchModel): void;
  onClose(): void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState("");
  const [model, setModel] = useState<LaunchModel | undefined>(undefined);
  const shownModel = pickedOrPreset(model, models?.sessionModel);
  const isOther = kind === "other";
  const blocked = text.trim() === "" ? t(`sessions.feedback.${kind}.empty`) : null;
  const send = () => {
    if (!isPending && blocked === null) onSend(text.trim(), ...(isOther && shownModel !== undefined ? [shownModel] : []));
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
      aria-labelledby="feedback-dialog-title"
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
        <h2 id="feedback-dialog-title">{t(`sessions.feedback.${kind}.title`)}</h2>
        <p className={styles.hint}>{isOther ? t("sessions.feedback.other.hint") : t("sessions.feedback.bug.hint", { project })}</p>
        {!isOther && <Card>{t("sessions.feedback.bug.attached", { title: sessionTitle })}</Card>}
        <Field label={t(`sessions.feedback.${kind}.label`)} error={null}>
          {(control) => (
            <TextArea
              {...control}
              rows={4}
              value={text}
              maxLength={FEEDBACK_MAX}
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
        <span className={styles.count}>{t("sessions.feedback.count", { count: text.length, max: FEEDBACK_MAX })}</span>
        {isOther && models !== undefined && shownModel !== undefined && (
          <Field label={t("sessions.feedback.model")} error={null}>
            {(control) => (
              <Select {...control} value={optionOf(shownModel)} disabled={isPending} onChange={(event) => setModel(launchModelOf(event.target.value))}>
                {presetModelOptions(models.claudeCodeModel, models.sessionModel).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        <div className={styles.actions}>
          <Button variant="quiet" disabled={isPending} onClick={onClose}>
            {t("sessions.feedback.cancel")}
          </Button>
          <Button type="submit" variant="primary" disabled={isPending || blocked !== null} title={blocked ?? t("sessions.feedback.shortcut")}>
            {t(`sessions.feedback.${kind}.send`)}
          </Button>
        </div>
        {error !== null && <ErrorMessage>{error}</ErrorMessage>}
      </form>
    </dialog>
  );
}
