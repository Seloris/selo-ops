import type { CSSProperties } from "react";
import { Link, useParams } from "react-router";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { useNotesQuery } from "../data/useLife.ts";
import { Dot, Empty, Section } from "../ui/LifeParts.tsx";
import { colorVar, filedOpen, longDay, sameFiling, type Filing } from "../ui/lifeView.ts";
import { FiledLinks, FiledNotes, FiledTodos } from "./FiledBlocks.tsx";
import { useLifePage } from "./lifePage.ts";
import styles from "./LifePages.module.css";

// `life-area` FR-01: an Area, its projects, its to-dos outside them, its notes and its links.
export function LifeAreaPage() {
  const page = useLifePage();
  const { life } = page;
  const id = Number(useParams().id);
  const area = life.areas.find((a) => a.id === id);
  const notes = useNotesQuery("", life.vault.state !== "none");
  if (area === undefined)
    return (
      <Section title={t("life.area.notFoundTitle")}>
        <Empty>{t("life.area.notFound")}</Empty>
      </Section>
    );
  const filing: Filing = { kind: "area", id: area.id };
  const projects = life.projects.filter((p) => p.areaId === area.id);
  return (
    <>
      <div className={styles.pageTitle}>
        <Dot color={colorVar(area.color)} size="lg" />
        <h1>{area.name}</h1>
        <span className={styles.tag}>{t("life.area.kind")}</span>
        <span className={styles.grow} />
        <Button size="sm" onClick={() => page.openArea(area)}>
          {t("life.page.edit")}
        </Button>
      </div>
      <Section title={t("life.area.projects")}>
        <div className={styles.projects} style={{ "--card": colorVar(area.color) } as CSSProperties}>
          {projects.map((p) => (
            <Link key={p.id} className={styles.card} to={`/life/projects/${p.id}`}>
              <h3>{p.name}</h3>
              {p.description !== "" && <span className={styles.small}>{p.description}</span>}
              <span className={styles.meta}>
                <span className={styles.tag}>{tn("life.count.todos", filedOpen({ kind: "project", id: p.id }, life.todos).length)}</span>
                {notes.data !== undefined && <span className={styles.tag}>{tn("life.count.notes", notes.data.filter((n) => sameFiling(n.filing, { kind: "project", id: p.id })).length)}</span>}
                {p.dueDate !== null && <span className={styles.tag}>{t("life.project.due", { day: longDay(p.dueDate) })}</span>}
              </span>
            </Link>
          ))}
          <button type="button" className={styles.newCard} onClick={() => page.openProject(null, area.id)}>
            {t("life.area.newProject")}
          </button>
        </div>
      </Section>
      <div className={styles.cols3}>
        <FiledTodos page={page} filing={filing} title={t("life.todo.title")} end={t("life.area.outsideProjects")} />
        <FiledNotes page={page} filing={filing} notes={notes.data} />
        <FiledLinks page={page} filing={filing} />
      </div>
    </>
  );
}
