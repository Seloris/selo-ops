import { useEffect, useRef, useState } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { Field } from "../../../shared/ui/Field.tsx";
import { Segmented } from "../../../shared/ui/Segmented.tsx";
import { Select } from "../../../shared/ui/Select.tsx";
import { launchModelOf, optionOf, pickedOrPreset, presetModelOptions, type LaunchModel, type LaunchModels } from "../../settings/ui/launchModels.ts";
import { TextArea } from "../../../shared/ui/TextArea.tsx";
import { BUG_ANALYSIS_MAX } from "./bugAnalysis.ts";
// The « Note » dialog's recipe (FR-40).
import styles from "./NoteDialog.module.css";

export type FeedbackKind = "bug" | "other";

// sessions-live FR-99: « Faire un retour », a small dialog with the person's choice, « Bug » first, and their text,
// optional for « Bug », required for « Autre »; open while mounted, like « Note » (FR-40). A refused send keeps it and
// its text, its reason under the button. `bugOff`: why « Bug » cannot be sent, null while it can.
export function BugAnalysisDialog({
  isPending,
  error,
  bugOff,
  models,
  onSend,
  onClose,
}: {
  isPending: boolean;
  error: string | null;
  bugOff: string | null;
  // « Autre »'s « Modèle », preset with « Modèle des sessions » (`settings` BR-11); undefined while unread: none sent.
  models: LaunchModels | undefined;
  onSend(kind: FeedbackKind, text: string, model?: LaunchModel): void;
  onClose(): void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [kind, setKind] = useState<FeedbackKind>("bug");
  const [text, setText] = useState("");
  const [model, setModel] = useState<LaunchModel | undefined>(undefined);
  const shownModel = pickedOrPreset(model, models?.sessionModel);
  const isOther = kind === "other";
  const blocked = isOther ? (text.trim() === "" ? t("sessions.bugAnalysis.emptyOther") : null) : bugOff;
  const send = () => {
    if (!isPending && blocked === null) onSend(kind, text.trim(), ...(isOther && shownModel !== undefined ? [shownModel] : []));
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
        <Segmented
          label={t("sessions.bugAnalysis.kind")}
          options={[
            { value: "bug", label: t("sessions.bugAnalysis.kind.bug") },
            { value: "other", label: t("sessions.bugAnalysis.kind.other") },
          ]}
          value={kind}
          onChange={setKind}
        />
        <p className={styles.hint}>{t(isOther ? "sessions.bugAnalysis.hintOther" : "sessions.bugAnalysis.hint")}</p>
        <Field label={t(isOther ? "sessions.bugAnalysis.labelOther" : "sessions.bugAnalysis.label")} error={null}>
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
        {isOther && models !== undefined && shownModel !== undefined && (
          <Field label={t("sessions.bugAnalysis.model")} error={null}>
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
            {t("sessions.bugAnalysis.cancel")}
          </Button>
          <Button type="submit" variant="primary" disabled={isPending || blocked !== null} title={blocked ?? t("sessions.bugAnalysis.shortcut")}>
            {t(isOther ? "sessions.bugAnalysis.sendOther" : "sessions.bugAnalysis.send")}
          </Button>
        </div>
        {/* « Bug » with the monitor off says why at once: a disabled button's title shows only on hover. */}
        {!isOther && bugOff !== null && <p className={styles.hint}>{bugOff}</p>}
        {error !== null && <ErrorMessage>{error}</ErrorMessage>}
      </form>
    </dialog>
  );
}
