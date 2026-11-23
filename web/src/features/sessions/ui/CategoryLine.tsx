import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { ChevronRightIcon } from "../../../shared/ui/icons.tsx";
import type { Agent } from "../data/sessionView.ts";
import { AgentButtons, AgentIcon, AgentStateLabel, type AgentActions } from "./AgentControls.tsx";
import { CATEGORY_AGENT, type Category, type CategoryBadges } from "./categories.ts";
import styles from "./CategoryLine.module.css";

// sessions-live FR-137, FR-138: a category's line under « Agents », folding its sessions with a click: its icon, name and
// count, the badges rolled up from its sessions, its quiet text, then « Demander » or « Lancer une recette » and « ⋯ »
// « Modèle » (its destination's, `agent`); no state dot, switch, reset nor gauge of its own.
export function CategoryLine({
  category,
  count,
  badges,
  calmText,
  autoText,
  isFolded,
  onToggle,
  agent,
  actions,
  recetteOff,
}: {
  category: Category;
  count: number;
  badges: CategoryBadges;
  calmText: string | null;
  // FR-139: why it unfolded by itself, null otherwise.
  autoText: string | null;
  isFolded: boolean;
  onToggle: () => void;
  // Absent while the API lists no destination for the project: no buttons then.
  agent: Agent | undefined;
  actions: AgentActions;
  recetteOff: string | null;
}) {
  const name = t(`sessions.category.${category}`);
  const kind = CATEGORY_AGENT[category];
  return (
    <div className={`${styles.line} ${styles[kind]} ${isFolded ? "" : styles.unfolded}`}>
      <button type="button" className={styles.toggle} aria-expanded={!isFolded} title={t(isFolded ? "sessions.category.unfold" : "sessions.category.fold", { name })} onClick={onToggle}>
        <span className={styles.chevron}>
          <ChevronRightIcon />
        </span>
        <span className={styles.icon}>
          <AgentIcon kind={kind} />
        </span>
        <span className={styles.name}>{name}</span>
        <span className={styles.count} title={tn("sessions.category.count", count)}>
          {count}
        </span>
        {autoText !== null && <span className={styles.auto}>{autoText}</span>}
        <span className={styles.badges}>
          {badges.toValidate > 0 && <AgentStateLabel tone="warn" label={t("sessions.category.toValidate", { count: badges.toValidate })} />}
          {badges.working > 0 && <AgentStateLabel tone="pulse" label={t("sessions.category.working", { count: badges.working })} />}
          {badges.stopped > 0 && <AgentStateLabel tone="danger" label={tn("sessions.category.stopped", badges.stopped)} />}
        </span>
        {calmText !== null && <span className={styles.calm}>{calmText}</span>}
      </button>
      {agent && (
        <span className={styles.actions}>
          <AgentButtons agent={agent} actions={actions} recetteOff={recetteOff} />
        </span>
      )}
    </div>
  );
}
