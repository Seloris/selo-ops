import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { TextArea } from "../../../shared/ui/TextArea.tsx";
import { useNotesQuery, useSaveScratchpadMutation } from "../data/useLife.ts";
import { Dot, Empty, Muted, Section } from "../ui/LifeParts.tsx";
import { createScratchpadSaver, type ScratchpadState } from "../ui/scratchpadSaver.ts";
import { colorVar, longDay, type Filing } from "../ui/lifeView.ts";
import { FiledLinks, FiledNotes, FiledTodos } from "./FiledBlocks.tsx";
import { useLifePage } from "./lifePage.ts";
import styles from "./LifePages.module.css";

const SAVE_DELAY_MS = 1000;
const SCRATCHPAD_MAX = 20_000;

// `life-project` FR-02: the project's « Bloc-notes », saved by itself a second after the last keystroke, on blur, on
// leaving for another page and when the window closes.
function Scratchpad({ projectId, saved }: { projectId: number; saved: string }) {
  const { mutateAsync } = useSaveScratchpadMutation();
  const [text, setText] = useState(saved);
  const [state, setState] = useState<ScratchpadState>("idle");
  const [saver] = useState(() => createScratchpadSaver(saved, (next, isLeaving) => mutateAsync({ id: projectId, text: next, isLeaving }), setState));
  const timer = useRef<number | undefined>(undefined);
  const flush = useCallback(
    (isLeaving = false) => {
      window.clearTimeout(timer.current);
      saver.flush(isLeaving);
    },
    [saver],
  );
  useEffect(() => {
    const leave = () => flush(true);
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      flush();
    };
  }, [flush]);
  return (
    <Section title={t("life.project.scratchpad.title")} end={state === "idle" || state === "editing" ? undefined : <Muted>{t(`life.project.scratchpad.${state}`)}</Muted>}>
      <TextArea
        aria-label={t("life.project.scratchpad.label")}
        placeholder={t("life.project.scratchpad.placeholder")}
        rows={10}
        maxLength={SCRATCHPAD_MAX}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          saver.edit(e.target.value);
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => flush(), SAVE_DELAY_MS);
        }}
        onBlur={() => flush()}
      />
    </Section>
  );
}

// `life-project` FR-01: a project under its Area, its to-dos, its notes and its links.
export function LifeProjectPage() {
  const page = useLifePage();
  const { life } = page;
  const id = Number(useParams().id);
  const project = life.projects.find((p) => p.id === id);
  const area = project && life.areas.find((a) => a.id === project.areaId);
  const notes = useNotesQuery("", life.vault.state !== "none");
  if (project === undefined || area === undefined)
    return (
      <Section title={t("life.project.notFoundTitle")}>
        <Empty>{t("life.project.notFound")}</Empty>
      </Section>
    );
  const filing: Filing = { kind: "project", id: project.id };
  return (
    <>
      <div>
        <p className={styles.crumb}>
          <Link to={`/life/areas/${area.id}`}>{area.name}</Link> ›
        </p>
        <div className={styles.pageTitle}>
          <Dot color={colorVar(area.color)} size="lg" />
          <h1>{project.name}</h1>
          <span className={styles.tag}>{t("life.project.kind")}</span>
          {project.dueDate !== null && <span className={styles.tag}>{t("life.project.due", { day: longDay(project.dueDate) })}</span>}
          <span className={styles.grow} />
          <Button size="sm" onClick={() => page.openProject(project)}>
            {t("life.page.edit")}
          </Button>
        </div>
      </div>
      <div className={styles.cols2}>
        <FiledTodos page={page} filing={filing} title={t("life.todo.title")} />
        <div className={styles.stack}>
          <Scratchpad key={project.id} projectId={project.id} saved={project.scratchpad} />
          <FiledNotes page={page} filing={filing} notes={notes.data} />
          <FiledLinks page={page} filing={filing} />
        </div>
      </div>
    </>
  );
}
