import type { ReactNode } from "react";
import { Link, NavLink } from "react-router";
import { t } from "../../../shared/lib/i18n/index.ts";
import { PlusIcon } from "../../../shared/ui/icons.tsx";
import { Dot } from "./LifeParts.tsx";
import { ageOf, areaOpenCount, colorVar, type Life } from "./lifeView.ts";
import styles from "./LifeSide.module.css";

const Item = ({ to, end, icon, label, count, isSub }: { to: string; end?: boolean; icon?: ReactNode; label: string; count?: number | null; isSub?: boolean }) => (
  <NavLink to={to} end={end} className={({ isActive }) => [styles.item, isSub ? styles.sub : "", isActive ? styles.current : ""].join(" ")}>
    {icon !== undefined && <span className={styles.icon}>{icon}</span>}
    <span className={styles.label}>{label}</span>
    {count !== undefined && count !== null && <small className={styles.count}>{count}</small>}
  </NavLink>
);

// `app` FR-39: the side column of every LifeOS page, the current page highlighted, the vault's state at its bottom.
export function LifeSide({ life, now, onNewArea }: { life: Life; now: number; onNewArea(): void }) {
  return (
    <nav className={styles.side} aria-label={t("life.side.label")}>
      <Item to="/life" end icon="☀" label={t("life.side.today")} count={life.counts.dueOrLate} />
      <Item to="/life/todo" icon="✅" label={t("life.side.todo")} count={life.counts.open} />
      <Item to="/life/notes" icon="📝" label={t("life.side.notes")} count={life.counts.notes} />
      <h3 className={styles.heading}>{t("life.side.areas")}</h3>
      {life.areas.map((area) => (
        <div key={area.id}>
          <Item to={`/life/areas/${area.id}`} icon={<Dot color={colorVar(area.color)} />} label={area.name} count={areaOpenCount(area.id, life)} />
          {life.projects
            .filter((p) => p.areaId === area.id)
            .map((p) => (
              <Item key={p.id} to={`/life/projects/${p.id}`} label={p.name} isSub />
            ))}
        </div>
      ))}
      <button type="button" className={`${styles.item} ${styles.new}`} onClick={onNewArea}>
        <span className={styles.icon}>
          <PlusIcon />
        </span>
        {t("life.side.newArea")}
      </button>
      <VaultLine vault={life.vault} now={now} />
    </nav>
  );
}

// `app` FR-39, `life` BR-06: the vault's state.
function VaultLine({ vault, now }: { vault: Life["vault"]; now: number }) {
  if (vault.state === "none")
    return (
      <Link className={styles.vault} to="/life/notes">
        {t("life.vault.none")}
      </Link>
    );
  const text =
    vault.state === "demo"
      ? t("life.vault.demo")
      : vault.state === "failed"
        ? t("life.vault.failed", { error: vault.error ?? "" })
        : vault.state === "conflict"
          ? t("life.vault.conflict")
          : vault.syncedAt === null
            ? t("life.vault.notYet")
            : t("life.vault.saved", { age: ageOf(vault.syncedAt, now) });
  const isDanger = vault.state === "failed" || vault.state === "conflict";
  return (
    <p className={isDanger ? `${styles.vault} ${styles.danger}` : styles.vault} role={isDanger ? "alert" : undefined} title={vault.path ?? undefined}>
      {text}
    </p>
  );
}
