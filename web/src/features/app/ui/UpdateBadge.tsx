import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Dropdown, DropdownNote } from "../../../shared/ui/Dropdown.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { RefreshIcon } from "../../../shared/ui/icons.tsx";
import type { ChangeEntry } from "../../projects/ui/changelog.ts";
import styles from "./UpdateBadge.module.css";

// app FR-27, FR-28: « Mise à jour disponible · {version} » beside the version, its panel with the changelog in between
// and « Mettre à jour » (app FR-29, `desktop` FR-10); below 640 px its icon alone, named on hover.
export function UpdateBadge({
  version,
  running,
  isOpen,
  onToggle,
  onClose,
  changelog,
  isRunning,
  runError,
  onRun,
}: {
  version: string;
  // The version in use: the interface's, or the desktop app's when its installer is offered.
  running: string;
  isOpen: boolean;
  onToggle(): void;
  onClose(): void;
  // The versions in between, newest first; null while read.
  changelog: { groups: { version: string; entries: ChangeEntry[] }[] | null; error: string | null };
  isRunning: boolean;
  // `desktop` FR-10: the installer's launch refused, with its reason.
  runError: string | null;
  onRun(): void;
}) {
  const label = t("app.update.badge", { version });
  return (
    <Dropdown
      trigger={
        <>
          <RefreshIcon />
          <span className={styles.label}>{label}</span>
        </>
      }
      triggerLabel={label}
      tone="accent"
      isWideOnPhone
      size="sm"
      hasChevron={false}
      isOpen={isOpen}
      onToggle={onToggle}
      onClose={onClose}
      closeLabel={t("app.update.close")}
      panelLabel={label}
    >
      <div className={styles.panel}>
        <p className={styles.title}>{t("app.update.title", { version })}</p>
        <p className={styles.running}>{t("app.update.running", { version: running })}</p>
        {changelog.error !== null ? (
          <ErrorMessage>{t("app.update.changelogError", { message: changelog.error })}</ErrorMessage>
        ) : changelog.groups === null ? (
          <DropdownNote>{t("app.update.loading")}</DropdownNote>
        ) : changelog.groups.length === 0 ? (
          <DropdownNote>{t("app.update.noEntry")}</DropdownNote>
        ) : (
          changelog.groups.map((group) => (
            <section key={group.version} className={styles.group}>
              <h3 className={styles.version}>{t("app.update.version", { version: group.version })}</h3>
              <ul className={styles.entries}>
                {group.entries.map((entry) => (
                  <li key={entry.key} className={styles.entry}>
                    <span className={styles.kind} data-kind={entry.kind}>
                      {entry.label ?? t(`projects.changelog.kind.${entry.kind}` as MessageKey)}
                    </span>{" "}
                    {entry.text}
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
        {runError !== null && <ErrorMessage>{t("app.update.installFailed", { reason: runError })}</ErrorMessage>}
        <Button variant="primary" size="sm" disabled={isRunning} onClick={onRun}>
          {isRunning ? t("app.update.pending") : t("app.update.action")}
        </Button>
      </div>
    </Dropdown>
  );
}
