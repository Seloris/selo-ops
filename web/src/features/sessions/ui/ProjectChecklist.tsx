import { useState } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { DropdownCheck, DropdownNote } from "../../../shared/ui/Dropdown.tsx";
import styles from "./ProjectChecklist.module.css";

export interface ProjectItem {
  project: { id: string; name: string };
  // Sessions live: its open sessions; the servers page: its running servers (`servers` FR-16).
  openCount: number;
}

// sessions-live FR-05, `servers` FR-16: « Projets affichés », « Tous » then the projects, inside a Dropdown's panel;
// with `onMove`, a row moves by dragging it, or Alt+↑ / Alt+↓ on the focused one; « Tous » stays out of the order.
export function ProjectChecklist({
  projects,
  projectIds,
  onToggle,
  onAll,
  onMove,
}: {
  projects: ProjectItem[];
  // The checked projects; null while none is unchecked.
  projectIds: Set<string> | null;
  onToggle: (id: string) => void;
  onAll: () => void;
  onMove?: (id: string, to: number) => void;
}) {
  const allOpen = projects.reduce((n, p) => n + p.openCount, 0);
  // The project being dragged, and what a keyboard move says to assistive tech.
  const [dragged, setDragged] = useState<string | null>(null);
  const [moved, setMoved] = useState("");
  const check = (p: ProjectItem) => (
    <DropdownCheck
      label={p.project.name}
      count={p.openCount}
      isChecked={projectIds === null || projectIds.has(p.project.id)}
      keyShortcuts={onMove && "Alt+ArrowUp Alt+ArrowDown"}
      onChange={() => onToggle(p.project.id)}
    />
  );
  return (
    <>
      <DropdownNote>{t("sessions.settings.projectsPanel")}</DropdownNote>
      <DropdownCheck label={t("sessions.settings.projectsAll")} count={allOpen} isChecked={projectIds === null} onChange={onAll} />
      {projects.map((p, i) =>
        onMove === undefined ? (
          <div key={p.project.id}>{check(p)}</div>
        ) : (
          <div
            key={p.project.id}
            className={styles.movable}
            data-dragged={dragged === p.project.id || undefined}
            title={t("sessions.settings.projectMove")}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = "move";
              // Not text/plain: a text field (the search) would take the id on a drop.
              e.dataTransfer.setData("application/x-selo-project", p.project.id);
              setDragged(p.project.id);
            }}
            onDragEnter={() => dragged !== null && dragged !== p.project.id && onMove(dragged, i)}
            onDragOver={(e) => dragged !== null && e.preventDefault()}
            onDrop={(e) => e.preventDefault()}
            onDragEnd={() => setDragged(null)}
            onKeyDown={(e) => {
              if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
              e.preventDefault();
              const to = e.key === "ArrowUp" ? i - 1 : i + 1;
              if (to < 0 || to >= projects.length) return;
              const focused = document.activeElement;
              onMove(p.project.id, to);
              setMoved(t("sessions.settings.projectMoved", { project: p.project.name, place: to + 1, count: projects.length }));
              // React may move this row's node, which drops the focus: it comes back to the same checkbox.
              requestAnimationFrame(() => focused instanceof HTMLElement && focused.focus());
            }}
          >
            {check(p)}
          </div>
        ),
      )}
      {onMove !== undefined && (
        <span className={styles.srOnly} aria-live="polite">
          {moved}
        </span>
      )}
    </>
  );
}
