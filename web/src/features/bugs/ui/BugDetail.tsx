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
import { ageText, blockText, dateText, fixBlockText, STATUSES, statusColor, statusLabel, type Bug, type FixAvailability, type SendAvailability } from "./bugView.ts";
import styles from "./BugDetail.module.css";

const sessionLink = (sessionId: string) => `/?session=${encodeURIComponent(sessionId)}`;

// bugs FR-02 to FR-06: one bug's facts, its texts as Claude's Markdown, « Lancer la correction » and « Envoyer au
// moniteur » on an open one, and « Statut ».
export function BugDetail({
  bug,
  now,
  availability,
  isSending,
  sentText,
  errorText,
  onSend,
  fixAvailability,
  onFix,
  isStatusPending,
  statusErrorText,
  onStatus,
  onCopyId,
  onBack,
}: {
  bug: Bug;
  now: number;
  availability: SendAvailability;
  isSending: boolean;
  sentText: string | null;
  errorText: string | null;
  onSend(): void;
  fixAvailability: FixAvailability;
  onFix(): void;
  isStatusPending: boolean;
  statusErrorText: string | null;
  onStatus(status: Bug["status"]): void;
  onCopyId(): void;
  onBack(): void;
}) {
  const reasonId = useId();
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
          <Button variant="primary" size="sm" disabled={fixAvailability !== "ready"} onClick={onFix} title={fixAvailability !== "ready" ? fixBlockText(fixAvailability) : undefined} aria-describedby={fixAvailability !== "ready" ? fixReasonId : undefined}>
            {t("bugs.fix.button")}
          </Button>
        )}
        {availability !== "hidden" && (
          <Button size="sm" disabled={availability !== "ready" || isSending} onClick={onSend} aria-describedby={availability !== "ready" ? reasonId : undefined}>
            {isSending ? t("bugs.send.sending") : t("bugs.send.button")}
          </Button>
        )}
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
              disabled={status === bug.status || isStatusPending}
              onSelect={() => {
                setStatusOpen(false);
                onStatus(status);
              }}
            />
          ))}
        </Dropdown>
      </div>
      {fixAvailability !== "hidden" && fixAvailability !== "ready" && (
        <p id={fixReasonId} className={styles.reason}>
          {fixBlockText(fixAvailability)}
        </p>
      )}
      {availability !== "hidden" && availability !== "ready" && (
        <p id={reasonId} className={styles.reason}>
          {blockText(availability)}
        </p>
      )}
      {/* Outside the button's block: a refusal still shows once the refreshed bug no longer offers it. */}
      {errorText !== null && <ErrorMessage>{errorText}</ErrorMessage>}
      {statusErrorText !== null && <ErrorMessage>{statusErrorText}</ErrorMessage>}
      {sentText !== null && (
        <p role="status" className={styles.sent}>
          {sentText}
        </p>
      )}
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
