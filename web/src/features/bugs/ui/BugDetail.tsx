import { useId, useState, type CSSProperties } from "react";
import { Link } from "react-router";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Dropdown, DropdownItem } from "../../../shared/ui/Dropdown.tsx";
import { EmptyState } from "../../../shared/ui/EmptyState.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { CopyIcon } from "../../../shared/ui/icons.tsx";
import { StatusDot } from "../../../shared/ui/StatusDot.tsx";
import { Tag } from "../../../shared/ui/Tag.tsx";
import { MessageMarkdown } from "../../sessions/ui/MessageMarkdown.tsx";
import type { DevLaunch, DevLaunchDefaults } from "../../workbench/ui/devLaunch.ts";
import { DevLaunchButton } from "../../workbench/ui/DevLaunchButton.tsx";
import { ageText, dateText, fixBlockText, STATUSES, statusColor, statusLabel, type Bug, type FixAvailability } from "./bugView.ts";
import styles from "./BugDetail.module.css";

const sessionLink = (sessionId: string) => `/?session=${encodeURIComponent(sessionId)}`;

// bugs FR-06, FR-09: « Statut » and « Supprimer », on the Bugs page only.
export interface BugManagement {
  isStatusPending: boolean;
  statusErrorText: string | null;
  onStatus(status: Bug["status"]): void;
  onDelete(): void;
}

// bugs FR-02, FR-05, FR-06, FR-09: one bug's facts, its texts as Claude's Markdown, « Lancer la correction » on an open
// one, « Statut » and « Supprimer »; without `manage` (`workbench` FR-18), « Ouvrir dans Bugs » in their place.
export function BugDetail({
  bug,
  now,
  fixAvailability,
  onFix,
  launchDefaults,
  isFixPending,
  manage,
  onCopyId,
  onBack,
}: {
  bug: Bug;
  now: number;
  fixAvailability: FixAvailability;
  onFix(launch: DevLaunch | undefined): void;
  // `workbench` FR-53: the presets of the fix button's menu.
  launchDefaults: DevLaunchDefaults | undefined;
  isFixPending: boolean;
  manage?: BugManagement;
  onCopyId(): void;
  onBack(): void;
}) {
  const fixReasonId = useId();
  const [isStatusOpen, setStatusOpen] = useState(false);
  return (
    <article className={styles.detail}>
      <BackButton onBack={onBack} />
      <h2 className={styles.title}>{bug.title}</h2>
      <dl className={styles.facts}>
        <dt>{t("bugs.detail.status")}</dt>
        <dd>
          <Tag size="sm" color={statusColor(bug.status)}>
            {statusLabel(bug.status)}
          </Tag>
        </dd>
        <dt>{t("bugs.detail.project")}</dt>
        <dd>{bug.project?.name ?? t("bugs.list.noProject")}</dd>
        {bug.project && (
          <>
            <dt>{t("bugs.detail.folder")}</dt>
            <dd className={styles.mono}>{bug.project.folder}</dd>
          </>
        )}
        <dt>{t("bugs.detail.created")}</dt>
        <dd>{dateText(bug.createdAt, now)}</dd>
        {bug.updatedAt !== bug.createdAt && (
          <>
            <dt>{t("bugs.detail.updated")}</dt>
            <dd>{dateText(bug.updatedAt, now)}</dd>
          </>
        )}
        <dt>{t("bugs.detail.session")}</dt>
        <dd>
          <Link className={styles.link} to={sessionLink(bug.sessionId)}>
            {t("bugs.detail.openSession")}
          </Link>
        </dd>
        <dt>{t("bugs.detail.sessionId")}</dt>
        <dd className={styles.idLine}>
          <span className={styles.mono}>{bug.sessionId}</span>
          <IconButton label={t("bugs.detail.copyId")} onClick={onCopyId}>
            <CopyIcon />
          </IconButton>
        </dd>
      </dl>
      {bug.status === "launched" && bug.fixSession !== null && (
        <p className={styles.launched}>
          <StatusDot tone="pulse" />
          <span className={styles.launchedText}>{t("bugs.fix.launched", { age: ageText(bug.fixSession.launchedAt, now), session: bug.fixSession.title })}</span>
          <Link className={styles.link} to={sessionLink(bug.fixSession.sessionId)}>
            {t("bugs.fix.open")}
          </Link>
        </p>
      )}
      <div className={styles.actions}>
        {fixAvailability !== "hidden" && (
          <DevLaunchButton
            label={t("bugs.fix.button")}
            variant="primary"
            disabled={fixAvailability !== "ready" || isFixPending}
            title={fixAvailability !== "ready" ? fixBlockText(fixAvailability) : undefined}
            describedBy={fixAvailability !== "ready" ? fixReasonId : undefined}
            defaults={launchDefaults}
            summary={t("workbench.devLaunch.toAgent", { subject: bug.title })}
            onLaunch={onFix}
          />
        )}
        {manage === undefined ? (
          <Link className={styles.link} to={`/bugs?${new URLSearchParams({ bug: bug.id }).toString()}`}>
            {t("bugs.detail.openInBugs")}
          </Link>
        ) : (
          <>
            <Dropdown
              size="sm"
              trigger={t("bugs.status.button", { status: statusLabel(bug.status) })}
              isOpen={isStatusOpen}
              onToggle={() => setStatusOpen((open) => !open)}
              onClose={() => setStatusOpen(false)}
              closeLabel={t("app.toast.close")}
              panelLabel={t("bugs.status.panel")}
            >
              {STATUSES.map((status) => (
                <DropdownItem
                  key={status}
                  icon={<span className={styles.menuDot} style={{ "--bug-color": statusColor(status) } as CSSProperties} aria-hidden="true" />}
                  label={statusLabel(status)}
                  tag={status === bug.status ? t("bugs.status.current") : undefined}
                  disabled={status === bug.status || manage.isStatusPending}
                  onSelect={() => {
                    setStatusOpen(false);
                    manage.onStatus(status);
                  }}
                />
              ))}
            </Dropdown>
            <Button variant="danger" size="sm" onClick={manage.onDelete}>
              {t("bugs.delete.button")}
            </Button>
          </>
        )}
      </div>
      {fixAvailability !== "hidden" && fixAvailability !== "ready" && (
        <p id={fixReasonId} className={styles.reason}>
          {fixBlockText(fixAvailability)}
        </p>
      )}
      {manage !== undefined && manage.statusErrorText !== null && <ErrorMessage>{manage.statusErrorText}</ErrorMessage>}
      <Section title={t("bugs.detail.description")} text={bug.description} />
      <Section title={t("bugs.detail.evidence")} text={bug.evidence} />
      <Section title={t("bugs.detail.fixPrompt")} text={bug.fixPrompt} />
    </article>
  );
}

function Section({ title, text }: { title: string; text: string }) {
  return (
    <section className={styles.section}>
      <h3 className={styles.heading}>{title}</h3>
      <MessageMarkdown text={text} />
    </section>
  );
}

// bugs FR-02: below 1100 px the detail takes the list's place, « Tous les bugs » going back to it.
export function BackButton({ onBack }: { onBack(): void }) {
  return (
    <span className={styles.back}>
      <Button size="sm" variant="ghost" onClick={onBack}>
        ← {t("bugs.detail.back")}
      </Button>
    </span>
  );
}

// bugs FR-02: an address naming a bug the list no longer holds.
export function BugGone({ onBack }: { onBack(): void }) {
  return (
    <article className={styles.detail}>
      <BackButton onBack={onBack} />
      <EmptyState>{t("bugs.detail.gone")}</EmptyState>
    </article>
  );
}
