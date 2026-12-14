import { describe, expect, it } from "vitest";
import type { Session } from "../data/sessionView.ts";
import { branchChainOf, doneWithoutYouToday, phoneSteps, reviewText, trackRowText, trackStepsOf } from "./track.ts";

type Track = NonNullable<Session["track"]>;
const track = (reached: Track["reached"], merged: Track["merged"] = null): Track => ({ reached, merged });
const states = (steps: ReturnType<typeof trackStepsOf>) => steps.map((s) => `${s.label}:${s.state}`);

describe("trackStepsOf (`session` BR-89, sessions-live FR-208)", () => {
  it("checks every step up to the one reached and marks the next one current", () => {
    expect(states(trackStepsOf(track("asked"), null, "main"))).toEqual(["Demandé:done", "Cadré:now", "Construit:todo", "Vérifié:todo", "En review:todo", "Mergé:todo", "Réflexion:todo"]);
    // A fastlane's « Cadré », with no event of its own, is done once a later step is.
    expect(states(trackStepsOf(track("built"), null, "main")).slice(0, 4)).toEqual(["Demandé:done", "Cadré:done", "Construit:done", "Vérifié:now"]);
  });

  it("names the review waiting by its kind, the current step in amber", () => {
    const steps = trackStepsOf(track("verified"), "code", "main");
    expect(steps[4]).toEqual({ step: "review", label: "En review · code", state: "now", isOk: false });
    expect(trackStepsOf(track("verified"), "functional+code", "main")[4]?.label).toBe("En review · fonctionnelle et code");
    expect(trackStepsOf(track("review"), "plan", "main")[4]).toMatchObject({ label: "En review · plan", state: "done" });
  });

  it("strikes « Sans review » through and makes « Mergé dans {branche} » the current step once merged, « Réflexion : rien » after it", () => {
    const steps = trackStepsOf(track("merged", { branch: "feat/user/daniel", sha: "abc", at: null }), "none", "develop");
    expect(states(steps)).toEqual(["Demandé:done", "Cadré:done", "Construit:done", "Vérifié:done", "Sans review:skip", "Mergé dans feat/user/daniel:now", "Réflexion : rien:todo"]);
    expect(steps[5]?.isOk).toBe(true);
  });

  it("reads « Sans review » before the merge too, and the target when git has not shown the merge's branch", () => {
    expect(trackStepsOf(track("review"), "none", "main")[4]?.state).toBe("skip");
    expect(trackStepsOf(track("review"), "none", "main")[5]).toMatchObject({ label: "Mergé", state: "now", isOk: false });
  });
});

describe("phoneSteps (sessions-live FR-208)", () => {
  it("keeps the step before the current one, the current one and the next", () => {
    expect(phoneSteps(trackStepsOf(track("verified"), "code", "main")).map((s) => s.step)).toEqual(["verified", "review", "merged"]);
    expect(phoneSteps(trackStepsOf(track("asked"), null, "main")).map((s) => s.step)).toEqual(["asked", "framed", "built"]);
    expect(phoneSteps(trackStepsOf(track("merged", { branch: "main", sha: null, at: null }), null, "main")).map((s) => s.step)).toEqual(["review", "merged", "reflection"]);
  });
});

describe("branchChainOf (`session` BR-90)", () => {
  const branches = { work: "worktree-orders-export", target: "feat/user/daniel", base: "develop" };

  it("reads « travail → cible → base », the last arrow yours, « pas encore » once merged", () => {
    expect(branchChainOf(branches, false)).toEqual({ work: "worktree-orders-export", target: "feat/user/daniel", base: "develop", lastArrow: "toi, plus tard" });
    expect(branchChainOf(branches, true).lastArrow).toBe("pas encore");
  });

  it("drops the target when it is the base, and the work branch of a checkout", () => {
    expect(branchChainOf({ work: "worktree-tab-color", target: "main", base: "main" }, false)).toEqual({ work: "worktree-tab-color", target: null, base: "main", lastArrow: null });
    expect(branchChainOf({ ...branches, work: null }, true).work).toBeNull();
  });
});

describe("trackRowText (sessions-live FR-209)", () => {
  const work = (overrides: Partial<Session>) => ({ track: track("verified"), branches: null, review: null, landingEntry: null, ...overrides }) as Session;
  const code = { kind: "code" as const, reason: "migration de base", points: [], isValidated: false, pass: 1, reviewedSha: null };

  it("says a review waiting's kind and reason", () => {
    expect(trackRowText(work({ review: code }), null, true)).toBe("En review · code : migration de base");
    expect(reviewText({ kind: "functional", reason: null })).toBe("En review · fonctionnelle");
  });

  it("says where a work merged, and why no review was asked", () => {
    const merged = track("merged", { branch: "feat/user/daniel", sha: "abc", at: null });
    expect(trackRowText(work({ track: merged }), null, false)).toBe("Mergé dans feat/user/daniel");
    expect(trackRowText(work({ track: merged, review: { ...code, kind: "none", reason: "rien de risqué" } }), null, false)).toBe("Mergé dans feat/user/daniel · sans review : rien de risqué");
    expect(trackRowText(work({ track: merged, review: { ...code, kind: "none", reason: null } }), null, false)).toBe("Mergé dans feat/user/daniel · sans review");
  });

  it("says « En cours · {étape} » at work, nothing otherwise nor for what is no work", () => {
    expect(trackRowText(work({}), "Étape 2 · tests", false)).toBe("En cours · Étape 2 · tests");
    expect(trackRowText(work({}), null, false)).toBeNull();
    expect(trackRowText(work({ track: null }), "Étape 2", false)).toBeNull();
  });
});

describe("doneWithoutYouToday (sessions-live FR-210)", () => {
  const now = new Date(2026, 11, 14, 15, 0).getTime();
  const at = (hours: number) => new Date(2026, 11, 14, hours).toISOString();
  const none = { kind: "none" as const, reason: "rien", points: [], isValidated: false, pass: 1, reviewedSha: null };

  it("keeps the works « Terminé » with no review since midnight", () => {
    const sessions = [
      { id: "a", state: "job-done", review: none, updatedAt: at(9) },
      { id: "b", state: "job-done", review: { ...none, kind: "code" }, updatedAt: at(9) },
      { id: "c", state: "working", review: none, updatedAt: at(9) },
      { id: "d", state: "job-done", review: none, updatedAt: new Date(2026, 11, 13, 23).toISOString() },
      { id: "e", state: "job-done", review: null, updatedAt: at(10) },
    ] as Session[];
    expect(doneWithoutYouToday(sessions, now).map((s) => s.id)).toEqual(["a"]);
  });
});
