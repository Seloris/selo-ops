import type { CSSProperties } from "react";
import { Link } from "react-router";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { Dot, Empty, Favourites, Group, Muted, QuickAdd, Section, TodoRow } from "../ui/LifeParts.tsx";
import { colorVar, dueDayLabel, filedOpen, todayLists, type LifeTodo } from "../ui/lifeView.ts";
import { useLifePage } from "./lifePage.ts";
import styles from "./LifePages.module.css";

// `life-today` FR-01: « Favoris », « À faire aujourd'hui », « Projets actifs ».
export function LifeTodayPage() {
  const page = useLifePage();
  const { life } = page;
  const lists = todayLists(life.todos, life.today);
  const row = (todo: LifeTodo) => <TodoRow key={todo.id} todo={todo} places={life} today={life.today} isChecking={page.isChecking} onCheck={(isDone) => page.check(todo, isDone)} onOpen={() => page.openTodo(todo)} />;
  return (
    <>
      <Section title={t("life.today.favourites")}>
        <Favourites favourites={life.favourites.filter((f) => f.filing === null)} onAdd={() => page.openFavourite(null)} onEdit={(f) => page.openFavourite(null, f)} onRemove={page.removeFavourite} />
      </Section>
      <div className={styles.cols2}>
        <Section title={t("life.today.todo")} end={<Muted>{t("life.today.doneOf", { done: lists.done.length, total: lists.total })}</Muted>}>
          {lists.late.length > 0 && (
            <>
              <Group>{t("life.group.late")}</Group>
              <div className={styles.list}>{lists.late.map(row)}</div>
            </>
          )}
          <Group>{t("life.group.today")}</Group>
          <div className={styles.list}>
            {lists.due.length === 0 && lists.late.length === 0 ? <Empty>{t("life.today.allDone")}</Empty> : lists.due.map(row)}
            <QuickAdd isPending={page.isAdding} onAdd={(title) => page.addTodo(title, null, life.today)} onNew={() => page.openTodo(null, { filing: null, dueDate: life.today })} />
          </div>
          {lists.done.length > 0 && (
            <>
              <Group>{t("life.group.done")}</Group>
              <div className={styles.list}>{lists.done.map(row)}</div>
            </>
          )}
        </Section>
        <Section title={t("life.today.projects")}>
          {life.projects.length === 0 ? (
            <Empty>{t("life.today.noProject")}</Empty>
          ) : (
            <div className={styles.list}>
              {life.projects.map((project) => {
                const area = life.areas.find((a) => a.id === project.areaId);
                const open = filedOpen({ kind: "project", id: project.id }, life.todos).length;
                return (
                  <Link key={project.id} className={styles.projectRow} to={`/life/projects/${project.id}`} style={{ "--card": area ? colorVar(area.color) : undefined } as CSSProperties}>
                    {area && <Dot color={colorVar(area.color)} />}
                    <span className={styles.projectName}>
                      {project.name}
                      <span className={styles.small}>{tn("life.count.todos", open)}</span>
                    </span>
                    {project.dueDate !== null && <span className={styles.tag}>{dueDayLabel(project.dueDate, life.today)}</span>}
                  </Link>
                );
              })}
            </div>
          )}
        </Section>
      </div>
    </>
  );
}
