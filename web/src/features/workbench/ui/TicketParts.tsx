import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router";
import type { components } from "../../../api/schema.d.ts";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { BugIcon, BulbIcon, CodeIcon } from "../../../shared/ui/icons.tsx";
import { Tag } from "../../../shared/ui/Tag.tsx";
import { StateLabel } from "../../sessions/ui/SessionBits.tsx";
import { laneColor, workLabel } from "../../sessions/ui/sessionText.ts";
import type { Due, Ticket, TicketType } from "./board.ts";
import { childLane, type TicketSessionLink } from "./ticketSessions.ts";
import { sizeParts, type EffortTint } from "./todoView.ts";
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

// FR-60: an effort's tint behind its text, never the only sign.
export function EffortPill({ tint, isStrong = false, children }: { tint: EffortTint; isStrong?: boolean; children: ReactNode }) {
  return (
    <span className={styles.effort} data-tint={tint} data-strong={isStrong || undefined}>
      {children}
    </span>
  );
}

// FR-62, `ticket` BR-21: a due date short (« 12 déc. »), a day with no time read as written.
export const dueDateText = (date: string) => new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
const DUE_COLOR: Partial<Record<Due["kind"], string>> = { overdue: "var(--danger)", today: "var(--warn)" };

// FR-62: « En retard » in rose, today's in amber, any other day neutral; the date always on hover.
export function DueTag({ due }: { due: Due }) {
  const date = dueDateText(due.date);
  const label = due.kind === "date" ? date : t(`workbench.ticket.due.${due.kind}`);
  const color = DUE_COLOR[due.kind];
  return (
    <span className={color === undefined ? undefined : styles.tag} style={color === undefined ? undefined : ({ "--c": color } as CSSProperties)} title={t("workbench.ticket.due.title", { date })}>
      {label}
    </span>
  );
}

// FR-60: a dev's size, then its quota shares or its earlier duration.
export function SizeBadge(props: Parameters<typeof sizeParts>[0]) {
  return (
    <span className={styles.sizeBadge}>
      {sizeParts(props).map(({ text, tint }, i) =>
        tint === null ? (
          <span key={i}>{text}</span>
        ) : (
          <EffortPill key={i} tint={tint} isStrong={i === 0}>
            {text}
          </EffortPill>
        ),
      )}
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

// `sessions-live` FR-150: a bug a research noted, its type and title, under the session's ticket.
export function SessionBug({ bug }: { bug: { id: string; title: string } }) {
  return (
    <div className={styles.sessionTicket}>
      <TypeChip type="bug" />
      <span className={styles.oneLine}>{bug.title}</span>
    </div>
  );
}

// FR-52: a child's lane, bare (`childLane`) in its lane's colour, else its type of work.
function ChildLane({ session }: { session: Session }) {
  const lane = childLane(session);
  return (
    <span className={styles.lane} style={{ color: lane === null ? laneColor(session) : `var(--lane-${lane})` }}>
      {lane ?? workLabel(session)}
    </span>
  );
}

// FR-52: « Sessions », the sessions linked to a ticket (`ticket` BR-11), newest first, each opened in Sessions live;
// one the export no longer lists greyed and not clickable; nothing when there is none; an orchestrator's children under it,
// indented, each with its lane (`isChild`), the orchestrator tagged (`isOrchestrator`).
export function TicketSessions({ links, sessions, linkOf }: { links: readonly (TicketSessionLink & { isChild?: boolean; isOrchestrator?: boolean })[]; sessions: readonly Session[] | undefined; linkOf(id: string): string }) {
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
            <li key={link.sessionId} data-child={link.isChild || undefined}>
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
                  <span className={styles.oneLine}>{session.title}</span>
                  {link.isOrchestrator && <span className={styles.orchestratorTag}>{t("sessions.lane.orchestrator")}</span>}
                  {link.isChild && <ChildLane session={session} />}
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
