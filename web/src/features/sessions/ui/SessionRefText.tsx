import { createContext, useContext, type CSSProperties, type ReactNode } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { ChatIcon } from "../../../shared/ui/icons.tsx";
import { StatusDot } from "../../../shared/ui/StatusDot.tsx";
import { TYPE_COLOR, TYPE_ICON } from "../../workbench/ui/TicketParts.tsx";
import type { TicketPill } from "../../workbench/ui/ticketPill.ts";
import { refTitleText, splitRefs, type RefPiece, type SessionRef } from "./sessionRefs.ts";
import styles from "./SessionRefText.module.css";

// sessions-live FR-161: what the page knows to turn a session's id into its pill; none outside Sessions live.
// FR-181: and a ticket's « #n » into its own, from the tickets of the open session's project.
export interface SessionRefs {
  resolve: (ref: string) => SessionRef | null;
  onOpen: (id: string) => void;
  resolveTicket: (id: number) => TicketPill | null;
  onOpenTicket: (id: number) => void;
  // FR-185: a project's name from its id, for a Selo Ops hand-off or research.
  resolveProject: (id: string) => string | null;
}

export const SessionRefsContext = createContext<SessionRefs | null>(null);

// A session's state, its dot and its word in its colour.
export function SessionState({ state }: { state: NonNullable<SessionRef["state"]> }) {
  return (
    <span className={styles.state} data-tone={state.tone}>
      <StatusDot tone={state.tone} />
      {state.text}
    </span>
  );
}

// The session icon, the start of its title, then its state as a dot and its word.
function SessionPillBody({ title, state }: SessionRef) {
  return (
    <>
      <ChatIcon />
      <span className={styles.title}>{refTitleText(title)}</span>
      {state !== undefined && <SessionState state={state} />}
    </>
  );
}

export function SessionChip({ session, onOpen }: { session: SessionRef; onOpen: (id: string) => void }) {
  const { id, title, state } = session;
  const label = state === undefined ? t("sessions.conversation.sessionRef", { title }) : t("sessions.conversation.sessionRefState", { title, state: state.text });
  return (
    <button type="button" className={`${styles.pill} ${styles.session}`} title={id} aria-label={label} onClick={() => onOpen(id)}>
      <SessionPillBody {...session} />
    </button>
  );
}

// A reference to a known session as its pill, its full id in the tooltip; else `fallback`, its text by default.
export function SessionRefChip({ text, fallback = text }: { text: string; fallback?: ReactNode }) {
  const refs = useContext(SessionRefsContext);
  const session = refs?.resolve(text) ?? null;
  if (refs === null || session === null) return <>{fallback}</>;
  return <SessionChip session={session} onOpen={refs.onOpen} />;
}

// FR-181: a ticket's type's icon and « #n », in its status's colour.
function TicketPillBody({ ticket }: { ticket: TicketPill }) {
  return (
    <>
      {TYPE_ICON[ticket.type]}
      <span className={styles.number}>#{ticket.id}</span>
    </>
  );
}

export const ticketColors = (ticket: TicketPill) => ({ "--c": ticket.color, "--t": TYPE_COLOR[ticket.type] }) as CSSProperties;

// A ticket of the session's project as its pill, a click opening it; else its text.
export function TicketRefChip({ text, id }: { text: string; id: number }) {
  const refs = useContext(SessionRefsContext);
  const ticket = refs?.resolveTicket(id) ?? null;
  if (refs === null || ticket === null) return <>{text}</>;
  const label = t("sessions.conversation.ticketRef", { id: ticket.id, title: ticket.title, status: ticket.status });
  return (
    <button type="button" className={`${styles.pill} ${styles.ticket}`} style={ticketColors(ticket)} title={label} aria-label={label} onClick={() => refs.onOpenTicket(ticket.id)}>
      <TicketPillBody ticket={ticket} />
    </button>
  );
}

// FR-250: whether a piece of the reply field's text names a session or a ticket the page knows.
export const isKnownRef = (refs: SessionRefs, piece: RefPiece): boolean => (piece.ticket !== undefined ? refs.resolveTicket(piece.ticket) !== null : piece.isRef && refs.resolve(piece.text) !== null);

// FR-250: a reference in the reply field, the same pill, which opens nothing.
export function FieldRef({ text }: { text: string }) {
  const refs = useContext(SessionRefsContext);
  const piece = splitRefs(text)[0];
  const ticket = piece?.ticket === undefined ? null : (refs?.resolveTicket(piece.ticket) ?? null);
  if (ticket !== null) {
    const label = t("sessions.reply.ticketRef", { id: ticket.id, title: ticket.title, status: ticket.status });
    return (
      <span role="img" className={`${styles.pill} ${styles.ticket}`} style={ticketColors(ticket)} title={label} aria-label={label}>
        <TicketPillBody ticket={ticket} />
      </span>
    );
  }
  const session = piece?.isRef ? (refs?.resolve(piece.text) ?? null) : null;
  if (session === null) return <>{text}</>;
  const { id, title, state } = session;
  const label = state === undefined ? t("sessions.reply.sessionRef", { title }) : t("sessions.reply.sessionRefState", { title, state: state.text });
  return (
    <span role="img" className={`${styles.pill} ${styles.session}`} title={id} aria-label={label}>
      <SessionPillBody {...session} />
    </span>
  );
}

// A plain text with each reference to a known session or ticket as its pill.
export function SessionRefText({ text }: { text: string }) {
  return (
    <>
      {splitRefs(text).map((piece, i) =>
        piece.ticket !== undefined ? <TicketRefChip key={i} text={piece.text} id={piece.ticket} /> : piece.isRef ? <SessionRefChip key={i} text={piece.text} /> : piece.text,
      )}
    </>
  );
}
