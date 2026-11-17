import type { CSSProperties } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Tag } from "../../../shared/ui/Tag.tsx";
import { ageText, statusColor, statusLabel, type Bug } from "./bugView.ts";
import styles from "./BugList.module.css";

// bugs FR-01: the bugs newest first, each with its status, project and age; a click opens its detail (FR-02).
export function BugList({ bugs, selectedId, now, onSelect }: { bugs: Bug[]; selectedId: string | null; now: number; onSelect(id: string): void }) {
  return (
    <ul className={styles.list} aria-label={t("bugs.list.label")}>
      {bugs.map((bug) => (
        <li key={bug.id}>
          <button
            type="button"
            className={bug.id === selectedId ? `${styles.row} ${styles.selected}` : styles.row}
            aria-current={bug.id === selectedId ? "true" : undefined}
            style={{ "--bug-color": statusColor(bug.status) } as CSSProperties}
            onClick={() => onSelect(bug.id)}
          >
            <span className={styles.dot} aria-hidden="true" />
            <span className={styles.title}>{bug.title}</span>
            <span className={styles.meta}>
              <Tag size="sm" color={statusColor(bug.status)}>
                {statusLabel(bug.status)}
              </Tag>
              <span className={styles.project}>{bug.project?.name ?? t("bugs.list.noProject")}</span>
              <span className={styles.age}>{t("bugs.list.age", { age: ageText(bug.createdAt, now) })}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
