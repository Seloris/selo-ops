import { Link } from "react-router";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { ChatIcon, CommitIcon } from "../../../shared/ui/icons.tsx";
import { Tag } from "../../../shared/ui/Tag.tsx";
import { frenchDate, relativeDay } from "../../projects/ui/changelog.ts";
import { InlineMarkdown } from "../../projects/ui/Markdown.tsx";
import { entryParts, type DeliveryDay } from "./deliveries.ts";
import styles from "./DeliveryDays.module.css";

export interface EntryTicket {
  id: number;
  title: string;
}

// deliveries FR-01, FR-03, FR-04: each day, its projects, their versions and landed entries with their links.
export function DeliveryDays({
  days,
  today,
  ticketOf,
  onOpenTicket,
  onOpenCommit,
}: {
  days: DeliveryDay[];
  // The local day, `YYYY-MM-DD`, for « aujourd'hui » and « hier ».
  today: string;
  // The ticket of an entry's landing commit or of the session that developed it, null when none is.
  ticketOf: (projectId: string, sha: string, sessionId: string | null) => EntryTicket | null;
  onOpenTicket: (projectId: string, ticketId: number) => void;
  onOpenCommit: (projectId: string, sha: string) => void;
}) {
  return (
    <ol className={styles.days}>
      {days.map((day) => {
        const relative = relativeDay(day.date, today);
        const count = day.projects.reduce((n, p) => n + p.entries.length, 0);
        return (
          <li key={day.date} className={styles.day}>
            <h2 className={styles.dayHead}>
              <time dateTime={day.date}>{frenchDate(day.date)}</time>
              {relative !== null && <span className={styles.relative}>{t(`deliveries.day.${relative}`)}</span>}
              <span className={styles.count}>{tn("deliveries.day.count", count)}</span>
            </h2>
            {day.projects.map((p) => (
              <section key={p.id} className={styles.project}>
                <h3 className={styles.projectHead}>
                  <span className={styles.projectName}>{p.name}</span>
                  {p.versions.map((v) => (
                    <span key={v} className={styles.version}>
                      {t("deliveries.project.version", { version: v })}
                    </span>
                  ))}
                </h3>
                <ul className={styles.entries}>
                  {p.entries.map((e) => {
                    const parts = entryParts(e.entry);
                    const ticket = ticketOf(p.id, e.sha, e.sessionId);
                    const short = e.sha.slice(0, 7);
                    return (
                      <li key={`${e.sha}-${e.entry}`} className={styles.entry}>
                        <span className={styles.kind}>
                          <Tag size="sm" color={`var(--log-${parts.kind})`}>
                            {parts.word ?? t("deliveries.entry.note")}
                          </Tag>
                        </span>
                        <p className={styles.text}>
                          <InlineMarkdown text={parts.text} />
                        </p>
                        <span className={styles.links}>
                          <button type="button" className={styles.link} onClick={() => onOpenCommit(p.id, e.sha)} title={t("deliveries.entry.commitTitle", { sha: short })}>
                            <CommitIcon />
                            <code className={styles.sha}>{short}</code>
                          </button>
                          {ticket !== null && (
                            <button type="button" className={styles.link} onClick={() => onOpenTicket(p.id, ticket.id)} title={t("deliveries.entry.ticketTitle", { id: ticket.id, title: ticket.title })}>
                              {t("deliveries.entry.ticket", { id: ticket.id })}
                            </button>
                          )}
                          {e.sessionId !== null && (
                            <Link className={styles.link} to={`/?session=${encodeURIComponent(e.sessionId)}`} title={t("deliveries.entry.sessionTitle")}>
                              <ChatIcon />
                              {t("deliveries.entry.session")}
                            </Link>
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </li>
        );
      })}
    </ol>
  );
}

// deliveries FR-05: one line per project whose git history could not be read, its error on hover.
export function DeliveryErrors({ projects }: { projects: { id: string; name: string; error: string }[] }) {
  return projects.map((p) => (
    <div key={p.id} title={p.error}>
      <ErrorMessage>{t("deliveries.page.gitError", { project: p.name })}</ErrorMessage>
    </div>
  ));
}
