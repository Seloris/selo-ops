import type { ExportReview } from "../sessions/sessions.export.js";
import type { SessionStepRow } from "./tickets.table.js";

// `session` BR-91: the four steps of a development session's work, in order.
export const WORK_STEPS = ["framing", "building", "review", "merged"] as const;
export type WorkStep = (typeof WORK_STEPS)[number];

// The main run's facts the export gives (`flow`, `skill`, its blueprint and whether that blueprint is committed); `review`, the review its done footer asks while it waits on the person (`session` BR-93), else null.
export type RunFacts = { id: string; flow: string; skill: string | null; isBlueprintCommitted: boolean; review?: ExportReview | null };

// A selo skill that frames a work, and one that builds it (`session` BR-91).
const FRAMING_SKILLS = new Set(["blueprint", "grill", "mockup"]);
const BUILDING_SKILLS = new Set(["build", "fastlane"]);
// A framing run's commits (a blueprint, a mockup) are never its work's (`session` BR-91).
export const isFramingSkill = (skill: string | null | undefined) => FRAMING_SKILLS.has(skill ?? "");

// `session` BR-91: « Cadrage » while its lane is `blueprint`, or `pilot` before its lane is chosen, until its blueprint is
// committed and, its plan's review waiting (`session` BR-93), validated, or while a grill or a mockup runs; « Construction »
// otherwise, any other development session from its launch.
export function runStepOf(run: RunFacts | null): "framing" | "building" {
  if (run?.review?.kind === "plan") return "framing";
  if (run === null || BUILDING_SKILLS.has(run.skill ?? "") || run.isBlueprintCommitted) return "building";
  return FRAMING_SKILLS.has(run.skill ?? "") || run.flow === "blueprint" || run.flow === "pilot" ? "framing" : "building";
}

export type StepObservation = {
  run: RunFacts | null;
  // Its job done and its work on the base branch, no landing entry of it waiting.
  isMerged: boolean;
  // When the landing entry holding its work became ready; null while none waits.
  waitingSince: string | null;
  now: string;
};

// `session` BR-91, BR-92: the step a session reached after this observation, never backwards but by a return from
// « Review »: a new run of the session (a correction, a reply, the dev agent's) takes it back to « Construction », one
// more return counted; « Review » again only once an entry registered after that return waits; and by a plan's review,
// back in « Cadrage »; and by a « Mergé » read while its work's entry still waits, back in « Review ».
export function nextStep(sessionId: string, prev: SessionStepRow | undefined, o: StepObservation): SessionStepRow {
  const at = new Date(o.now);
  const returns = prev?.returns ?? 0;
  if (prev?.step === "merged") return o.waitingSince === null ? prev : { sessionId, step: "review", returns, runId: o.run?.id ?? null, since: at };
  // A framing run (a blueprint, a grill, a mockup) commits on the base branch before any build: never its work merged.
  const isBuilt = (prev?.step === "building" || prev?.step === "review" || runStepOf(o.run) === "building") && !FRAMING_SKILLS.has(o.run?.skill ?? "");
  if (o.isMerged && isBuilt) return { sessionId, step: "merged", returns, runId: prev?.runId ?? null, since: at };
  if (prev?.step === "review") {
    return o.run !== null && o.run.id !== prev.runId ? { sessionId, step: "building", returns: returns + 1, runId: o.run.id, since: at } : prev;
  }
  if (o.waitingSince !== null && (prev === undefined || returns === 0 || Date.parse(o.waitingSince) > prev.since.getTime())) {
    return { sessionId, step: "review", returns, runId: o.run?.id ?? null, since: at };
  }
  // BR-91: a plan's review waiting takes its work back to « Cadrage ».
  const step = prev?.step === "building" && o.run?.review?.kind !== "plan" ? "building" : runStepOf(o.run);
  if (prev?.step === step) return prev;
  return { sessionId, step, returns, runId: o.run?.id ?? null, since: at };
}

// `session` BR-91, BR-92: a session attached in place of one that builds starts in « Construction », never back in
// « Cadrage », its count kept; in place of one whose work reached « Review », one more return counted.
export function seededStep(sessionId: string, prior: SessionStepRow | undefined, now: string): SessionStepRow | undefined {
  if (prior === undefined || (prior.step !== "building" && prior.step !== "review")) return undefined;
  return { sessionId, step: "building", returns: prior.returns + (prior.step === "review" ? 1 : 0), runId: null, since: new Date(now) };
}
