import { useId } from "react";
import { Link } from "react-router";
import { t } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { EmptyState } from "../../../shared/ui/EmptyState.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { Tag } from "../../../shared/ui/Tag.tsx";
import { MessageMarkdown } from "../../sessions/ui/MessageMarkdown.tsx";
import { blockText, dateText, statusColor, statusLabel, type Bug, type SendAvailability } from "./bugView.ts";
import styles from "./BugDetail.module.css";

// bugs FR-02, FR-03: one bug's facts, its texts as Claude's Markdown, and « Envoyer au moniteur » on an open one.
export function BugDetail({
  bug,
  now,
  availability,
  isSending,
  sentText,
  errorText,
  onSend,
  onBack,
}: {
  bug: Bug;
  now: number;
  availability: SendAvailability;
  isSending: boolean;
  sentText: string | null;
  errorText: string | null;
  onSend(): void;
  onBack(): void;
}) {
  const reasonId = useId();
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
          <Link className={styles.link} to={`/?session=${encodeURIComponent(bug.sessionId)}`}>
            {t("bugs.detail.openSession")}
          </Link>
        </dd>
      </dl>
      {availability !== "hidden" && (
        <div className={styles.send}>
          <Button variant="primary" disabled={availability !== "ready" || isSending} onClick={onSend} aria-describedby={availability !== "ready" ? reasonId : undefined}>
            {isSending ? t("bugs.send.sending") : t("bugs.send.button")}
          </Button>
          {availability !== "ready" && (
            <p id={reasonId} className={styles.reason}>
              {blockText(availability)}
            </p>
          )}
        </div>
      )}
      {/* Outside the button's block: a refusal still shows once the refreshed bug no longer offers it. */}
      {errorText !== null && <ErrorMessage>{errorText}</ErrorMessage>}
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
