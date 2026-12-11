import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Empty, Favourites, Muted, NoteRow, QuickAdd, Section, TodoRow } from "../ui/LifeParts.tsx";
import { ageOf, notePath, sameFiling, type Filing, type NoteSummary } from "../ui/lifeView.ts";
import type { LifePage } from "./lifePage.ts";
import styles from "./LifePages.module.css";

// `life-area` FR-01, `life-project` FR-01: the to-dos filed here, open first then checked, with the quick field.
export function FiledTodos({ page, filing, title, end }: { page: LifePage; filing: Filing; title: string; end?: string }) {
  const { life } = page;
  const todos = life.todos.filter((todo) => sameFiling(todo.filing, filing));
  const sorted = [...todos.filter((x) => x.doneOn === null), ...todos.filter((x) => x.doneOn !== null)];
  return (
    <Section title={title} end={end === undefined ? undefined : <Muted>{end}</Muted>}>
      <div className={styles.list}>
        {sorted.map((todo) => (
          <TodoRow key={todo.id} todo={todo} places={life} today={life.today} isFilingShown={false} isChecking={page.isChecking} onCheck={(isDone) => page.check(todo, isDone)} onOpen={() => page.openTodo(todo, { filing, dueDate: null })} />
        ))}
        <QuickAdd isPending={page.isAdding} onAdd={(text) => page.addTodo(text, filing, null)} onNew={() => page.openTodo(null, { filing, dueDate: null })} />
      </div>
    </Section>
  );
}

// The notes filed here, with « + Note » filed here; none while no vault is set.
export function FiledNotes({ page, filing, notes }: { page: LifePage; filing: Filing; notes: NoteSummary[] | undefined }) {
  const filed = (notes ?? []).filter((n) => sameFiling(n.filing, filing));
  const isSet = page.life.vault.state !== "none";
  return (
    <Section
      title={
        <>
          {t("life.notes.title")} <Muted>{isSet ? filed.length : ""}</Muted>
        </>
      }
      end={
        isSet ? (
          <Button size="sm" onClick={() => page.openNote(filing)}>
            {t("life.notes.new")}
          </Button>
        ) : undefined
      }
    >
      <div className={styles.list}>
        {!isSet ? (
          <Empty>{t("life.vault.none")}</Empty>
        ) : filed.length === 0 ? (
          <Empty>{t("life.notes.none")}</Empty>
        ) : (
          filed.map((n) => <NoteRow key={n.path} to={notePath(n.path)} title={n.title} age={t("life.note.modified", { age: ageOf(n.modifiedAt, page.now) })} places={page.life} />)
        )}
      </div>
    </Section>
  );
}

export function FiledLinks({ page, filing }: { page: LifePage; filing: Filing }) {
  return (
    <Section title={t("life.links.title")}>
      <Favourites favourites={page.life.favourites.filter((f) => sameFiling(f.filing, filing))} onAdd={() => page.openFavourite(filing)} onEdit={(f) => page.openFavourite(filing, f)} onRemove={page.removeFavourite} />
    </Section>
  );
}
