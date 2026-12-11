import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog.tsx";
import { Segmented } from "../../../shared/ui/Segmented.tsx";
import { useClearDoneMutation } from "../data/useLife.ts";
import { Empty, Group, Muted, QuickAdd, Section, TodoRow } from "../ui/LifeParts.tsx";
import { dueGroups, filingGroups, isOpen, refusalText, type LifeTodo } from "../ui/lifeView.ts";
import { useLifePage } from "./lifePage.ts";
import styles from "./LifePages.module.css";

type Mode = "due" | "filing";

// `life-todo` FR-01, FR-02: every to-do by due date or by filing, « Faites » under them, `?todo={id}` opening one.
export function LifeTodoPage() {
  const page = useLifePage();
  const { life } = page;
  const [mode, setMode] = useState<Mode>("due");
  const [isClearing, setClearing] = useState(false);
  const clearDone = useClearDoneMutation();
  const [params, setParams] = useSearchParams();
  const asked = params.get("todo");

  // FR-02: the address opens that to-do's window once, then leaves the address.
  useEffect(() => {
    if (asked === null) return;
    const todo = life.todos.find((x) => String(x.id) === asked);
    if (todo) page.openTodo(todo);
    else page.say(t("life.todo.notFound"), "danger");
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        next.delete("todo");
        return next;
      },
      { replace: true },
    );
    // Only a new address asks again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked]);

  const open = life.todos.filter(isOpen);
  const done = life.todos.filter((x) => !isOpen(x));
  const row = (todo: LifeTodo, isFilingShown = true) => (
    <TodoRow key={todo.id} todo={todo} places={life} today={life.today} isFilingShown={isFilingShown} isChecking={page.isChecking} onCheck={(isDone) => page.check(todo, isDone)} onOpen={() => page.openTodo(todo)} />
  );
  return (
    <Section
      title={
        <>
          {t("life.todo.title")} <Muted>{t("life.todo.openCount", { count: open.length })}</Muted>
        </>
      }
      end={
        <Segmented<Mode>
          label={t("life.todo.modeLabel")}
          value={mode}
          options={[
            { value: "due", label: t("life.todo.byDue") },
            { value: "filing", label: t("life.todo.byFiling") },
          ]}
          onChange={setMode}
        />
      }
    >
      <QuickAdd isPending={page.isAdding} onAdd={(title) => page.addTodo(title, null, null)} onNew={() => page.openTodo(null)} />
      {open.length === 0 && <Empty>{t("life.todo.none")}</Empty>}
      {mode === "due"
        ? dueGroups(open, life.today).map((g) => (
            <div key={g.group} className={styles.list}>
              <Group>{t(`life.group.${g.group}` as MessageKey)}</Group>
              {g.todos.map((todo) => row(todo))}
            </div>
          ))
        : filingGroups(open, life).map((g) => (
            <div key={g.label} className={styles.list}>
              <Group>{g.label}</Group>
              {g.todos.map((todo) => row(todo, false))}
            </div>
          ))}
      {done.length > 0 && (
        <div className={styles.list}>
          <Group>{t("life.todo.doneCount", { count: done.length })}</Group>
          {done.map((todo) => row(todo))}
          <div className={styles.actions}>
            <Button size="sm" onClick={() => setClearing(true)}>
              {t("life.todo.clear")}
            </Button>
          </div>
        </div>
      )}
      <ConfirmDialog
        isOpen={isClearing}
        title={t("life.todo.clearTitle")}
        message={t("life.todo.clearMessage", { count: done.length })}
        confirmLabel={t("life.todo.clear")}
        cancelLabel={t("life.dialog.cancel")}
        isPending={clearDone.isPending}
        error={clearDone.error === null ? null : refusalText(null, clearDone.error.message)}
        onCancel={() => {
          clearDone.reset();
          setClearing(false);
        }}
        onConfirm={() => clearDone.mutate(undefined, { onSuccess: () => setClearing(false) })}
      />
    </Section>
  );
}
