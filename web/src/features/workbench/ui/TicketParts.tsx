import type { CSSProperties, ReactNode } from "react";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { BugIcon, BulbIcon, CodeIcon } from "../../../shared/ui/icons.tsx";
import type { TicketType } from "./board.ts";
import styles from "./Tickets.module.css";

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
