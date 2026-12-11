import { createContext, useContext, type ReactNode } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { ChatIcon } from "../../../shared/ui/icons.tsx";
import { refTitleText, splitRefs, type SessionRef } from "./sessionRefs.ts";
import styles from "./SessionRefText.module.css";

// sessions-live FR-161: what the page knows to turn a session's id into its chip; none outside Sessions live.
// FR-181: and a ticket's « #n » into a link, from the tickets of the open session's project.
export interface SessionRefs {
  resolve: (ref: string) => SessionRef | null;
  onOpen: (id: string) => void;
  resolveTicket: (id: number) => { id: number; title: string } | null;
  onOpenTicket: (id: number) => void;
  // FR-185: a project's name from its id, for a Selo Ops hand-off or research.
  resolveProject: (id: string) => string | null;
}

export const SessionRefsContext = createContext<SessionRefs | null>(null);

export function SessionChip({ session, onOpen }: { session: SessionRef; onOpen: (id: string) => void }) {
  const title = refTitleText(session.title);
  return (
    <button type="button" className={styles.chip} title={session.id} aria-label={t("sessions.conversation.sessionRef", { title })} onClick={() => onOpen(session.id)}>
      <ChatIcon />
      <span className={styles.title}>{title}</span>
    </button>
  );
}

// A reference to a known session as a chip with the start of its title, its full id in the tooltip; else `fallback`, its
// text by default.
export function SessionRefChip({ text, fallback = text }: { text: string; fallback?: ReactNode }) {
  const refs = useContext(SessionRefsContext);
  const session = refs?.resolve(text) ?? null;
  if (refs === null || session === null) return <>{fallback}</>;
  return <SessionChip session={session} onOpen={refs.onOpen} />;
}

// FR-181: a ticket of the session's project as a link that opens it, its title in the tooltip; else its text.
export function TicketRefLink({ text, id }: { text: string; id: number }) {
  const refs = useContext(SessionRefsContext);
  const ticket = refs?.resolveTicket(id) ?? null;
  if (refs === null || ticket === null) return <>{text}</>;
  const label = t("sessions.conversation.ticketRef", { id: ticket.id, title: ticket.title });
  return (
    <button type="button" className={styles.ticket} title={label} aria-label={label} onClick={() => refs.onOpenTicket(ticket.id)}>
      {text}
    </button>
  );
}

// A plain text with each reference to a known session as its chip, and to a known ticket as its link.
export function SessionRefText({ text }: { text: string }) {
  return (
    <>
      {splitRefs(text).map((piece, i) =>
        piece.ticket !== undefined ? <TicketRefLink key={i} text={piece.text} id={piece.ticket} /> : piece.isRef ? <SessionRefChip key={i} text={piece.text} /> : piece.text,
      )}
    </>
  );
}
