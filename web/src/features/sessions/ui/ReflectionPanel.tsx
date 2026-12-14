import { useState } from "react";
import { diffRows } from "../../../shared/lib/diffRows.ts";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { DiffTable } from "../../../shared/ui/DiffTable.tsx";
import { ErrorMessage } from "../../../shared/ui/ErrorMessage.tsx";
import { LoadingState } from "../../../shared/ui/LoadingState.tsx";
import type { Reflection, ReflectionProposal } from "../data/useReflection.ts";
import { proposalGroups } from "./reflectionView.ts";
import styles from "./ReflectionPanel.module.css";

// sessions-live FR-212, `reflection` BR-03 to BR-05: a session's reflection in the dock, once it ran: « Ce qui a freiné »,
// « Fait seule » and « À valider · {n} ». Every text is the model's: rendered as text, the change in the diff table.
export function ReflectionPanel({
  reflection,
  isLoading,
  error,
  isPending,
  onSettle,
}: {
  reflection: Reflection | undefined;
  isLoading: boolean;
  error: string | null;
  isPending: boolean;
  onSettle(proposal: ReflectionProposal, isAccepted: boolean): void;
}) {
  if (reflection === undefined) {
    if (error !== null) return <ErrorMessage>{t("sessions.reflection.loadError")}</ErrorMessage>;
    return isLoading ? <LoadingState>{t("sessions.reflection.loading")}</LoadingState> : null;
  }
  const { waiting, settled } = proposalGroups(reflection.proposals);
  return (
    <div className={styles.panel}>
      {reflection.blockers.length > 0 && (
        <section className={styles.part}>
          <h5 className={styles.title}>{t("sessions.reflection.blockers")}</h5>
          {reflection.blockers.map((b, i) => (
            <div key={i} className={styles.lesson}>
              <span>{b.what}</span>
              {b.cause !== null && <small className={styles.muted}>{b.cause}</small>}
            </div>
          ))}
        </section>
      )}
      {reflection.done.length > 0 && (
        <section className={styles.part}>
          <h5 className={styles.title}>{t("sessions.reflection.done")}</h5>
          <ul className={styles.list}>
            {reflection.done.map((d, i) => (
              <li key={i}>
                {d.text} <small className={styles.muted}>· {t(`sessions.reflection.destination.${d.destination}`)}</small>
              </li>
            ))}
          </ul>
        </section>
      )}
      {reflection.proposals.length > 0 && (
        <section className={styles.part}>
          <h5 className={styles.title}>{t("sessions.reflection.toValidate", { count: waiting.length })}</h5>
          {[...waiting, ...settled].map((p) => (
            <Proposal key={p.index} proposal={p} isPending={isPending} onSettle={(isAccepted) => onSettle(p, isAccepted)} />
          ))}
        </section>
      )}
    </div>
  );
}

function Proposal({ proposal: p, isPending, onSettle }: { proposal: ReflectionProposal; isPending: boolean; onSettle(isAccepted: boolean): void }) {
  const [isChangeShown, setChangeShown] = useState(false);
  const status = p.status === "refused" ? t("sessions.reflection.refused") : p.ticketId !== null ? t("sessions.reflection.acceptedTicket", { id: p.ticketId }) : t("sessions.reflection.accepted");
  return (
    <div className={`${styles.lesson} ${p.status === "waiting" ? styles.proposal : ""}`}>
      <span>
        <b>{p.title}</b>
      </span>
      <small className={styles.muted}>
        {t(`sessions.reflection.scope.${p.scope}`)} · <span className={styles.mono}>{p.file}</span>
      </small>
      <span>{p.text}</span>
      {(p.alsoSeenOn.length > 0 || p.status === "waiting") && (
        <small className={styles.muted}>
          {[p.alsoSeenOn.length > 0 ? t("sessions.reflection.alsoSeenOn", { works: p.alsoSeenOn.map((w) => `« ${w} »`).join(", ") }) : null, p.status === "waiting" ? t(`sessions.reflection.hint.${p.scope}`) : null]
            .filter((part) => part !== null)
            .join(" ")}
        </small>
      )}
      <div className={styles.actions}>
        {p.status === "waiting" ? (
          <>
            <Button size="sm" variant="primary" disabled={isPending} onClick={() => onSettle(true)}>
              {t("sessions.reflection.accept")}
            </Button>
            <Button size="sm" disabled={isPending} onClick={() => onSettle(false)}>
              {t("sessions.reflection.refuse")}
            </Button>
          </>
        ) : (
          <span className={styles.muted}>{status}</span>
        )}
        {p.change !== "" && (
          <Button size="sm" variant="ghost" aria-expanded={isChangeShown} onClick={() => setChangeShown(!isChangeShown)}>
            {t(isChangeShown ? "sessions.reflection.hideChange" : "sessions.reflection.showChange")}
          </Button>
        )}
      </div>
      {isChangeShown && (
        <div className={styles.diff}>
          <DiffTable rows={diffRows(p.change)} gapLabel={(count) => tn("sessions.files.gap", count)} />
        </div>
      )}
    </div>
  );
}
