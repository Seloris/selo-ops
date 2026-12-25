import type { ReactNode } from "react";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { BranchIcon, GearIcon } from "../../../shared/ui/icons.tsx";
import { Button } from "../../../shared/ui/Button.tsx";
import { IconButton } from "../../../shared/ui/IconButton.tsx";
import { SpecChip } from "../../../shared/ui/SpecKind.tsx";
import { VersionCompare } from "../../../shared/ui/VersionCompare.tsx";
import { versionCompareOf } from "../../../shared/lib/versions.ts";
import type { ProjectOverview } from "../data/projectView.ts";
import { LiveDots, StateBar, type LiveItem } from "./ProjectParts.tsx";
import type { SeloUpdateView } from "./seloUpdate.ts";
import { SeloUpdateAction } from "./SeloUpdateAction.tsx";
import styles from "./ProjectCards.module.css";

// projects FR-02: one card per project; FR-30: its gear, beside the card's button, opens its « Réglages du projet » (FR-31); FR-40:
// its « selo » line, its selo version against the developed selo-flow (`developedFlow`, null when unknown); FR-41: its
// update when « En retard »; FR-47: `lead`, the cards of the adds under way, before them, and « Finir l'ajout » of an add
// left unfinished.
export function ProjectCards({
  projects,
  developedFlow,
  liveOf,
  updateOf,
  lead,
  isAddOpen,
  onOpen,
  onOpenSettings,
  onUpdate,
  onFinishAdd,
}: {
  projects: ProjectOverview[];
  developedFlow: string | null;
  liveOf: (p: ProjectOverview) => LiveItem[];
  updateOf: (p: ProjectOverview) => SeloUpdateView;
  // List items.
  lead?: ReactNode;
  isAddOpen: (p: ProjectOverview) => boolean;
  onOpen: (id: string) => void;
  onOpenSettings: (id: string) => void;
  onUpdate: (p: ProjectOverview) => void;
  onFinishAdd: (p: ProjectOverview) => void;
}) {
  return (
    <ul className={styles.grid}>
      {lead}
      {projects.map((p) => {
        const live = liveOf(p);
        const selo = versionCompareOf(p.seloVersion, developedFlow);
        const pages = p.sheets.filter((s) => s.kind === "page").length;
        return (
          <li key={p.id} className={styles.item}>
            <button type="button" className={styles.card} onClick={() => onOpen(p.id)}>
              <span className={styles.head}>
                <span className={styles.name}>{p.name}</span>
                {live.length > 0 && (
                  <span className={styles.live} title={tn("projects.card.sessions", live.length)}>
                    <LiveDots items={live} />
                    {tn("projects.card.sessions", live.length)}
                  </span>
                )}
              </span>
              <span className={styles.git}>
                {p.branch && (
                  <span className={styles.branch}>
                    <BranchIcon />
                    {p.branch}
                  </span>
                )}
                <span>{tn("projects.card.changed", p.changedCount ?? 0)}</span>
                <span>{tn("projects.card.unpushed", p.unpushedCount ?? 0)}</span>
              </span>
              <span className={styles.counts}>
                <span className={styles.count}>
                  <SpecChip kind="page" />
                  {tn("projects.card.pages", pages)}
                </span>
                <span className={styles.count}>
                  <SpecChip kind="domain" />
                  {tn("projects.card.domains", p.sheets.length - pages)}
                </span>
                <span className={styles.count}>
                  <SpecChip kind="blueprint" />
                  {tn("projects.card.blueprints", p.blueprints.length)}
                </span>
              </span>
              {p.blueprints.length > 0 && (
                <span className={styles.states}>
                  <StateBar blueprints={p.blueprints} />
                </span>
              )}
            </button>
            <div className={styles.selo}>
              <span className={styles.seloKey}>{t("projects.card.selo")}</span>
              <VersionCompare {...selo} note={p.seloVersion === null ? t("projects.card.seloMissing") : undefined} />
              {selo.state === "behind" && (
                <span className={styles.update}>
                  <SeloUpdateAction view={updateOf(p)} projectName={p.name} onStart={() => onUpdate(p)} />
                </span>
              )}
            </div>
            {isAddOpen(p) && (
              <div className={styles.finish}>
                <Button size="sm" aria-label={t("projects.setup.card.finishOf", { project: p.name })} onClick={() => onFinishAdd(p)}>
                  {t("projects.setup.card.finish")}
                </Button>
              </div>
            )}
            <span className={styles.gear}>
              <IconButton label={t("projects.settings.open")} onClick={() => onOpenSettings(p.id)}>
                <GearIcon />
              </IconButton>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
