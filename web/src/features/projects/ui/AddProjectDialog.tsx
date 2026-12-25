import { useEffect, useRef, useState, type ComponentProps } from "react";
import { pickFolder } from "../../../shared/lib/desktopInvoke.ts";
import { t } from "../../../shared/lib/i18n/index.ts";
import { useFocusReturn } from "../../../shared/lib/useFocusReturn.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Field } from "../../../shared/ui/Field.tsx";
import { Segmented } from "../../../shared/ui/Segmented.tsx";
import { TextInput } from "../../../shared/ui/TextInput.tsx";
import { addBlockOf, folderKindText, modesOf, nameRefusalOf, needsSession, newFolderBlockOf, newFolderErrorOf, newFolderOf, shownModeOf, type AddKind, type AddMode, type FolderKind } from "./addProject.ts";
import { MissingPrerequisites } from "./MissingPrerequisites.tsx";
import { missingOf, prerequisiteBlockOf, type AddPrerequisites } from "./prerequisites.ts";
import styles from "./AddProjectDialog.module.css";
import { FolderBrowser } from "./FolderBrowser.tsx";

// The path is read once the person stops typing.
const CHECK_DELAY_MS = 400;

export interface FolderRead {
  // The path read, null for none.
  path: string | null;
  // undefined while unread, or refused.
  kind: FolderKind | undefined;
  // It lies in a git repository, or would once created.
  isInRepo: boolean;
  isChecking: boolean;
  // The check's refusal, in the page's words.
  error: string | null;
}

// projects FR-44: the list of folders of « Parcourir… », where the system's own picker is missing.
export interface FolderBrowsing {
  isOpen: boolean;
  list: ComponentProps<typeof FolderBrowser>["list"];
  isReading: boolean;
  // In the page's words.
  error: string | null;
  // The list opened at a folder, empty for the one proposed.
  start(path: string): void;
  go(path: string): void;
  close(): void;
}

// projects FR-28, FR-29: « Ajouter un projet », « Nouveau projet » with its name and parent folder, or « Dossier existant »
// with its folder, what it is and « Mode ». Open while mounted; a refused or failed add keeps it and its text, its reason
// under the field.
export function AddProjectDialog({
  folder,
  proposedParent,
  browsing,
  isPending,
  isHidden,
  error,
  onCheck,
  onEdit,
  onAdd,
  onClose,
  prerequisites,
}: {
  // What the folder typed is, or the one a new project would get.
  folder: FolderRead;
  // `project` BR-74: « Dossier parent » until the person changes it; undefined while unread.
  proposedParent: string | undefined;
  browsing: FolderBrowsing;
  isPending: boolean;
  // « Faire confiance à ce dossier ? » (app FR-47) shows in its place, its text kept.
  isHidden: boolean;
  // The add's refusal or failure, in the page's words.
  error: string | null;
  // The path to read, null for none (a field empty, or a name refused).
  onCheck(path: string | null): void;
  // The form changed: an earlier refusal no longer holds.
  onEdit(): void;
  onAdd(body: { path: string; kind: AddKind; mode: AddMode }): void;
  onClose(): void;
  // What an add needs on this machine (projects FR-42).
  prerequisites: AddPrerequisites;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const keepOpener = useFocusReturn();
  const [kind, setKind] = useState<AddKind>("new");
  const [name, setName] = useState("");
  // null until the person changes it.
  const [typedParent, setTypedParent] = useState<string | null>(null);
  const [path, setPath] = useState("");
  const [isPicking, setPicking] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const browseRef = useRef<HTMLButtonElement>(null);
  const [chosenMode, setChosenMode] = useState<AddMode>("attached");
  const isExisting = kind === "existing";
  const parent = typedParent ?? proposedParent ?? "";
  // The folder to add, empty while the fields give none.
  const target = isExisting ? path.trim() : newFolderOf(name, parent);
  // What was read of another path than this one is not this folder's.
  const isRead = target !== "" && folder.path === target;
  const folderKind = isRead ? folder.kind : undefined;
  // `project` BR-31: a new project is attached.
  const mode = isExisting ? shownModeOf(folderKind, chosenMode) : "attached";
  // A rescan starts no session: the CLI mode, off or unread, never holds it.
  const cli = needsSession(kind, folderKind, mode) ? prerequisites.cli : null;
  const missing = missingOf(cli, prerequisites.data);
  // What was read for another folder than the one typed is still being read for this one.
  const isReading = prerequisites.isReading || cli === "reading" || folder.path !== target;
  const hasFailed = prerequisites.hasFailed || cli === "failed";
  const blocked = (isExisting ? null : newFolderBlockOf(name, parent)) ?? addBlockOf(target, prerequisiteBlockOf(missing, { isReading, hasFailed }));

  useEffect(() => {
    const dialog = ref.current;
    // Guarded: StrictMode runs effects twice, and showModal() throws on an open dialog.
    if (dialog && !dialog.open) {
      keepOpener();
      dialog.showModal();
    }
    nameRef.current?.focus();
  }, [keepOpener]);

  // The list closed gives the focus back to the « Parcourir… » that opened it.
  const isBrowsing = browsing.isOpen;
  useEffect(() => {
    if (isBrowsing) return () => browseRef.current?.focus();
  }, [isBrowsing]);

  useEffect(() => {
    if (target === "") return onCheck(null);
    const timer = setTimeout(() => onCheck(target), CHECK_DELAY_MS);
    return () => clearTimeout(timer);
  }, [target, onCheck]);

  // Frozen while the add runs: an edit would reset its outcome, lose its guide and let a second add start.
  const edit = (change: () => void) => {
    if (isPending) return;
    change();
    onEdit();
  };
  const send = () => {
    if (!isPending && blocked === null) onAdd({ path: target, kind, mode });
  };
  const fill = (chosen: string) => edit(() => (isExisting ? setPath(chosen) : setTypedParent(chosen)));
  // projects FR-44: the desktop app's picker, else the list of folders in the window.
  const browse = async () => {
    const start = (isExisting ? path : parent).trim();
    setPicking(true);
    const chosen = await pickFolder(start || (proposedParent ?? ""));
    setPicking(false);
    // Closed meanwhile: nothing to fill, nor to list.
    if (!ref.current?.open) return;
    if (chosen === undefined) browsing.start(start);
    else if (chosen !== null) fill(chosen);
  };
  const fieldError = error ?? (isRead ? folder.error : null);
  // A folder that cannot be a new project's, said once it is read.
  const newError = !isExisting && folderKind !== undefined ? newFolderErrorOf({ kind: folderKind, isInRepo: folder.isInRepo }) : null;
  const nameError = nameRefusalOf(name) ?? (newError?.field === "name" ? newError.text : null);
  const parentError = fieldError ?? (newError?.field === "parent" ? newError.text : null);
  const folderLine =
    target === "" || fieldError !== null || newError !== null
      ? null
      : !isRead || folder.isChecking
        ? t("projects.add.checking")
        : folderKind === undefined
          ? null
          : isExisting
            ? folderKindText(folderKind)
            : t("projects.add.willCreate", { path: target });
  const browseButton = (field: string) => (
    <Button ref={browseRef} aria-label={t("projects.add.browseLabel", { field })} disabled={isPending || isPicking} onClick={() => void browse()}>
      {t("projects.add.browse")}
    </Button>
  );

  return (
    <dialog
      ref={ref}
      className={isHidden ? `${styles.dialog} ${styles.hidden}` : styles.dialog}
      aria-labelledby="add-project-title"
      onCancel={(event) => {
        event.preventDefault();
        if (isBrowsing) browsing.close();
        else if (!isPending) onClose();
      }}
      onClose={onClose}
    >
      {isBrowsing ? (
        <FolderBrowser
          titleId="add-project-title"
          list={browsing.list}
          isReading={browsing.isReading}
          error={browsing.error}
          onGo={browsing.go}
          onChoose={(chosen) => {
            fill(chosen);
            browsing.close();
          }}
          onCancel={browsing.close}
        />
      ) : (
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
          {isExisting ? (
            <Field label={t("projects.add.path")} error={fieldError}>
              {(control) => (
                <div className={styles.picker}>
                  <TextInput
                    {...control}
                    value={path}
                    placeholder={t("projects.add.pathPlaceholder")}
                    spellCheck={false}
                    autoComplete="off"
                    readOnly={isPending}
                    onChange={(event) => edit(() => setPath(event.target.value))}
                  />
                  {browseButton(t("projects.add.path"))}
                </div>
              )}
            </Field>
          ) : (
            <>
              <p className={styles.hint}>{t("projects.add.newHint")}</p>
              <Field label={t("projects.add.name")} error={nameError}>
                {(control) => (
                  <TextInput
                    {...control}
                    ref={nameRef}
                    value={name}
                    placeholder={t("projects.add.namePlaceholder")}
                    spellCheck={false}
                    autoComplete="off"
                    readOnly={isPending}
                    onChange={(event) => edit(() => setName(event.target.value))}
                  />
                )}
              </Field>
              <Field label={t("projects.add.parent")} error={parentError}>
                {(control) => (
                  <div className={styles.picker}>
                    <TextInput
                      {...control}
                      value={parent}
                      placeholder={t("projects.add.parentPlaceholder")}
                      spellCheck={false}
                      autoComplete="off"
                      readOnly={isPending}
                      onChange={(event) => edit(() => setTypedParent(event.target.value))}
                    />
                    {browseButton(t("projects.add.parent"))}
                  </div>
                )}
              </Field>
            </>
          )}
          {folderLine !== null && (
            <p className={`${styles.folder} ${styles.preview}`} role="status">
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
      )}
    </dialog>
  );
}
