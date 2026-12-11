import { useCallback, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { Field } from "../../../shared/ui/Field.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { Select } from "../../../shared/ui/Select.tsx";
import { TextArea } from "../../../shared/ui/TextArea.tsx";
import { TextInput } from "../../../shared/ui/TextInput.tsx";
import { LifeError, useCreateNoteMutation, useDeleteNoteMutation, useNoteQuery, useNotesQuery, useSaveNoteMutation } from "../data/useLife.ts";
import { Empty, FilingTag, Muted, NoteRow, Section } from "../ui/LifeParts.tsx";
import { ageOf, filingFromKey, filingKey, filingOptions, noteByTitle, notePath, refusalText, toggleTask, type Note } from "../ui/lifeView.ts";
import { NoteMarkdown } from "../ui/NoteMarkdown.tsx";
import { useLifePage } from "./lifePage.ts";
import styles from "./LifePages.module.css";

const TITLE_CODES = new Set(["title_taken", "invalid_title"]);

// `life-note` FR-01 to FR-03: a note of the vault, rendered or edited, the notes citing it and its file.
export function LifeNotePage() {
  const path = useParams().id ?? "";
  const note = useNoteQuery(path);
  if (note.data === undefined) {
    if (note.isError)
      return <Section title={t("life.note.notFoundTitle")}>{note.error instanceof LifeError && note.error.status === 404 ? <Empty>{t("life.note.notFound")}</Empty> : <ErrorMessage>{refusalText(note.error instanceof LifeError ? note.error.code : null, note.error.message)}</ErrorMessage>}</Section>;
    return <LoadingState>{t("life.page.loading")}</LoadingState>;
  }
  // A new note's path gives a new view: no draft carried over.
  return <NoteView key={note.data.path} note={note.data} />;
}

function NoteView({ note }: { note: Note }) {
  const page = useLifePage();
  const { life } = page;
  const navigate = useNavigate();
  const location = useLocation();
  const [isEditing, setEditing] = useState((location.state as { isEditing?: boolean } | null)?.isEditing === true);
  const [title, setTitle] = useState(note.title);
  const [text, setText] = useState(note.text);
  const [isDeleting, setDeleting] = useState(false);
  const notes = useNotesQuery("", true);
  const save = useSaveNoteMutation();
  const create = useCreateNoteMutation();
  const remove = useDeleteNoteMutation();
  const code = save.error instanceof LifeError ? save.error.code : null;
  const saveError = save.error === null ? null : refusalText(code, save.error.message);
  const titleError = code !== null && TITLE_CODES.has(code) ? saveError : null;
  const otherError = titleError === null ? (saveError ?? (create.error === null ? null : refusalText(create.error instanceof LifeError ? create.error.code : null, create.error.message))) : null;

  // Every change of the file goes with the version read (`life` BR-05); a new path (a title, a filing) moves the page.
  const send = (body: Parameters<typeof save.mutate>[0]["body"], after?: () => void) =>
    save.mutate(
      { path: note.path, body },
      {
        onSuccess: (saved) => {
          after?.();
          if (saved.path !== note.path) void navigate(notePath(saved.path), { replace: true });
        },
      },
    );

  const hasNote = useCallback((target: string) => notes.data !== undefined && noteByTitle(notes.data, target) !== null, [notes.data]);
  const onWiki = useCallback(
    (target: string) => {
      const found = notes.data === undefined ? null : noteByTitle(notes.data, target);
      if (found) return void navigate(notePath(found.path));
      // A dangling link creates its note in this note's folder.
      create.mutate({ title: target, filing: null, besidePath: note.path }, { onSuccess: (created) => void navigate(notePath(created.path)) });
    },
    [notes.data, navigate, create, note.path],
  );
  const onToggleTask = useCallback((line: number) => send({ version: note.version, text: toggleTask(note.text, line) }), [note.version, note.text]); // eslint-disable-line react-hooks/exhaustive-deps

  const isBusy = save.isPending || create.isPending || remove.isPending;
  return (
    <>
      <p className={styles.crumb}>{note.filing === null ? t("life.filing.none") : <FilingTag filing={note.filing} places={life} />} ›</p>
      <div className={styles.cols21}>
        <Section title={isEditing ? t("life.note.editing") : note.title}>
          {isEditing ? (
            <>
              <Field label={t("life.noteForm.title")} error={titleError}>
                {(control) => <TextInput {...control} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />}
              </Field>
              <div className={styles.editor}>
                <TextArea rows={18} value={text} aria-label={t("life.note.text")} onChange={(e) => setText(e.target.value)} autoFocus />
              </div>
              <p className={styles.note}>{t("life.note.syntax")}</p>
            </>
          ) : (
            <>
              <p className={styles.path}>
                {note.path} · {t("life.note.modified", { age: ageOf(note.modifiedAt, page.now) })}
              </p>
              <NoteMarkdown text={note.text} hasNote={hasNote} isBusy={isBusy} onWiki={onWiki} onToggleTask={onToggleTask} />
            </>
          )}
          {otherError !== null && <ErrorMessage>{otherError}</ErrorMessage>}
          <div className={styles.actions}>
            {isEditing ? (
              <Button
                variant="primary"
                disabled={isBusy || title.trim() === ""}
                onClick={() => {
                  const body = { version: note.version, ...(title.trim() === note.title ? {} : { title: title.trim() }), ...(text === note.text ? {} : { text }) };
                  if (body.title === undefined && body.text === undefined) return setEditing(false);
                  send(body, () => setEditing(false));
                }}
              >
                {t("life.note.finish")}
              </Button>
            ) : (
              <Button
                disabled={isBusy}
                onClick={() => {
                  save.reset();
                  setTitle(note.title);
                  setText(note.text);
                  setEditing(true);
                }}
              >
                {t("life.note.edit")}
              </Button>
            )}
            <Select aria-label={t("life.filing.label")} value={filingKey(note.filing)} disabled={isBusy || isEditing} onChange={(e) => send({ version: note.version, filing: filingFromKey(e.target.value) })}>
              {filingOptions(life).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
            <span className={styles.grow} />
            <Button variant="danger" disabled={isBusy} onClick={() => setDeleting(true)}>
              {t("life.dialog.delete")}
            </Button>
          </div>
        </Section>
        <div className={styles.stack}>
          <Section
            title={
              <>
                {t("life.note.backlinks")} <Muted>{note.backlinks.length}</Muted>
              </>
            }
          >
            <div className={styles.list}>
              {note.backlinks.length === 0 ? <Empty>{t("life.note.noBacklink")}</Empty> : note.backlinks.map((b) => <NoteRow key={b.path} to={notePath(b.path)} title={b.title} places={life} />)}
            </div>
          </Section>
          <Section title={t("life.note.file")}>
            <div className={styles.actions}>
              <a href={`obsidian://open?path=${encodeURIComponent(note.absolutePath)}`}>{t("life.note.obsidian")}</a>
            </div>
            <p className={styles.note}>{t("life.note.saved")}</p>
          </Section>
        </div>
      </div>
      <ConfirmDialog
        isOpen={isDeleting}
        title={t("life.note.deleteTitle")}
        message={t("life.note.deleteMessage", { title: note.title })}
        confirmLabel={t("life.dialog.delete")}
        cancelLabel={t("life.dialog.cancel")}
        isPending={remove.isPending}
        error={remove.error === null ? null : refusalText(remove.error instanceof LifeError ? remove.error.code : null, remove.error.message)}
        onCancel={() => {
          remove.reset();
          setDeleting(false);
        }}
        onConfirm={() => remove.mutate(note.path, { onSuccess: () => void navigate("/life/notes", { replace: true }) })}
      />
    </>
  );
}
