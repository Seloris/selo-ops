import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { Button } from "../../../shared/ui/Button.tsx";
import { Card } from "../../../shared/ui/Card.tsx";
import type { PrTarget, RecapCard as Recap } from "./recapCard.ts";
import styles from "./RecapCard.module.css";

// `project` BR-11: a work's « Récap » card, read-only: its changelog entry, its developer's recap, its counts, then the links
// known and not to where it sits.
export function RecapCard({ card, onOpenPr, onOpenSession }: { card: Recap; onOpenPr?(pr: PrTarget): void; onOpenSession(id: string): void }) {
  const { pr, devId, landingId, counts } = card;
  return (
    <div className={styles.box}>
      <Card>
        <h3 className={styles.heading}>{t("workbench.recap.title")}</h3>
        {card.changelog.map((entry) => (
          <p key={entry} className={styles.text}>
            {entry}
          </p>
        ))}
        {card.recap !== null && <p className={styles.text}>{card.recap}</p>}
        {counts !== null && (
          <p className={styles.counts}>
            {tn("workbench.detail.files", counts.files)} · <span className={styles.added}>+{counts.added}</span> <span className={styles.removed}>−{counts.removed}</span>
          </p>
        )}
        {(pr !== null || devId !== null || landingId !== null) && (
          <div className={styles.links}>
            {pr !== null && (
              <Button size="sm" variant="quiet" onClick={() => onOpenPr?.(pr)}>
                {t("workbench.recap.pr")}
              </Button>
            )}
            {devId !== null && (
              <Button size="sm" variant="quiet" onClick={() => onOpenSession(devId)}>
                {t("workbench.recap.dev")}
              </Button>
            )}
            {landingId !== null && (
              <Button size="sm" variant="quiet" onClick={() => onOpenSession(landingId)}>
                {t("workbench.recap.landing")}
              </Button>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
