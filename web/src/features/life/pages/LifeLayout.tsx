import { useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router";
import { t } from "../../../shared/lib/i18n/index.ts";
import { useNow } from "../../../shared/lib/useNow.ts";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { Toast } from "../../../shared/ui/Toast.tsx";
import {
  LifeError,
  useSaveFavouriteMutation,
  useCheckTodoMutation,
  useCreateNoteMutation,
  useDeleteAreaMutation,
  useDeleteFavouriteMutation,
  useDeleteProjectMutation,
  useDeleteTodoMutation,
  useLifeQuery,
  useSaveAreaMutation,
  useSaveProjectMutation,
  useSaveTodoMutation,
} from "../data/useLife.ts";
import { AreaForm } from "../ui/AreaForm.tsx";
import { FavouriteForm } from "../ui/FavouriteForm.tsx";
import { LifeSide } from "../ui/LifeSide.tsx";
import { notePath, filingOptions, refusalText, type Favourite, type Filing, type LifeArea, type LifeProject, type LifeTodo } from "../ui/lifeView.ts";
import { NoteForm } from "../ui/NoteForm.tsx";
import { ProjectForm } from "../ui/ProjectForm.tsx";
import { TodoForm } from "../ui/TodoForm.tsx";
import type { LifePage } from "./lifePage.ts";
import styles from "./LifeLayout.module.css";

type Window =
  | { kind: "todo"; todo: LifeTodo | null; defaults: { filing: Filing; dueDate: string | null } }
  | { kind: "note"; filing: Filing }
  | { kind: "area"; area: LifeArea | null }
  | { kind: "project"; project: LifeProject | null; areaId: number | null }
  | { kind: "favourite"; filing: Filing; favourite: Favourite | null };

type Confirm = { kind: "area"; area: LifeArea } | { kind: "project"; project: LifeProject };

const NAME_CODES = new Set(["name_taken", "invalid_name", "folder_exists"]);
const TITLE_CODES = new Set(["title_taken", "invalid_title"]);

// A refusal under its field when its code names one, else under the dialog.
function refusalOf(error: Error | null, fieldCodes: ReadonlySet<string>): { field: string | null; other: string | null } {
  if (error === null) return { field: null, other: null };
  const code = error instanceof LifeError ? error.code : null;
  const text = refusalText(code, error.message);
  return code !== null && fieldCodes.has(code) ? { field: text, other: null } : { field: null, other: text };
}

// `app` FR-39: every LifeOS page under its side column; the layout holds the dialogs of `life` FR-02 to FR-05.
export function LifeLayout() {
  const query = useLifeQuery();
  const now = useNow(30_000);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [dialog, setDialog] = useState<Window | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [toast, setToast] = useState<{ id: number; text: string; tone: "done" | "danger" } | null>(null);
  const saveTodo = useSaveTodoMutation();
  const deleteTodo = useDeleteTodoMutation();
  const addTodo = useSaveTodoMutation();
  const checkTodo = useCheckTodoMutation();
  const createNote = useCreateNoteMutation();
  const saveArea = useSaveAreaMutation();
  const deleteArea = useDeleteAreaMutation();
  const saveProject = useSaveProjectMutation();
  const deleteProject = useDeleteProjectMutation();
  const saveFavourite = useSaveFavouriteMutation();
  const deleteFavourite = useDeleteFavouriteMutation();

  if (query.data === undefined)
    return <div className={styles.status}>{query.isError ? <ErrorMessage>{t("life.page.readFailed", { error: query.error.message || t("life.refusal.unknown") })}</ErrorMessage> : <LoadingState>{t("life.page.loading")}</LoadingState>}</div>;
  const life = query.data;
  const options = filingOptions(life);
  const say = (text: string, tone: "done" | "danger" = "done") => setToast({ id: Date.now(), text, tone });
  const failed = (error: Error) => say(refusalText(error instanceof LifeError ? error.code : null, error.message), "danger");
  const open = (next: Window) => {
    for (const m of [saveTodo, deleteTodo, createNote, saveArea, deleteArea, saveProject, deleteProject, saveFavourite, deleteFavourite]) m.reset();
    setDialog(next);
  };
  const close = () => setDialog(null);

  const page: LifePage = {
    life,
    now,
    openTodo: (todo, defaults = { filing: null, dueDate: null }) => open({ kind: "todo", todo, defaults }),
    openNote: (filing) => open({ kind: "note", filing }),
    openArea: (area) => open({ kind: "area", area }),
    openProject: (project, areaId) => open({ kind: "project", project, areaId: areaId ?? null }),
    openFavourite: (filing, favourite) => open({ kind: "favourite", filing: favourite === undefined ? filing : favourite.filing, favourite: favourite ?? null }),
    addTodo: (title, filing, dueDate) => addTodo.mutate({ id: null, body: { title, filing, dueDate, reminderTime: null, repeat: "none" } }, { onError: failed }),
    isAdding: addTodo.isPending,
    check: (todo, isDone) => checkTodo.mutate({ id: todo.id, isDone, fromDueDate: todo.dueDate }, { onError: failed }),
    isChecking: checkTodo.isPending,
    removeFavourite: (favourite) => deleteFavourite.mutate(favourite.id, { onError: failed }),
    say,
  };

  const areaRefusal = refusalOf(saveArea.error ?? deleteArea.error, NAME_CODES);
  const projectRefusal = refusalOf(saveProject.error ?? deleteProject.error, NAME_CODES);
  const noteRefusal = refusalOf(createNote.error, TITLE_CODES);
  const favouriteError = saveFavourite.error ?? deleteFavourite.error;
  const isUrlRefused = favouriteError instanceof LifeError && favouriteError.status === 400;

  return (
    <div className={styles.life}>
      <LifeSide life={life} now={now} onNewArea={() => page.openArea(null)} />
      <main className={styles.main}>
        <Outlet context={page} />
      </main>
      {dialog?.kind === "todo" && (
        <TodoForm
          todo={dialog.todo}
          defaults={dialog.defaults}
          filingOptions={options}
          isPending={saveTodo.isPending || deleteTodo.isPending}
          error={(saveTodo.error ?? deleteTodo.error) === null ? null : refusalText(null, (saveTodo.error ?? deleteTodo.error)?.message ?? "")}
          onSave={(body) => saveTodo.mutate({ id: dialog.todo?.id ?? null, body }, { onSuccess: close })}
          onDelete={dialog.todo === null ? undefined : () => dialog.todo !== null && deleteTodo.mutate(dialog.todo.id, { onSuccess: close })}
          onClose={close}
        />
      )}
      {dialog?.kind === "note" && (
        <NoteForm
          filing={dialog.filing}
          filingOptions={options}
          isPending={createNote.isPending}
          titleError={noteRefusal.field}
          error={noteRefusal.other}
          onCreate={(body) =>
            createNote.mutate(body, {
              // `life` FR-03: the new note opens in edit mode.
              onSuccess: (note) => {
                close();
                void navigate(notePath(note.path), { state: { isEditing: true } });
              },
            })
          }
          onClose={close}
        />
      )}
      {dialog?.kind === "area" && (
        <AreaForm
          area={dialog.area}
          isPending={saveArea.isPending || deleteArea.isPending}
          nameError={areaRefusal.field}
          error={areaRefusal.other}
          onSave={(body) => saveArea.mutate({ id: dialog.area?.id ?? null, body }, { onSuccess: close })}
          onDelete={dialog.area === null ? undefined : () => dialog.area !== null && setConfirm({ kind: "area", area: dialog.area })}
          onClose={close}
        />
      )}
      {dialog?.kind === "project" && (
        <ProjectForm
          project={dialog.project}
          areaId={dialog.areaId}
          areas={life.areas}
          isPending={saveProject.isPending || deleteProject.isPending}
          nameError={projectRefusal.field}
          error={projectRefusal.other}
          onSave={(body) => saveProject.mutate({ id: dialog.project?.id ?? null, body }, { onSuccess: close })}
          onDelete={dialog.project === null ? undefined : () => dialog.project !== null && setConfirm({ kind: "project", project: dialog.project })}
          onClose={close}
        />
      )}
      {dialog?.kind === "favourite" && (
        <FavouriteForm
          favourite={dialog.favourite}
          isPending={saveFavourite.isPending || deleteFavourite.isPending}
          urlError={isUrlRefused ? t("life.favouriteForm.urlInvalid") : null}
          error={favouriteError === null || isUrlRefused ? null : refusalText(null, favouriteError.message)}
          onSave={(body) => saveFavourite.mutate({ id: dialog.favourite?.id ?? null, body: { ...body, filing: dialog.filing } }, { onSuccess: close })}
          onDelete={dialog.favourite === null ? undefined : () => dialog.favourite !== null && deleteFavourite.mutate(dialog.favourite.id, { onSuccess: close })}
          onClose={close}
        />
      )}
      {/* `life` FR-04: a deletion names what goes with it (`life` BR-01). */}
      <ConfirmDialog
        isOpen={confirm !== null}
        title={confirm?.kind === "project" ? t("life.confirm.projectTitle") : t("life.confirm.areaTitle")}
        message={
          confirm === null
            ? ""
            : confirm.kind === "area"
              ? t("life.confirm.area", { name: confirm.area.name })
              : t("life.confirm.project", { name: confirm.project.name })
        }
        confirmLabel={t("life.dialog.delete")}
        cancelLabel={t("life.dialog.cancel")}
        isPending={deleteArea.isPending || deleteProject.isPending}
        error={confirm?.kind === "area" ? areaRefusal.other : confirm?.kind === "project" ? projectRefusal.other : null}
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          if (confirm === null) return;
          const done = (to: string) => () => {
            setConfirm(null);
            close();
            if (pathname !== to) void navigate(to);
          };
          if (confirm.kind === "area") deleteArea.mutate(confirm.area.id, { onSuccess: done(pathname === `/life/areas/${confirm.area.id}` ? "/life" : pathname) });
          else deleteProject.mutate(confirm.project.id, { onSuccess: done(pathname === `/life/projects/${confirm.project.id}` ? `/life/areas/${confirm.project.areaId}` : pathname) });
        }}
      />
      {toast !== null && (
        <Toast key={toast.id} title={toast.text} tone={toast.tone} duration={4_000} closeLabel={t("app.toast.close")} onClose={() => setToast(null)} />
      )}
    </div>
  );
}
