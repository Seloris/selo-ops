import { Fragment } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import type { Session } from "../data/sessionView.ts";
import { branchChainOf, isCorrecting, isTrackWaiting, phoneSteps, trackStepsOf, workReviewOf, type ReflectionShown } from "./track.ts";
import styles from "./WorkTrack.module.css";

// sessions-live FR-208, `workbench` FR-48, `session` BR-89, BR-90: a work's track, done steps checked and the current one
// marked (below 640 px only the one before it, it and the next), then its branches, the target in its own tint; nothing
// for what is no work.
// `isCompact`: its short form on one line, no branches (a phone's head while a review waits, FR-202).
// `reflection`: its work's reflection as the list sums it up (`reflection` BR-01), null when unknown.
export function WorkTrack({
  session: s,
  isPhone,
  isCompact = false,
  reflection = null,
}: {
  session: Pick<Session, "state" | "track" | "branches" | "review" | "landingEntry">;
  isPhone: boolean;
  isCompact?: boolean;
  reflection?: ReflectionShown | null;
}) {
  if (s.track === null) return null;
  const review = workReviewOf(s);
  const isWaiting = isTrackWaiting(s);
  const all = trackStepsOf(s.track, review?.kind ?? null, s.branches?.target ?? "", isCorrecting(s), reflection);
  const steps = isPhone ? phoneSteps(all) : all;
  const chain = s.branches === null || isCompact ? null : branchChainOf(s.branches, s.track.merged !== null);
  const parts: { role: "work" | "target" | "base"; name: string }[] =
    chain === null
      ? []
      : [...(chain.work === null ? [] : [{ role: "work" as const, name: chain.work }]), ...(chain.target === null ? [] : [{ role: "target" as const, name: chain.target }]), { role: "base" as const, name: chain.base }];
  return (
    <div className={styles.track}>
      <ol className={`${styles.steps} ${isCompact ? styles.oneLine : ""}`} aria-label={t("sessions.track.label")}>
        {steps.map((step) => (
          <li
            key={step.step}
            data-state={step.state}
            data-step={step.step}
            data-ok={step.isOk || undefined}
            data-waiting={(step.step === "review" && step.state === "now" && isWaiting) || undefined}
            aria-current={step.state === "now" ? "step" : undefined}
          >
            {step.label}
          </li>
        ))}
      </ol>
      {chain !== null && (
        <div className={styles.branches} role="group" aria-label={t("sessions.branches.label")}>
          {parts.map((part, index) => (
            <Fragment key={part.role}>
              {index > 0 && (
                <span className={styles.arrow}>
                  →{part.role === "base" && chain.lastArrow !== null ? <small> {chain.lastArrow}</small> : index === 1 && chain.firstArrow !== null && <small> {chain.firstArrow}</small>}
                </span>
              )}
              {/* Gap: a role's label and its branch wrap together, never the label alone at a line's end. */}
              <span className={styles.part}>
                <span className={styles.role}>{t(`sessions.branches.${part.role}`)}</span>
                <span className={`${styles.branch} ${part.role === "target" ? styles.target : ""}`}>{part.name}</span>
              </span>
            </Fragment>
          ))}
        </div>
      )}
    </div>
  );
}
