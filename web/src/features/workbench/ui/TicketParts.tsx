import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router";
import type { components } from "../../../api/schema.d.ts";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { BugIcon, BulbIcon, CodeIcon } from "../../../shared/ui/icons.tsx";
import { Tag } from "../../../shared/ui/Tag.tsx";
import { StateLabel } from "../../sessions/ui/SessionBits.tsx";
import { titleText } from "../../sessions/ui/sessionText.ts";
import type { Ticket, TicketType } from "./board.ts";
import type { TicketSessionLink } from "./ticketSessions.ts";
import styles from "./Tickets.module.css";

type Session = components["schemas"]["SessionRow"];

// `workbench` FR-43: a ticket's type read first, its icon and name in its own token.
export const TYPE_COLOR: Record<TicketType, string> = { dev: "var(--wi-dev)", idea: "var(--wi-idea)", bug: "var(--wi-bug)" };
export const TYPE_ICON: Record<TicketType, ReactNode> = { dev: <CodeIcon />, idea: <BulbIcon />, bug: <BugIcon /> };
export const typeLabel = (type: TicketType) => t(`workbench.ticket.type.${type}` as MessageKey);

export function TypeChip({ type, isBig = false }: { type: TicketType; isBig?: boolean }) {
  return (
    <span className={styles.type} data-big={isBig || undefined} style={{ "--t": TYPE_COLOR[type] } as CSSProperties}>
      {TYPE_ICON[type]}
      {typeLabel(type)}
    </span>
  );
}

// `sessions-live` FR-145: « Ticket #{n} », its type and title, at the top of a linked session's detail; a click opens it.
export function SessionTicket({ ticket, onOpen }: { ticket: Pick<Ticket, "id" | "type" | "title">; onOpen(): void }) {
  return (
    <button type="button" className={styles.sessionTicket} title={t("workbench.ticket.openHint")} onClick={onOpen}>
      <b>{t("workbench.ticket.sessionTicket", { id: ticket.id })}</b>
      <TypeChip type={ticket.type} />
      <span className={styles.oneLine}>{ticket.title}</span>
    </button>
  );
}

// `sessions-live` FR-150: a bug a research noted, its type and title, under the session's ticket; a click opens it in
// « Bugs ».
export function SessionBug({ bug }: { bug: { id: string; title: string } }) {
  return (
    <Link className={styles.sessionTicket} title={t("bugs.detail.openInBugs")} to={`/bugs?${new URLSearchParams({ bug: bug.id }).toString()}`}>
      <TypeChip type="bug" />
      <span className={styles.oneLine}>{bug.title}</span>
    </Link>
  );
}

// FR-52: « Sessions », the sessions linked to a ticket (`ticket` BR-11), newest first, each opened in Sessions live;
// one the export no longer lists greyed and not clickable; nothing when there is none.
export function TicketSessions({ links, sessions, linkOf }: { links: readonly TicketSessionLink[]; sessions: readonly Session[] | undefined; linkOf(id: string): string }) {
  // Not read yet: shown once read, so that no session reads « introuvable » for a moment.
  if (links.length === 0 || sessions === undefined) return null;
  return (
    <section className={styles.section}>
      <h3 className={styles.sectionHead}>{t("workbench.ticket.sessions")}</h3>
      <ul className={styles.ticketSessions}>
        {links.map((link) => {
          const session = sessions.find((s) => s.id === link.sessionId);
          const research = link.isResearch && <Tag size="sm">{t("workbench.ticket.researchTag")}</Tag>;
          return (
            <li key={link.sessionId}>
              {session === undefined ? (
                <span className={styles.ticketSession} data-gone>
                  <span className={styles.oneLine}>{t("workbench.detail.noSession")}</span>
                  {research}
                </span>
              ) : (
                <Link className={styles.ticketSession} to={linkOf(session.id)}>
                  <span className={styles.sessionState}>
                    <StateLabel session={session} />
                  </span>
                  <span className={styles.oneLine}>{titleText(session)}</span>
                  {research}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
