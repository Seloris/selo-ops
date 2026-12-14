import { describe, expect, it } from "vitest";
import type { Session } from "../data/sessionView.ts";
import { branchChainOf, doneWithoutYouToday, isCorrecting, isReflectionWaiting, isTrackWaiting, phoneSteps, reviewText, trackRowText, trackStepsOf } from "./track.ts";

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
    expect(states(steps)).toEqual(["Demandé:done", "Cadré:done", "Construit:done", "Vérifié:done", "Sans review:skip", "Mergé dans feat/user/daniel:now", "Réflexion : rien:done"]);
    expect(steps[5]?.isOk).toBe(true);
    expect(steps[6]?.isOk).toBe(false);
  });

  it("reads its reflection once merged: « rien » with none, current while it runs, « {n} blocages » once it ran (`reflection` BR-01)", () => {
    const merged = track("merged", { branch: "main", sha: "abc", at: null });
    const none = trackStepsOf(merged, "code", "main", false, { state: "none", blockerCount: 0 });
    expect(states(none).slice(5)).toEqual(["Mergé dans main:now", "Réflexion : rien:done"]);
    const running = trackStepsOf(merged, "code", "main", false, { state: "running", blockerCount: 1 });
    expect(states(running).slice(5)).toEqual(["Mergé dans main:done", "Réflexion:now"]);
    expect(running.map((s) => s.isOk)).toEqual([false, false, false, false, false, false, false]);
    const done = trackStepsOf(merged, "code", "main", false, { state: "done", blockerCount: 2 });
    expect(states(done).slice(5)).toEqual(["Mergé dans main:done", "Réflexion · 2 blocages:now"]);
    expect(done[6]?.isOk).toBe(true);
    expect(trackStepsOf(merged, "code", "main", false, { state: "done", blockerCount: 1 })[6]?.label).toBe("Réflexion · 1 blocage");
    expect(phoneSteps(done).map((s) => s.step)).toEqual(["merged", "reflection"]);
  });

  it("ignores a reflection before the merge", () => {
    expect(trackStepsOf(track("review"), "code", "main", false, { state: "done", blockerCount: 2 })[6]).toMatchObject({ label: "Réflexion", state: "todo", isOk: false });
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
    expect(branchChainOf(branches, false)).toEqual({ work: "worktree-orders-export", target: "feat/user/daniel", base: "develop", firstArrow: "Selo Ops merge, après ta review", lastArrow: "toi, plus tard" });
    expect(branchChainOf(branches, true)).toMatchObject({ firstArrow: null, lastArrow: "pas encore" });
  });

  it("drops the target when it is the base, and the work branch of a checkout", () => {
    expect(branchChainOf({ work: "worktree-tab-color", target: "main", base: "main" }, false)).toEqual({ work: "worktree-tab-color", target: null, base: "main", firstArrow: "Selo Ops merge, après ta review", lastArrow: null });
    expect(branchChainOf({ ...branches, work: null }, true).work).toBeNull();
    expect(branchChainOf({ ...branches, work: null }, false).firstArrow).toBeNull();
  });
});

describe("corrections and waiting (`session` BR-87, BR-88)", () => {
  const code = { kind: "code" as const, reason: "migration", points: [], isValidated: false, pass: 1, reviewedSha: null };
  const held = { worktree: "stop-order", status: "ready" as const, isHeld: true, sha: "6b8d0f2", review: { kind: "functional" as const, reason: "2 choix", points: [] } };
  const s = (overrides: Partial<Session>) => ({ state: "job-done", track: track("verified"), review: null, landingEntry: null, ...overrides }) as Session;

  it("waits on the person while its review waits or its entry is held", () => {
    expect(isTrackWaiting(s({ review: code }))).toBe(true);
    expect(isTrackWaiting(s({ landingEntry: held }))).toBe(true);
    expect(isTrackWaiting(s({ review: { ...code, isValidated: true } }))).toBe(false);
    expect(isTrackWaiting(s({ review: { ...code, kind: "none" } }))).toBe(false);
  });

  it("reads a work given a review that works again as on its corrections, nothing waiting", () => {
    const correcting = s({ state: "working", landingEntry: held });
    expect(isCorrecting(correcting)).toBe(true);
    expect(isTrackWaiting(correcting)).toBe(false);
    expect(isCorrecting(s({ state: "working" }))).toBe(false);
    expect(trackStepsOf(track("verified"), "functional", "main", true)[4]).toMatchObject({ label: "Corrections · fonctionnelle", state: "now" });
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

  it("says a merged work's reflection, running or with its blocking points, in place of why no review (`reflection` BR-01)", () => {
    const merged = work({ track: track("merged", { branch: "main", sha: "abc", at: null }), review: { ...code, kind: "none", reason: "rien" } });
    expect(trackRowText(merged, null, false, { state: "running", blockerCount: 1 })).toBe("Mergé dans main · Réflexion en cours");
    expect(trackRowText(merged, null, false, { state: "done", blockerCount: 2 })).toBe("Mergé dans main · 2 blocages relevés");
    expect(trackRowText(merged, null, false, { state: "done", blockerCount: 2, waitingCount: 0 })).toBe("Mergé dans main · 2 blocages relevés");
    expect(trackRowText(merged, null, false, { state: "done", blockerCount: 2, waitingCount: 1 })).toBe("Réflexion · 2 blocages");
    expect(isReflectionWaiting(merged, { state: "done", blockerCount: 2, waitingCount: 1 })).toBe(true);
    expect(isReflectionWaiting(work({}), { state: "done", blockerCount: 2, waitingCount: 1 })).toBe(false);
    expect(trackRowText(merged, null, false, { state: "none", blockerCount: 0 })).toBe("Mergé dans main · sans review : rien");
    expect(trackRowText(work({}), "Étape 2", false, { state: "done", blockerCount: 2 })).toBe("En cours · Étape 2");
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
    const work = { isArchived: false, isClosed: false, track: { reached: "review", merged: null } };
    const sessions = [
      { ...work, id: "a", state: "job-done", review: none, updatedAt: at(9) },
      { ...work, id: "b", state: "job-done", review: { ...none, kind: "code" }, updatedAt: at(9) },
      { ...work, id: "c", state: "working", review: none, updatedAt: at(9) },
      { ...work, id: "d", state: "job-done", review: none, updatedAt: new Date(2026, 11, 13, 23).toISOString() },
      { ...work, id: "e", state: "job-done", review: null, updatedAt: at(10) },
      { ...work, id: "f", state: "job-done", review: none, updatedAt: at(9), isArchived: true },
      { ...work, id: "g", state: "job-done", review: none, updatedAt: at(9), isClosed: true },
      { ...work, id: "h", state: "job-done", review: none, updatedAt: at(9), track: null },
    ] as Session[];
    expect(doneWithoutYouToday(sessions, now).map((s) => s.id)).toEqual(["a"]);
  });
});
