import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isBranchName } from "../settings/settings.models.js";
import type { Session, TrackStep, WorkTrack } from "./sessions.schema.js";

// `session` BR-89: what a work's track reads its steps from, as the list gives them.
type TrackFacts = Pick<
  Session,
  "isOutsideSelo" | "isLanding" | "isOrchestrator" | "isDevAgent" | "isBugMonitor" | "isResearch" | "isRecette" | "flow" | "skill" | "blueprint" | "trail" | "step" | "substep" | "commits" | "review" | "landingEntry"
>;

const VERIFIED = new Set(["review", "suites", "try", "merge"]);
// A `commit` mark is no code of its own (a mockup's, a blueprint's): the commits, `docs(` left out, say it.
const BUILT = new Set(["tests", "code"]);

// `session` BR-89: the furthest step a work reached, from its run's steps and marks, its review and its landing; a step
// with no event of its own (a fastlane's « Cadré ») is done once a later one is. Null for what is no work. A `docs(`
// commit (the blueprint's own, a mockup, a bootstrap spec) is no code: it never makes « Construit ».
export function trackOf(s: TrackFacts, merged: WorkTrack["merged"]): WorkTrack | null {
  if (s.isOutsideSelo || s.isLanding || s.isOrchestrator || s.isDevAgent || s.isBugMonitor || s.isResearch || s.isRecette) return null;
  if (s.flow === "free" && s.blueprint === null && s.review === null && s.landingEntry === null && merged === null) return null;
  const marks = [...s.trail.map((t) => ({ skill: t.skill, substep: t.substep })), { skill: s.skill, substep: s.substep }];
  const review = s.landingEntry?.review ?? s.review;
  const isReviewDone = review !== null && (review.kind === "none" || (s.landingEntry !== null ? !s.landingEntry.isHeld : s.review?.isValidated === true));
  const reached: TrackStep =
    merged !== null ? "merged"
    : isReviewDone ? "review"
    : review !== null || s.landingEntry !== null || marks.some((m) => m.substep !== null && VERIFIED.has(m.substep)) ? "verified"
    : (s.skill !== "blueprint" && s.commits.some((c) => !c.subject.startsWith("docs("))) || marks.some((m) => m.skill !== "blueprint" && m.substep !== null && BUILT.has(m.substep)) ? "built"
    : marks.some((m) => m.skill === "build" || (m.skill === "blueprint" && m.substep === "commit")) ? "framed"
    : "asked";
  return { reached, merged };
}

// `session` BR-90: each branch's target as selo records it on the worktree's branch (`git config branch.{b}.seloTarget`),
// read from the repository's config file, no git process (the list runs every 5 s): a name git would not take is none.
// shortcut: `[include]`d files and `branch.{b}.seloTarget` written in the dotted form are not read; selo writes neither.
export function readBranchTargets(gitDir: string): Map<string, string> {
  let text: string;
  try {
    text = readFileSync(join(gitDir, "config"), "utf8");
  } catch {
    return new Map();
  }
  const targets = new Map<string, string>();
  let branch: string | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const section = /^\[\s*([^\s\]"]+)(?:\s+"((?:[^"\\]|\\.)*)")?\s*\]/.exec(line);
    if (section !== null) {
      branch = section[1]?.toLowerCase() === "branch" && section[2] !== undefined ? section[2].replace(/\\(.)/g, "$1") : null;
      continue;
    }
    const entry = /^([A-Za-z][A-Za-z0-9-]*)\s*=\s*(.*)$/.exec(line);
    if (branch === null || entry === null || entry[1]?.toLowerCase() !== "selotarget") continue;
    const value = (entry[2] ?? "").replace(/^"(.*)"$/, "$1").trim();
    if (isBranchName(value)) targets.set(branch, value);
  }
  return targets;
}
