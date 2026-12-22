import { useEffect, useRef } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import styles from "./ProjectTabs.module.css";

// sessions-live FR-238: « Tous », then one tab per project checked in « Projets », each with its count « à traiter ».
export function ProjectTabs({
  projects,
  value,
  onChange,
}: {
  projects: { id: string; name: string; todoCount: number }[];
  // The project shown alone; null: « Tous ».
  value: string | null;
  onChange(id: string | null): void;
}) {
  // One line that scrolls: the tab remembered never stays out of sight.
  const current = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // A block body: scrollIntoView may return a promise, which React would take as the effect's cleanup.
    current.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [value]);
  return (
    <div className={styles.tabs} role="group" aria-label={t("sessions.tabs.label")}>
      {[{ id: null, name: t("sessions.settings.projectsAll"), todoCount: 0 }, ...projects].map((p) => (
        <button
          key={p.id ?? ""}
          ref={p.id === value ? current : undefined}
          type="button"
          className={styles.tab}
          aria-pressed={p.id === value}
          aria-label={p.todoCount > 0 ? `${p.name}, ${t("sessions.subtitle.todo", { count: p.todoCount })}` : undefined}
          onClick={() => onChange(p.id)}
        >
          {p.name}
          {p.todoCount > 0 && (
            <span className={styles.count} title={t("sessions.subtitle.todo", { count: p.todoCount })}>
              {p.todoCount}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
