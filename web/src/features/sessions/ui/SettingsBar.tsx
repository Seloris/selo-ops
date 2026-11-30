import { useState, type Ref } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Checkbox } from "../../../shared/ui/Checkbox.tsx";
import { Dropdown, DropdownCheck, DropdownNote, DropdownSeparator } from "../../../shared/ui/Dropdown.tsx";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { CheckIcon, CloseIcon, FocusIcon, GridIcon, ListIcon, SlidersIcon } from "../../../shared/ui/icons.tsx";
import { SearchInput } from "../../../shared/ui/SearchInput.tsx";
import { Segmented } from "../../../shared/ui/Segmented.tsx";
import { Switch } from "../../../shared/ui/Switch.tsx";
import type { Grouping, Project } from "../data/sessionView.ts";
import styles from "./SettingsBar.module.css";
import { UsageQuotas } from "./UsageQuotas.tsx";
import { hasQuotas, type UsageQuotas as Quotas } from "./usageQuotas.ts";

export type View = "list" | "cards";

export interface ProjectItem {
  project: Project;
  openCount: number;
}

// The head of the list column: the search (FR-07), « Affichage et filtres » with FR-03 to FR-06 (FR-81), the button of
// FR-78 and, in zen mode, « Quitter le mode zen » (FR-58).
export function SettingsBar({
  view,
  onView,
  grouping,
  onGrouping,
  areCategoriesShown,
  onCategories,
  projects,
  projectIds,
  onToggleProject,
  onMoveProject,
  onAllProjects,
  isFiltersOpen,
  onToggleFilters,
  onCloseFilters,
  changedCount,
  onReset,
  showClosed,
  closedCount,
  onShowClosed,
  search,
  onSearch,
  searchRef,
  isSelecting,
  onSelect,
  isZen,
  onLeaveZen,
  quotas,
  now,
}: {
  view: View;
  onView: (view: View) => void;
  grouping: Grouping;
  onGrouping: (grouping: Grouping) => void;
  // FR-140: « Ranger recherches et recettes », playing only « Par projet ».
  areCategoriesShown: boolean;
  onCategories: (shown: boolean) => void;
  projects: ProjectItem[];
  projectIds: Set<string> | null;
  onToggleProject: (id: string) => void;
  // FR-05: puts a project at a place of the list.
  onMoveProject: (id: string, to: number) => void;
  onAllProjects: () => void;
  isFiltersOpen: boolean;
  onToggleFilters: () => void;
  onCloseFilters: () => void;
  // The settings not at their default, counted on the button's pill.
  changedCount: number;
  onReset: () => void;
  showClosed: boolean;
  closedCount: number;
  onShowClosed: (show: boolean) => void;
  search: string;
  onSearch: (search: string) => void;
  // « / » focuses the search (FR-07).
  searchRef: Ref<HTMLInputElement>;
  isSelecting: boolean;
  onSelect(): void;
  isZen: boolean;
  onLeaveZen(): void;
  // FR-104: undefined until read; hidden while neither window is known.
  quotas: Quotas | undefined;
  now: number;
}) {
  const allOpen = projects.reduce((n, p) => n + p.openCount, 0);
  // FR-05: the project being dragged, and what a keyboard move says to assistive tech.
  const [dragged, setDragged] = useState<string | null>(null);
  const [moved, setMoved] = useState("");
  return (
    <div className={styles.bar}>
      <div className={styles.search}>
        <SearchInput ref={searchRef} placeholder={t("sessions.settings.search")} aria-label={t("sessions.settings.searchLabel")} value={search} onChange={(e) => onSearch(e.target.value)} />
        {search ? (
          <span className={styles.clear}>
            <IconButton label={t("sessions.settings.searchClear")} onClick={() => onSearch("")}>
              <CloseIcon />
            </IconButton>
          </span>
        ) : (
          <kbd className={styles.key} aria-hidden="true">
            /
          </kbd>
        )}
      </div>
      {hasQuotas(quotas) && (
        <div className={styles.quotas}>
          <UsageQuotas quotas={quotas} now={now} />
        </div>
      )}
      <Dropdown
        trigger={
          <>
            <SlidersIcon />
            {changedCount > 0 && <span className={styles.pill}>{changedCount}</span>}
          </>
        }
        triggerLabel={changedCount > 0 ? `${t("sessions.settings.filters")} · ${changedCount}` : t("sessions.settings.filters")}
        align="end"
        isOpen={isFiltersOpen}
        onToggle={onToggleFilters}
        onClose={onCloseFilters}
        closeLabel={t("sessions.settings.filtersClose")}
        panelLabel={t("sessions.settings.filters")}
      >
        <div className={styles.panel}>
          <div className={styles.control}>
            <span className={styles.label}>{t("sessions.settings.view")}</span>
            <Segmented
              label={t("sessions.settings.view")}
              value={view}
              onChange={onView}
              options={[
                { value: "list", label: t("sessions.settings.viewList"), icon: <ListIcon /> },
                { value: "cards", label: t("sessions.settings.viewCards"), icon: <GridIcon /> },
              ]}
            />
          </div>
          <div className={styles.control}>
            <span className={styles.label}>{t("sessions.settings.group")}</span>
            <Segmented
              label={t("sessions.settings.group")}
              value={grouping}
              onChange={onGrouping}
              options={[
                { value: "project", label: t("sessions.settings.groupProject") },
                { value: "status", label: t("sessions.settings.groupStatus") },
                { value: "none", label: t("sessions.settings.groupNone") },
              ]}
            />
          </div>
          <div className={styles.categories}>
            <Switch label={t("sessions.settings.categories")} checked={areCategoriesShown} disabled={grouping !== "project"} onChange={onCategories} />
            <span className={styles.hint}>{t(grouping === "project" ? "sessions.settings.categoriesHint" : "sessions.settings.categoriesOff")}</span>
          </div>
        </div>
        <DropdownSeparator />
        <DropdownNote>{t("sessions.settings.projectsPanel")}</DropdownNote>
        <DropdownCheck label={t("sessions.settings.projectsAll")} count={allOpen} isChecked={projectIds === null} onChange={onAllProjects} />
        {/* FR-05: the projects' order, set by dragging a row, or Alt+↑ / Alt+↓ on the focused one; « Tous » stays out of it. */}
        {projects.map((p, i) => (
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
            onDragEnter={() => dragged !== null && dragged !== p.project.id && onMoveProject(dragged, i)}            onDragOver={(e) => dragged !== null && e.preventDefault()}
            onDrop={(e) => e.preventDefault()}
            onDragEnd={() => setDragged(null)}
            onKeyDown={(e) => {
              if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
              e.preventDefault();
              const to = e.key === "ArrowUp" ? i - 1 : i + 1;
              if (to < 0 || to >= projects.length) return;
              const focused = document.activeElement;
              onMoveProject(p.project.id, to);
              setMoved(t("sessions.settings.projectMoved", { project: p.project.name, place: to + 1, count: projects.length }));
              // React may move this row's node, which drops the focus: it comes back to the same checkbox.
              requestAnimationFrame(() => focused instanceof HTMLElement && focused.focus());
            }}
          >
            <DropdownCheck label={p.project.name} count={p.openCount} isChecked={projectIds === null || projectIds.has(p.project.id)} keyShortcuts="Alt+ArrowUp Alt+ArrowDown" onChange={() => onToggleProject(p.project.id)} />
          </div>
        ))}
        <span className={styles.srOnly} aria-live="polite">
          {moved}
        </span>
        <DropdownSeparator />
        <label className={styles.check}>
          <Checkbox checked={showClosed} onChange={(e) => onShowClosed(e.target.checked)} />
          <span className={styles.grow}>{t("sessions.settings.showClosed")}</span>
          <span className={styles.label}>{closedCount}</span>
        </label>
        <div className={styles.reset}>
          <Button size="sm" variant="quiet" disabled={changedCount === 0} onClick={onReset}>
            {t("sessions.settings.reset")}
          </Button>
        </div>
      </Dropdown>
      <IconButton label={t("sessions.select.enter")} tone={isSelecting ? "accent" : "muted"} aria-pressed={isSelecting} onClick={onSelect}>
        <CheckIcon />
      </IconButton>
      {isZen && (
        <IconButton label={t("sessions.zen.leave")} tone="accent" onClick={onLeaveZen}>
          <FocusIcon />
        </IconButton>
      )}
    </div>
  );
}
