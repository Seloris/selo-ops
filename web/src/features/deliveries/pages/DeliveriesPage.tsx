import { useMemo, useState } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import { readStored } from "../../../shared/lib/storage.ts";
import { useNow } from "../../../shared/lib/useNow.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { EmptyState } from "../../../shared/ui/EmptyState.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import { PageTitle } from "../../../shared/ui/PageTitle.tsx";
import { localDay } from "../../projects/ui/changelog.ts";
import { SESSIONS_SETTINGS_KEY, projectOrderOf } from "../../sessions/ui/projectOrder.ts";
import { useOpenWorkbench } from "../../workbench/data/useOpenWorkbench.ts";
import { useArchivedTicketsQueries, useTicketsQueries } from "../../workbench/data/useTickets.ts";
import { ticketOfSession } from "../../workbench/ui/ticketSessions.ts";
import { useDeliveriesQuery } from "../data/useDeliveriesQuery.ts";
import { DAYS_STEP, deliveryDays, firstDay, hasOlder } from "../ui/deliveries.ts";
import { DeliveryDays, DeliveryErrors } from "../ui/DeliveryDays.tsx";
import styles from "./DeliveriesPage.module.css";

// deliveries FR-01 to FR-05: what landed each day, per project, read-only.
export function DeliveriesPage() {
  const query = useDeliveriesQuery();
  const [days, setDays] = useState(DAYS_STEP);
  const openWorkbench = useOpenWorkbench();
  const today = localDay(useNow(60_000));
  const from = firstDay(today, days);
  // Read when the page opens: Sessions live sets it on another page.
  const [order] = useState(() => projectOrderOf(readStored(SESSIONS_SETTINGS_KEY)));
  const projects = useMemo(() => query.data ?? [], [query.data]);
  const shown = useMemo(() => deliveryDays(projects, order, from), [projects, order, from]);
  const shownIds = useMemo(() => [...new Set(shown.flatMap((d) => d.projects.map((p) => p.id)))], [shown]);
  const ticketQueries = useTicketsQueries(shownIds);
  const archivedQueries = useArchivedTicketsQueries(shownIds);
  const ticketsById = new Map(shownIds.map((id, i) => [id, [...(ticketQueries[i]?.data?.tickets ?? []), ...(archivedQueries[i]?.data?.tickets ?? [])]]));
  const failed = projects.flatMap((p) => (p.error === null ? [] : [{ id: p.id, name: p.name, error: p.error }]));

  return (
    <div className={styles.page}>
      <div className={styles.top}>
        <PageTitle>{t("deliveries.page.title")}</PageTitle>
        <p className={styles.sub}>{t("deliveries.page.sub")}</p>
      </div>
      <div className={styles.content}>
        {query.isPending ? (
          <LoadingState>{t("deliveries.page.loading")}</LoadingState>
        ) : query.isError ? (
          <ErrorMessage>{t("deliveries.page.error", { message: query.error.message || t("deliveries.page.errorUnknown") })}</ErrorMessage>
        ) : (
          <>
            <DeliveryErrors projects={failed} />
            {shown.length === 0 ? (
              <EmptyState>{t("deliveries.page.empty", { days })}</EmptyState>
            ) : (
              <DeliveryDays
                days={shown}
                today={today}
                ticketOf={(projectId, sha, sessionId) => {
                  const tickets = ticketsById.get(projectId) ?? [];
                  // `ticket` BR-07: the ticket that recorded this landing commit, else the one linked to its session (BR-11).
                  return tickets.find((ticket) => ticket.landed?.sha === sha) ?? (sessionId === null ? null : ticketOfSession(tickets, sessionId));
                }}
                onOpenTicket={(projectId, ticketId) => openWorkbench(projectId, "landings", undefined, undefined, ticketId)}
                onOpenCommit={(projectId, sha) => openWorkbench(projectId, "landings", undefined, sha)}
              />
            )}
            {hasOlder(projects, from) && (
              <div className={styles.more}>
                <Button size="sm" variant="ghost" onClick={() => setDays(days + DAYS_STEP)}>
                  {t("deliveries.page.more")}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
