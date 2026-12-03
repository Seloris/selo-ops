import { useState, type ReactNode } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Dropdown, DropdownItem, DropdownSeparator } from "../../../shared/ui/Dropdown.tsx";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { BackIcon, CheckIcon, CloseIcon, CollapseIcon, CopyIcon, ExpandIcon, MoreIcon, RefreshIcon } from "../../../shared/ui/icons.tsx";
import styles from "./SheetFrame.module.css";

export interface SheetMenu {
  onCopy: (() => void) | null;
  // Greyed with its reason; absent with nothing to update.
  update: { reason: string | null; onSelect: () => void } | null;
  onClose: (() => void) | null;
}

// sessions-live FR-167: the sheet's head: « Fil », its title, the session's state, « … » and « Fermer », then its counts,
// their bar and the main button.
export function SheetHead({
  title,
  state,
  progress,
  main,
  menu,
  wide = null,
  onThread,
  onClose,
}: {
  title: string;
  state: ReactNode;
  progress: { validated: number; decisions: number; treated: number; points: number; bar: { treated: number; discussed: number } } | null;
  main: ReactNode;
  menu: SheetMenu;
  // sessions-live FR-175: « Plein écran », from 1024 px only.
  wide?: { isOn: boolean; onToggle: () => void } | null;
  onThread: () => void;
  onClose: () => void;
}) {
  const [isMenuOpen, setMenuOpen] = useState(false);
  const pick = (action: () => void) => () => {
    setMenuOpen(false);
    action();
  };
  const hasMenu = menu.onCopy !== null || menu.update !== null || menu.onClose !== null;
  return (
    <div className={styles.head}>
      <div className={styles.row}>
        <Button size="sm" variant="ghost" title={t("questionSheets.head.threadHint")} onClick={onThread}>
          <BackIcon />
          {t("questionSheets.head.thread")}
        </Button>
        <h2 className={styles.title} title={title}>
          {t("questionSheets.head.title")} <span className={styles.muted}>· {title}</span>
        </h2>
        <span className={styles.state}>{state}</span>
        {wide !== null && (
          <IconButton label={t(wide.isOn ? "questionSheets.head.wideExit" : "questionSheets.head.wide")} aria-pressed={wide.isOn} onClick={wide.onToggle}>
            {wide.isOn ? <CollapseIcon /> : <ExpandIcon />}
          </IconButton>
        )}
        {hasMenu && (
          <Dropdown
            trigger={<MoreIcon />}
            triggerLabel={t("questionSheets.head.more")}
            size="sm"
            align="end"
            isFloating
            hasChevron={false}
            isOpen={isMenuOpen}
            onToggle={() => setMenuOpen((open) => !open)}
            onClose={() => setMenuOpen(false)}
            closeLabel={t("questionSheets.entry.close")}
            panelLabel={t("questionSheets.head.more")}
          >
            {menu.onCopy !== null && <DropdownItem icon={<CopyIcon />} label={t("questionSheets.menu.copy")} onSelect={pick(menu.onCopy)} />}
            {menu.update !== null && <DropdownItem icon={<RefreshIcon />} label={t("questionSheets.menu.update")} hint={menu.update.reason} disabled={menu.update.reason !== null} onSelect={pick(menu.update.onSelect)} />}
            {menu.onClose !== null && (
              <>
                <DropdownSeparator />
                <DropdownItem icon={<CheckIcon />} label={t("questionSheets.menu.close")} onSelect={pick(menu.onClose)} />
              </>
            )}
          </Dropdown>
        )}
        <IconButton label={t("questionSheets.head.close")} onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </div>
      {progress !== null && (
        <div className={styles.top}>
          <div className={styles.progress}>
            <div className={styles.counts}>
              <span>
                <b>
                  {progress.validated} / {progress.decisions}
                </b>{" "}
                {t("questionSheets.progress.decisions")}
              </span>
              <span>
                <b>
                  {progress.treated} / {progress.points}
                </b>{" "}
                {t("questionSheets.progress.points")}
              </span>
            </div>
            <div className={styles.bar} role="progressbar" aria-valuenow={progress.treated} aria-valuemax={progress.points} aria-label={t("questionSheets.progress.bar")}>
              <i className={styles.barTreated} style={{ width: `${progress.bar.treated}%` }} />
              <i className={styles.barDiscussed} style={{ width: `${progress.bar.discussed}%` }} />
            </div>
          </div>
          {main}
        </div>
      )}
    </div>
  );
}

// sessions-live FR-169: the sheet's place while it has no point to show: asked, prepared, unreadable.
export function SheetEmpty({ icon, title, text, actions, raw }: { icon: ReactNode; title: string; text: ReactNode; actions?: ReactNode; raw?: string }) {
  return (
    <div className={styles.empty}>
      {icon}
      <b>{title}</b>
      <p>{text}</p>
      {actions !== undefined && <div className={styles.acts}>{actions}</div>}
      {raw !== undefined && <pre className={styles.raw}>{raw}</pre>}
    </div>
  );
}

// sessions-live FR-175: below 1024 px, « Points {traités}/{points} » and « Discussion ».
export function SheetPhoneTabs({ tab, treated, points, onPick }: { tab: "points" | "discussion"; treated: number; points: number; onPick: (tab: "points" | "discussion") => void }) {
  return (
    <div className={styles.tabs} role="tablist" aria-label={t("questionSheets.phone.tabs")}>
      <button type="button" role="tab" className={styles.tab} aria-selected={tab === "points"} onClick={() => onPick("points")}>
        {t("questionSheets.phone.points")}
        <span className={styles.tabCount}>
          {treated}/{points}
        </span>
      </button>
      <button type="button" role="tab" className={styles.tab} aria-selected={tab === "discussion"} onClick={() => onPick("discussion")}>
        {t("questionSheets.phone.discussion")}
      </button>
    </div>
  );
}

// A line above the points: the last send, an unreadable update, the sheet closed.
export function SheetNote({ tone, icon, children, actions }: { tone?: "warn"; icon: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return (
    <div className={`${styles.note} ${tone === "warn" ? styles.warn : ""}`}>
      {icon}
      <span>{children}</span>
      {actions !== undefined && <span className={styles.acts}>{actions}</span>}
    </div>
  );
}
