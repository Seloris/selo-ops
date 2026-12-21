import { useEffect, useRef, useState } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import type { ScratchpadSaver } from "../../../shared/lib/scratchpadSaver.ts";
import { useScratchpad } from "../../../shared/lib/useScratchpad.ts";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { Modal } from "../../../shared/ui/Modal.tsx";
import { TextArea } from "../../../shared/ui/TextArea.tsx";
import { createProjectScratchpadSaver, unsavedScratchpadOf, useProjectScratchpadQuery } from "../data/useProjectScratchpad.ts";
import styles from "./ProjectScratchpadWindow.module.css";

// `onLost`: a save failed once the window was closed.
function ScratchpadField({ project, unsaved, saved, onLost }: { project: { id: string; name: string }; unsaved: ScratchpadSaver | null; saved: string; onLost: () => void }) {
  const [saver] = useState(() => unsaved ?? createProjectScratchpadSaver(project.id, saved));
  const { state, field } = useScratchpad(saver);
  const lost = useRef(onLost);
  useEffect(() => {
    lost.current = onLost;
  });
  useEffect(
    () => () =>
      saver.listen((next) => {
        if (next === "failed") lost.current();
      }),
    [saver],
  );
  return (
    <>
      <TextArea aria-label={t("projects.scratchpad.of", { project: project.name })} placeholder={t("life.project.scratchpad.placeholder")} rows={16} {...field} />
      <p className={styles.state} role="status">
        {state === "idle" || state === "editing" ? "" : t(`life.project.scratchpad.${state}`)}
      </p>
    </>
  );
}

// sessions-live FR-234: a project's « Bloc-notes » over the page that opened it (`project` BR-42).
export function ProjectScratchpadWindow({ project, onLost, onClose }: { project: { id: string; name: string }; onLost: () => void; onClose: () => void }) {
  const [unsaved] = useState(() => unsavedScratchpadOf(project.id));
  const query = useProjectScratchpadQuery(project.id, unsaved === null);
  const saved = unsaved?.text() ?? query.data?.text;
  return (
    <Modal title={t("projects.scratchpad.title", { project: project.name })} closeLabel={t("projects.scratchpad.close")} width={720} onClose={onClose}>
      {saved !== undefined ? (
        <ScratchpadField project={project} unsaved={unsaved} saved={saved} onLost={onLost} />
      ) : query.isError ? (
        <ErrorMessage>{t("projects.scratchpad.error", { error: query.error.message })}</ErrorMessage>
      ) : (
        <LoadingState>{t("projects.scratchpad.loading")}</LoadingState>
      )}
    </Modal>
  );
}
