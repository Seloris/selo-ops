import { t, tn, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import type { ReflectionSummary } from "../data/useReflection.ts";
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

// `reflection` BR-01, sessions-live FR-212: the work's reflection as the list sums it up.
export type ReflectionShown = Pick<ReflectionSummary, "state" | "blockerCount"> & Partial<Pick<ReflectionSummary, "waitingCount">>;
// FR-209, the mockup's row: a reflection whose proposals wait on the person leads its row's line.
export const isReflectionWaiting = (s: Pick<Session, "track">, reflection: ReflectionShown | null | undefined) =>
  s.track?.merged != null && reflection?.state === "done" && (reflection.waitingCount ?? 0) > 0;
const isReflecting = (track: Track, reflection: ReflectionShown | null | undefined) =>
  track.reached === "merged" && (reflection?.state === "running" || reflection?.state === "done");

// BR-89: every step up to the one reached done, the next one current; « Mergé » is itself the current step once reached;
// a review of kind `none` reads « Sans review », struck through, one under corrections « Corrections · {kind} »;
// once merged, « Réflexion : rien » (done, muted) until a reflection runs, then « Réflexion » current, and once it ran
// « Réflexion · {n} blocages », current in the done colour.
export function trackStepsOf(track: Track, reviewKind: ReviewKind | null, target: string, isCorrectingNow = false, reflection: ReflectionShown | null = null): ShownStep[] {
  const reached = TRACK_STEPS.indexOf(track.reached);
  const isRunning = isReflecting(track, reflection);
  const isMergedNow = track.reached === "merged" && !isRunning;
  const current = isMergedNow ? reached : reached + 1;
  return TRACK_STEPS.map((step, index) => {
    const isSkipped = step === "review" && reviewKind === "none";
    const isNothing = step === "reflection" && isMergedNow;
    const state: StepState = isSkipped ? "skip" : isNothing ? "done" : index === current ? "now" : index < current ? "done" : "todo";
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
          : isNothing
            ? t("sessions.track.reflectionNone")
            : step === "reflection" && isRunning && reflection?.state === "done"
              ? tn("sessions.track.reflectionBlockers", reflection.blockerCount)
              : t(`sessions.track.step.${step}` as MessageKey);
    const isOk = step === "merged" ? isMergedNow : step === "reflection" && isRunning && reflection?.state === "done";
    return { step, label, state, isOk };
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
// {raison} », « En cours · {étape} »; once merged, its reflection: « · Réflexion en cours », « · {n} blocages relevés »,
// and « Réflexion · {n} blocages » alone while its proposals wait; null when it has none of these to say.
export function trackRowText(
  s: Pick<Session, "track" | "branches" | "review" | "landingEntry">,
  step: string | null,
  isReviewWaiting: boolean,
  reflection: ReflectionShown | null = null,
): string | null {
  if (s.track === null) return null;
  const review = workReviewOf(s);
  if (isReviewWaiting && review !== null) return reviewText(review);
  if (s.track.merged !== null) {
    if (isReflectionWaiting(s, reflection)) return tn("sessions.track.reflectionBlockers", reflection?.blockerCount ?? 0);
    const head = t("sessions.track.mergedInto", { branch: s.track.merged.branch });
    if (isReflecting(s.track, reflection))
      return `${head} · ${reflection?.state === "done" ? tn("sessions.track.reflectionFound", reflection.blockerCount) : t("sessions.track.reflectionRunning")}`;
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
