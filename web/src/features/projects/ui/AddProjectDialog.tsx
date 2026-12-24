import { useEffect, useRef, useState } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Field } from "../../../shared/ui/Field.tsx";
import { Segmented } from "../../../shared/ui/Segmented.tsx";
import { TextInput } from "../../../shared/ui/TextInput.tsx";
import { addBlockOf, folderKindText, modesOf, needsSession, shownModeOf, type AddKind, type AddMode, type FolderKind } from "./addProject.ts";
import { MissingPrerequisites } from "./MissingPrerequisites.tsx";
import { missingOf, prerequisiteBlockOf, type AddPrerequisites } from "./prerequisites.ts";
import styles from "./AddProjectDialog.module.css";

// The path is read once the person stops typing.
const CHECK_DELAY_MS = 400;

export interface FolderRead {
  // The path read, null for none.
  path: string | null;
  // undefined while unread, or refused.
  kind: FolderKind | undefined;
  isChecking: boolean;
  // The check's refusal, in the page's words.
  error: string | null;
}

// projects FR-28, FR-29: « Ajouter un projet », « Nouveau projet » or « Dossier existant », its folder, and for an
// existing one what it is and « Mode ». Open while mounted; a refused or failed add keeps it and its text, its reason
// under the field.
export function AddProjectDialog({
  folder,
  isPending,
  isHidden,
  error,
  onCheck,
  onEdit,
  onAdd,
  onClose,
  prerequisites,
}: {
  // What the folder typed is, for « Dossier existant ».
  folder: FolderRead;
  isPending: boolean;
  // « Faire confiance à ce dossier ? » (app FR-47) shows in its place, its text kept.
  isHidden: boolean;
  // The add's refusal or failure, in the page's words.
  error: string | null;
  // The path to read, null for none (« Nouveau projet », or an empty field).
  onCheck(path: string | null): void;
  // The form changed: an earlier refusal no longer holds.
  onEdit(): void;
  onAdd(body: { path: string; kind: AddKind; mode: AddMode }): void;
  onClose(): void;
  // What an add needs on this machine (projects FR-42).
  prerequisites: AddPrerequisites;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [kind, setKind] = useState<AddKind>("new");
  const [path, setPath] = useState("");
  const [chosenMode, setChosenMode] = useState<AddMode>("attached");
  const isExisting = kind === "existing";
  // What was read of another path than the one typed is not this folder's.
  const isRead = isExisting && folder.path === path.trim();
  const folderKind = isRead ? folder.kind : undefined;
  // `project` BR-31: a new project is attached.
  const mode = isExisting ? shownModeOf(folderKind, chosenMode) : "attached";
  const trimmed = path.trim();
  // A rescan starts no session: the CLI mode, off or unread, never holds it.
  const cli = needsSession(kind, folderKind, mode) ? prerequisites.cli : null;
  const missing = missingOf(cli, prerequisites.data);
  // What was read for another folder than the one typed is still being read for this one.
  const isReading = prerequisites.isReading || cli === "reading" || (isExisting && folder.path !== trimmed);
  const hasFailed = prerequisites.hasFailed || cli === "failed";
  const blocked = addBlockOf(path, prerequisiteBlockOf(missing, { isReading, hasFailed }));

  useEffect(() => {
    const dialog = ref.current;
    // Guarded: StrictMode runs effects twice, and showModal() throws on an open dialog.
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  useEffect(() => {
    if (!isExisting || trimmed === "") return onCheck(null);
    const timer = setTimeout(() => onCheck(trimmed), CHECK_DELAY_MS);
    return () => clearTimeout(timer);
  }, [isExisting, trimmed, onCheck]);

  // Frozen while the add runs: an edit would reset its outcome, lose its toast and let a second add start.
  const edit = (change: () => void) => {
    if (isPending) return;
    change();
    onEdit();
  };
  const send = () => {
    if (!isPending && blocked === null) onAdd({ path: trimmed, kind, mode });
  };
  const fieldError = error ?? (isRead ? folder.error : null);
  const folderLine = !isExisting || trimmed === "" || fieldError !== null ? null : !isRead || folder.isChecking ? t("projects.add.checking") : folderKind !== undefined ? folderKindText(folderKind) : null;

  return (
    <dialog
      ref={ref}
      className={isHidden ? `${styles.dialog} ${styles.hidden}` : styles.dialog}
      aria-labelledby="add-project-title"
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
          send();
        }}
      >
        <h2 id="add-project-title">{t("projects.add.title")}</h2>
        {(missing.length > 0 || hasFailed) && <MissingPrerequisites missing={missing} prerequisites={{ ...prerequisites, hasFailed }} />}
        <Segmented
          label={t("projects.add.kindLabel")}
          value={kind}
          onChange={(next) => edit(() => setKind(next))}
          options={[
            { value: "new", label: t("projects.add.new") },
            { value: "existing", label: t("projects.add.existing") },
          ]}
        />
        {!isExisting && <p className={styles.hint}>{t("projects.add.newHint")}</p>}
        <Field label={t("projects.add.path")} error={fieldError}>
          {(control) => (
            <TextInput
              {...control}
              value={path}
              placeholder={t("projects.add.pathPlaceholder")}
              spellCheck={false}
              autoComplete="off"
              autoFocus
              readOnly={isPending}
              onChange={(event) => edit(() => setPath(event.target.value))}
            />
          )}
        </Field>
        {folderLine !== null && (
          <p className={styles.folder} role="status">
            {folderLine}
          </p>
        )}
        {isExisting && (
          <div className={styles.mode}>
            <span className={styles.label}>{t("projects.add.mode")}</span>
            <Segmented
              label={t("projects.add.mode")}
              value={mode}
              onChange={(next) => edit(() => setChosenMode(next))}
              options={modesOf(folderKind).map((m) => ({ value: m, label: t(`projects.add.${m}`) }))}
            />
            <p className={styles.hint}>{t(mode === "attached" ? "projects.add.attachedHint" : "projects.add.detachedHint")}</p>
          </div>
        )}
        <div className={styles.actions}>
          <Button variant="quiet" disabled={isPending} onClick={onClose}>
            {t("projects.add.cancel")}
          </Button>
          <Button type="submit" variant="primary" disabled={isPending || blocked !== null} title={blocked ?? undefined}>
            {t("projects.add.submit")}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
