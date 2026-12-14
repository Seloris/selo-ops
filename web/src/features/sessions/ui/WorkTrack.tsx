import { Fragment } from "react";
import { t } from "../../../shared/lib/i18n/index.ts";
import type { Session } from "../data/sessionView.ts";
import { branchChainOf, phoneSteps, trackStepsOf, workReviewOf } from "./track.ts";
import styles from "./WorkTrack.module.css";

// sessions-live FR-208, `workbench` FR-48, `session` BR-89, BR-90: a work's track, done steps checked and the current one
// marked (below 640 px only the one before it, it and the next), then its branches, the target in its own tint; nothing
// for what is no work.
export function WorkTrack({ session: s, isPhone }: { session: Pick<Session, "track" | "branches" | "review" | "landingEntry">; isPhone: boolean }) {
  if (s.track === null) return null;
  const review = workReviewOf(s);
  const all = trackStepsOf(s.track, review?.kind ?? null, s.branches?.target ?? "");
  const steps = isPhone ? phoneSteps(all) : all;
  const chain = s.branches === null ? null : branchChainOf(s.branches, s.track.merged !== null);
  const parts: { role: "work" | "target" | "base"; name: string }[] =
    chain === null
      ? []
      : [...(chain.work === null ? [] : [{ role: "work" as const, name: chain.work }]), ...(chain.target === null ? [] : [{ role: "target" as const, name: chain.target }]), { role: "base" as const, name: chain.base }];
  return (
    <div className={styles.track}>
      <ol className={styles.steps} aria-label={t("sessions.track.label")}>
        {steps.map((step) => (
          <li
            key={step.step}
            data-state={step.state}
            data-ok={step.isOk || undefined}
            data-waiting={(step.step === "review" && step.state === "now" && review !== null) || undefined}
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
                  →{part.role === "base" && chain.lastArrow !== null && <small> {chain.lastArrow}</small>}
                </span>
              )}
              <span className={styles.role}>{t(`sessions.branches.${part.role}`)}</span>
              <span className={`${styles.branch} ${part.role === "target" ? styles.target : ""}`}>{part.name}</span>
            </Fragment>
          ))}
        </div>
      )}
    </div>
  );
}
