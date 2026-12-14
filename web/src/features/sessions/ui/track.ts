import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { isReviewWaiting, type Session } from "../data/sessionView.ts";

// `session` BR-89, BR-90, sessions-live FR-208 to FR-210, `workbench` FR-48: where a work stands and which branch goes
// where. Pure: no React.

type Track = NonNullable<Session["track"]>;
type Branches = NonNullable<Session["branches"]>;
type ReviewKind = NonNullable<Session["review"]>["kind"];
export type TrackStep = Track["reached"];
export type StepState = "done" | "now" | "skip" | "todo";

export const TRACK_STEPS: readonly TrackStep[] = ["asked", "framed", "built", "verified", "review", "merged", "reflection"];

export interface ShownStep {
  step: TrackStep;
  label: string;
  state: StepState;
  // The current step once merged: done, in the done colour.
  isOk: boolean;
}

// The review the work's track reads, as the API's `trackOf` reads it: its landing entry's, else the run's.
export const workReviewOf = (s: Pick<Session, "review" | "landingEntry">): { kind: ReviewKind; reason: string | null } | null => s.landingEntry?.review ?? s.review;

const kindText = (kind: ReviewKind) => t(`sessions.track.kind.${kind}` as MessageKey);

// BR-87, BR-88: a work given a review that works again is on its corrections, nothing waits on the person.
export const isCorrecting = (s: Pick<Session, "state" | "review" | "landingEntry" | "track">): boolean => {
  const review = workReviewOf(s);
  return (s.state === "working" || s.state === "starting") && review !== null && review.kind !== "none" && s.track?.merged == null;
};

// BR-87: the review step waits on the person (amber) only while its review waits or its entry is held, never during
// its corrections.
export const isTrackWaiting = (s: Pick<Session, "state" | "review" | "landingEntry" | "track">): boolean =>
  !isCorrecting(s) && (isReviewWaiting(s) || s.landingEntry?.isHeld === true);

// BR-89: every step up to the one reached done, the next one current; « Mergé » is itself the current step once reached;
// a review of kind `none` reads « Sans review », struck through, one under corrections « Corrections · {kind} »;
// « Réflexion » says « rien » until it runs.
export function trackStepsOf(track: Track, reviewKind: ReviewKind | null, target: string, isCorrectingNow = false): ShownStep[] {
  const reached = TRACK_STEPS.indexOf(track.reached);
  const current = track.reached === "merged" ? reached : reached + 1;
  return TRACK_STEPS.map((step, index) => {
    const isSkipped = step === "review" && reviewKind === "none";
    const state: StepState = isSkipped ? "skip" : index === current ? "now" : index < current ? "done" : "todo";
    const label =
      step === "review"
        ? isSkipped
          ? t("sessions.track.noReview")
          : reviewKind === null
            ? t("sessions.track.step.review")
            : isCorrectingNow && step === "review" && index === current
              ? t("sessions.track.corrections", { kind: kindText(reviewKind) })
              : t("sessions.track.reviewKind", { kind: kindText(reviewKind) })
        : step === "merged"
          ? index <= reached
            ? t("sessions.track.mergedInto", { branch: track.merged?.branch ?? target })
            : t("sessions.track.step.merged")
          : step === "reflection" && reached >= TRACK_STEPS.indexOf("merged")
            ? t("sessions.track.reflectionNone")
            : t(`sessions.track.step.${step}` as MessageKey);
    return { step, label, state, isOk: step === "merged" && track.reached === "merged" };
  });
}

// FR-208: below 640 px, the step before the current one, the current one and the next.
export function phoneSteps(steps: readonly ShownStep[]): ShownStep[] {
  const at = steps.findIndex((s) => s.state === "now");
  return at < 0 ? [...steps] : steps.slice(Math.max(0, at - 1), at + 2);
}

// BR-90: « travail → cible → base », the target left out when it is the base; the last arrow « toi, plus tard » before the
// merge and « pas encore » after it, Selo Ops never moving a target onto the base.
export interface BranchChain {
  work: string | null;
  target: string | null;
  base: string;
  // The work's own arrow, « Selo Ops merge, après ta review » until it merged.
  firstArrow: string | null;
  lastArrow: string | null;
}
export function branchChainOf(branches: Branches, isMerged: boolean): BranchChain {
  const isTargetBase = branches.target === branches.base;
  return {
    work: branches.work,
    target: isTargetBase ? null : branches.target,
    base: branches.base,
    firstArrow: branches.work === null || isMerged ? null : t("sessions.branches.seloMerges"),
    lastArrow: isTargetBase ? null : t(isMerged ? "sessions.branches.notYet" : "sessions.branches.later"),
  };
}

// FR-209, `workbench` FR-72: « En review · {kind} : {raison} ».
export function reviewText(review: { kind: ReviewKind; reason: string | null }): string {
  const head = t("sessions.track.reviewKind", { kind: kindText(review.kind) });
  return review.reason === null ? head : `${head} : ${review.reason}`;
}

// FR-209: a row's line, its work's current step: « En review · code : {raison} », « Mergé dans {branche} · sans review :
// {raison} », « En cours · {étape} »; null when it has none of these to say.
export function trackRowText(s: Pick<Session, "track" | "branches" | "review" | "landingEntry">, step: string | null, isReviewWaiting: boolean): string | null {
  if (s.track === null) return null;
  const review = workReviewOf(s);
  if (isReviewWaiting && review !== null) return reviewText(review);
  if (s.track.merged !== null) {
    const head = t("sessions.track.mergedInto", { branch: s.track.merged.branch });
    if (review?.kind !== "none") return head;
    return `${head} · ${review.reason === null ? t("sessions.track.noReviewShort") : t("sessions.track.noReviewWhy", { reason: review.reason })}`;
  }
  return step === null ? null : t("sessions.track.inProgress", { step });
}

// FR-210: the works « Terminé » with no review (kind `none`) since local midnight, neither archived nor closed.
export function doneWithoutYouToday<S extends Pick<Session, "state" | "review" | "updatedAt" | "isArchived" | "isClosed" | "track">>(sessions: readonly S[], now: number): S[] {
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  return sessions.filter((s) => !s.isArchived && !s.isClosed && s.track !== null && s.state === "job-done" && s.review?.kind === "none" && new Date(s.updatedAt).getTime() >= midnight.getTime());
}
