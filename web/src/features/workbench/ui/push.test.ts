import { describe, expect, it } from "vitest";
import { hiddenCountOf, pushButtonOf, pushErrorText, pushToastOf, type PushState } from "./push.ts";

const state = (over: Partial<PushState> = {}): PushState => ({ branch: "main", remote: "origin", count: 3, isRunning: false, reason: null, detail: null, ...over });
const blocked = (reason: PushState["reason"], detail: string | null = null) => state({ remote: null, count: null, reason, detail });

describe("pushButtonOf (workbench FR-86)", () => {
  it("counts the commits to push, one or several", () => {
    expect(pushButtonOf(state(), false)).toEqual({ label: "Push (3)", title: undefined, isEnabled: true });
    expect(pushButtonOf(state({ count: 1 }), false).label).toBe("Push (1)");
  });

  it("says why nothing can be pushed", () => {
    expect(pushButtonOf(state({ count: 0, reason: "nothing_to_push" }), false)).toEqual({ label: "Push", title: "Rien à pousser", isEnabled: false });
    expect(pushButtonOf(blocked("no_remote"), false).title).toBe("Aucun dépôt distant");
    expect(pushButtonOf(blocked("branch_missing"), false).title).toBe("Aucune branche locale « main »");
    expect(pushButtonOf(blocked("upstream_other_name", "develop"), false).title).toBe("« main » suit une branche d’un autre nom, « develop » : Selo Ops ne pousse que vers la même branche");
    expect(pushButtonOf(blocked("push_unavailable"), false).title).toBe("Ce Selo Ops tourne dans un worktree : seul celui du checkout de base pousse");
    expect(pushButtonOf(blocked("git_failed", "fatal: bad object"), false).title).toBe("git n’a pas pu lire le dépôt : fatal: bad object");
    expect(pushButtonOf(blocked("git_failed"), false).title).toBe("git n’a pas pu lire le dépôt");
  });

  it("reads « Push en cours… » while a push runs, whatever else holds", () => {
    const running = { label: "Push en cours…", title: undefined, isEnabled: false };
    expect(pushButtonOf(state({ isRunning: true }), false)).toEqual(running);
    expect(pushButtonOf({ ...blocked("git_failed", "fatal"), isRunning: true }, false)).toEqual(running);
  });

  it("stays disabled until the state is read, and says when it cannot be", () => {
    expect(pushButtonOf(undefined, false)).toEqual({ label: "Push", title: undefined, isEnabled: false });
    expect(pushButtonOf(undefined, true)).toEqual({ label: "Push", title: "Selo Ops n’a pas pu lire l’état du push", isEnabled: false });
  });

  it("keeps the last state read when a refresh fails", () => {
    expect(pushButtonOf(state(), true).label).toBe("Push (3)");
  });
});

describe("pushErrorText (workbench FR-88, project BR-82)", () => {
  const CODES = {
    push_changed: "La branche a changé depuis : relis la liste avant de pousser.",
    remote_ahead: "Le dépôt distant a des commits que « main » n’a pas. Récupère-les d’abord dans le dépôt.",
    push_running: "Un autre push de ce projet est en cours.",
    landing_running: "Un merge est en cours dans ce projet : attends sa fin.",
    push_unavailable: "Ce Selo Ops tourne dans un worktree : seul celui du checkout de base pousse.",
    no_remote: "Aucun dépôt distant.",
    branch_missing: "Aucune branche locale « main ».",
    upstream_other_name: "« main » suit une branche d’un autre nom : Selo Ops ne pousse que vers la même branche.",
    nothing_to_push: "Rien à pousser : le dépôt distant a déjà tous ces commits.",
    credentials_refused: "Identifiants absents ou refusés par le dépôt distant.",
    remote_unreachable: "Le dépôt distant est injoignable ou introuvable.",
    branch_protected: "Le dépôt distant protège « main » : il refuse un push direct.",
    push_rejected: "Le dépôt distant a refusé ces commits.",
    push_unconfirmed: "Le dépôt distant n’a pas confirmé le push : il est peut-être passé, vérifie le dépôt distant.",
    hook_refused: "Le hook pre-push du projet a refusé le push.",
    git_failed: "git a échoué.",
    push_timeout: "Le push n’a pas fini à temps et a été arrêté : il est peut-être passé, vérifie le dépôt distant.",
    not_found: "Projet introuvable.",
  };
  it.each(Object.entries(CODES))("words %s", (code, text) => {
    expect(pushErrorText(code, "main", true)).toBe(text);
  });

  it("says a push with no answer may have gone through, never a list that only failed to load", () => {
    expect(pushErrorText(null, "main", true)).toBe("Selo Ops n’a pas répondu : le push est peut-être passé, vérifie le dépôt distant.");
    expect(pushErrorText(null, "main", false)).toBe("Selo Ops n’a pas répondu.");
  });

  it("says an unknown code is an unknown error, an object's own property included", () => {
    expect(pushErrorText("teapot", "main", true)).toBe("Erreur inconnue.");
    expect(pushErrorText("toString", "main", true)).toBe("Erreur inconnue.");
  });
});

describe("the list and the toast (workbench FR-87, FR-88)", () => {
  it("counts the commits past those listed", () => {
    expect(hiddenCountOf({ count: 230, commits: Array.from({ length: 200 }, () => ({ shortSha: "abc1234", subject: "x" })) })).toBe(30);
    expect(hiddenCountOf({ count: 1, commits: [{ shortSha: "abc1234", subject: "x" }] })).toBe(0);
  });

  it("names the count, the remote and the branch pushed", () => {
    expect(pushToastOf({ branch: "main", remote: "origin", count: 3 })).toBe("3 commits poussés vers origin/main");
    expect(pushToastOf({ branch: "develop", remote: "github", count: 1 })).toBe("1 commit poussé vers github/develop");
  });
});
