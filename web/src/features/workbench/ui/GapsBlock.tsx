import type { components } from "../../../api/schema.d.ts";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { gapKey, type TicketGap } from "./ticketMove.ts";
import styles from "./Tickets.module.css";

type Session = components["schemas"]["SessionRow"];
export type GapFix = TicketGap["fixes"][number];

// `workbench` FR-74, `ticket` BR-30: « Écarts à régler · {n} », one line per ticket out of sync with its session: « #{n}
// {titre} » opening its detail, its reason in grey, the session found opened in Sessions live, its fixes, the first
// primary; a failed fix keeps its line with its reason. None: not shown.
export function GapsBlock({
  gaps,
  titleOf,
  sessions,
  pendingKey,
  errors,
  onFix,
  onOpenTicket,
  onOpenSession,
}: {
  gaps: readonly TicketGap[];
  titleOf(ticketId: number): string;
  // The export's sessions, undefined while unread.
  sessions: readonly Session[] | undefined;
  // The line whose fix is on its way, its buttons disabled.
  pendingKey: string | null;
  errors: Readonly<Record<string, string>>;
  onFix(gap: TicketGap, fix: GapFix): void;
  onOpenTicket(ticketId: number): void;
  onOpenSession(sessionId: string): void;
}) {
  if (gaps.length === 0) return null;
  return (
    <section className={styles.gaps} aria-label={t("workbench.gaps.title", { count: gaps.length })}>
      <h3 className={styles.gapsHead}>{t("workbench.gaps.title", { count: gaps.length })}</h3>
      <ul className={styles.gapList}>
        {gaps.map((gap) => {
          const key = gapKey(gap);
          const reason = gap.kind === "stalled" ? `workbench.gaps.reason.${gap.stall ?? "session_gone"}` : `workbench.gaps.reason.${gap.kind}`;
          const session = gap.sessionId === null ? undefined : sessions?.find((s) => s.id === gap.sessionId);
          const error = errors[key];
          return (
            <li key={key} className={styles.gap}>
              <div className={styles.gapText}>
                <button type="button" className={styles.gapTicket} onClick={() => onOpenTicket(gap.ticketId)}>
                  #{gap.ticketId} {titleOf(gap.ticketId)}
                </button>
                <span className={styles.muted}>{t(reason as MessageKey)}</span>
                {gap.sessionId !== null && (
                  <button type="button" className={styles.gapSession} title={t("workbench.gaps.openSession")} onClick={() => onOpenSession(gap.sessionId ?? "")}>
                    {/* Its own name: its title may be the ticket's (`session` BR-75), shown twice. */}
                    {session?.name ?? t("workbench.gaps.unknownSession", { id: gap.sessionId.slice(0, 8) })}
                  </button>
                )}
                {error !== undefined && <ErrorMessage>{t("workbench.gaps.failed", { reason: error })}</ErrorMessage>}
              </div>
              <div className={styles.gapFixes}>
                {gap.fixes.map((fix, index) => (
                  <Button key={fix} size="sm" variant={index === 0 ? "primary" : "quiet"} disabled={pendingKey !== null} onClick={() => onFix(gap, fix)}>
                    {t(`workbench.gaps.fix.${fix}`)}
                  </Button>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
