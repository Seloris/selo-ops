import { t } from "../../../shared/lib/i18n/index.ts";
import { ChatIcon } from "../../../shared/ui/icons.tsx";
import type { PillLists } from "../../../shared/ui/PillField.tsx";
import type { Ticket } from "../../workbench/ui/board.ts";
import { TYPE_ICON } from "../../workbench/ui/TicketParts.tsx";
import { ticketPillOf } from "../../workbench/ui/ticketPill.ts";
import { ageMs, type Session } from "../data/sessionView.ts";
import { markedParts, matchingSessions, matchingTickets, pickableSessions, pickableTickets } from "./refPicker.ts";
import { SessionState, ticketColors } from "./SessionRefText.tsx";
import { atRef } from "./sessionRefs.ts";
import { age, sessionPillOf } from "./sessionText.ts";
import styles from "./refLists.module.css";

function Title({ text, query }: { text: string; query: string }) {
  return <span className={styles.title}>{markedParts(text, query).map((part, i) => (part.isMarked ? <b key={i}>{part.text}</b> : part.text))}</span>;
}

// sessions-live FR-251, FR-252: the lists « @ » and « # » open in the « Répondre » of `self`; no « # » while its project's
// tickets cannot be read (`tickets` undefined).
export function refListsOf({ self, sessions, tickets, projectName, now }: { self: Session; sessions: readonly Session[]; tickets: readonly Ticket[] | undefined; projectName: (id: string) => string; now: number }): PillLists {
  const sessionList: PillLists[string] = {
    label: t("sessions.reply.pick.sessions"),
    none: (query) => t("sessions.reply.pick.noSession", { text: query }),
    options: (query) =>
      matchingSessions(pickableSessions(sessions, self), query, projectName).map((s) => {
        const { title, state } = sessionPillOf(s);
        const project = projectName(s.projectId);
        const since = age(ageMs(s, now));
        return {
          text: atRef(s.id),
          label: [title, state?.text, project, s.branch, since].filter(Boolean).join(" · "),
          row: (
            <span className={`${styles.row} ${styles.session}`}>
              <ChatIcon />
              <Title text={title} query={query} />
              {state && <SessionState state={state} />}
              <span className={styles.meta}>
                {project} · {s.branch !== null && <><span className={styles.branch}>{s.branch}</span> · </>}
                {since}
              </span>
            </span>
          ),
        };
      }),
  };
  if (tickets === undefined) return { "@": sessionList };
  return {
    "@": sessionList,
    "#": {
      label: t("sessions.reply.pick.tickets"),
      none: (query) => t("sessions.reply.pick.noTicket", { text: query }),
      options: (query) =>
        matchingTickets(pickableTickets(tickets), query).map((each) => {
          const ticket = ticketPillOf(each);
          return {
            text: `#${ticket.id}`,
            label: `#${ticket.id} · ${ticket.title} · ${ticket.status}`,
            row: (
              <span className={`${styles.row} ${styles.ticket}`} style={ticketColors(ticket)}>
                {TYPE_ICON[ticket.type]}
                <span className={styles.number}>#{ticket.id}</span>
                <Title text={ticket.title} query={query} />
                <span className={styles.status}>{ticket.status}</span>
              </span>
            ),
          };
        }),
    },
  };
}
