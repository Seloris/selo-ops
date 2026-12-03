import { createContext, useContext, type ReactNode } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { ChatIcon } from "../../../shared/ui/icons.tsx";
import { refTitleText, splitRefs, type SessionRef } from "./sessionRefs.ts";
import styles from "./SessionRefText.module.css";

// sessions-live FR-161: what the page knows to turn a session's id into its chip; none outside Sessions live.
export interface SessionRefs {
  resolve: (ref: string) => SessionRef | null;
  onOpen: (id: string) => void;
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

// A plain text with each reference to a known session as its chip.
export function SessionRefText({ text }: { text: string }) {
  return (
    <>
      {splitRefs(text).map((piece, i) => (piece.isRef ? <SessionRefChip key={i} text={piece.text} /> : piece.text))}
    </>
  );
}
