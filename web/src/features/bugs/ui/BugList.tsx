import { useId, type CSSProperties } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Tag } from "../../../shared/ui/Tag.tsx";
import type { DevLaunch, DevLaunchDefaults } from "../../workbench/ui/devLaunch.ts";
import { DevLaunchButton } from "../../workbench/ui/DevLaunchButton.tsx";
import { ageText, fixBlockText, statusColor, statusLabel, type Bug, type FixAvailability } from "./bugView.ts";
import styles from "./BugList.module.css";

// bugs FR-11: each row's « Lancer », as « Lancer la correction » (FR-05), on the Bugs page only.
export interface RowFix {
  availabilityOf(bug: Bug): FixAvailability;
  isPending: boolean;
  // `workbench` FR-53: the presets of the button's menu.
  launchDefaults: DevLaunchDefaults | undefined;
  onFix(bug: Bug, launch: DevLaunch | undefined): void;
}

// bugs FR-01: the bugs newest first, each with its status, project and age; a click opens its detail (FR-02). `workbench`
// FR-17 lists them without their project (`hasProject`: all are Selo Ops' own).
export function BugList({
  bugs,
  selectedId,
  now,
  hasProject = true,
  fix,
  onSelect,
}: {
  bugs: Bug[];
  selectedId: string | null;
  now: number;
  hasProject?: boolean;
  fix?: RowFix;
  onSelect(id: string): void;
}) {
  const reasonId = useId();
  return (
    <ul className={styles.list} aria-label={t("bugs.list.label")}>
      {bugs.map((bug) => {
        const availability = fix?.availabilityOf(bug) ?? "hidden";
        const blocked = availability !== "ready" || fix?.isPending === true;
        const reason = availability !== "ready" && availability !== "hidden" ? fixBlockText(availability) : undefined;
        return (
          <li key={bug.id} className={styles.item}>
            <button
              type="button"
              className={bug.id === selectedId ? `${styles.row} ${styles.selected}` : styles.row}
              aria-current={bug.id === selectedId ? "true" : undefined}
              data-fix={availability === "hidden" ? undefined : ""}
              style={{ "--bug-color": statusColor(bug.status) } as CSSProperties}
              onClick={() => onSelect(bug.id)}
            >
              <span className={styles.dot} aria-hidden="true" />
              <span className={styles.title}>{bug.title}</span>
              <span className={styles.meta}>
                <Tag size="sm" color={statusColor(bug.status)}>
                  {statusLabel(bug.status)}
                </Tag>
                {hasProject && <span className={styles.project}>{bug.project?.name ?? t("bugs.list.noProject")}</span>}
                <span className={styles.age}>{t("bugs.list.age", { age: ageText(bug.createdAt, now) })}</span>
              </span>
            </button>
            {/* A sibling of the row's button, never inside it: its click never selects the row. Blocked, it stays
                focusable (aria-disabled) so keyboard, touch and screen-reader users still reach its reason. */}
            {fix !== undefined && availability !== "hidden" && (
              <span className={styles.fix}>
                <DevLaunchButton
                  label={t("bugs.fix.row")}
                  ariaLabel={t("bugs.fix.rowLabel", { title: bug.title })}
                  isBlocked={blocked}
                  title={reason}
                  describedBy={reason !== undefined ? `${reasonId}-${bug.id}` : undefined}
                  defaults={fix.launchDefaults}
                  summary={t("workbench.devLaunch.toAgent", { subject: bug.title })}
                  onLaunch={(launch) => fix.onFix(bug, launch)}
                />
                {reason !== undefined && (
                  <span id={`${reasonId}-${bug.id}`} className={styles.srOnly}>
                    {reason}
                  </span>
                )}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
