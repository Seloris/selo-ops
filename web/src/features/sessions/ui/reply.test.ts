import { describe, expect, it } from "vitest";
import { canSendReply, isInterruptible, isNearLimit, isQueueable, replyBlockText, replyErrorText, replyOptions } from "./reply.ts";

describe("isQueueable (sessions-live FR-151)", () => {
  it("queues a message only for a session at work in the background", () => {
    expect(isQueueable({ replyBlock: "working", isInBackground: true })).toBe(true);
    expect(isQueueable({ replyBlock: "working", isInBackground: false })).toBe(false);
    expect(isQueueable({ replyBlock: null, isInBackground: true })).toBe(false);
    expect(isQueueable({ replyBlock: "waiting", isInBackground: true })).toBe(false);
  });
});

describe("isInterruptible (sessions-live FR-236)", () => {
  const working = { replyBlock: "working", isInBackground: true, flow: "free", isOutsideSelo: false } as const;

  it("cuts the turn of a session of the export at work in the background only", () => {
    expect(isInterruptible(working)).toBe(true);
    expect(isInterruptible({ ...working, replyBlock: null })).toBe(false);
    expect(isInterruptible({ ...working, flow: "launch" })).toBe(false);
    expect(isInterruptible({ ...working, isOutsideSelo: true })).toBe(false);
  });
});

describe("replyOptions", () => {
  it("offers « Oui, commit » then « Continue » on « Commit à valider »", () => {
    expect(replyOptions({ state: "awaiting-commit" })).toEqual(["Oui, commit", "Continue"]);
  });

  it.each([["turn-ended"], ["job-done"], ["stopped"]] as const)("offers « Continue » alone on %s", (state) => {
    expect(replyOptions({ state })).toEqual(["Continue"]);
  });
});

describe("canSendReply", () => {
  it("refuses a blank text and accepts any other up to 2000 characters", () => {
    expect(canSendReply("  \n ")).toBe(false);
    expect(canSendReply(" Relance les tests ")).toBe(true);
    expect(canSendReply("a".repeat(2000))).toBe(true);
    expect(canSendReply("a".repeat(2001))).toBe(false);
  });
});

describe("isNearLimit (sessions-live FR-71)", () => {
  it("shows the count from 1800 characters", () => {
    expect(isNearLimit("a".repeat(1799))).toBe(false);
    expect(isNearLimit("a".repeat(1800))).toBe(true);
  });
});

describe("replyBlockText (sessions-live FR-127)", () => {
  it.each([
    ["archived", "Session archivée"],
    ["cli_off", "Mode CLI désactivé dans Réglages"],
    ["working", "La session travaille encore"],
    ["waiting", "Indisponible : la session attend ta réponse. Revient une fois le tour fini."],
    ["held", "Ouverte dans l'app Claude ou un terminal : continue-la là-bas"],
    ["replied", "Réponse envoyée · la session reprend"],
    ["gone", "Dossier de la session introuvable"],
  ] as const)("words %s", (block, text) => {
    expect(replyBlockText(block)).toBe(text);
  });

  it("says nothing while the session takes a reply", () => {
    expect(replyBlockText(null)).toBeNull();
  });
});

describe("replyErrorText", () => {
  it("says why in the page's words, Claude Code's own as the detail", () => {
    expect(replyErrorText("claude_not_found", "spawn claude ENOENT")).toBe("Claude Code introuvable : spawn claude ENOENT");
    expect(replyErrorText("run_changed", "")).toBe("La session a changé entre-temps : relis-la avant de répondre.");
    expect(replyErrorText("not_resumable", "")).toBe("La session a changé entre-temps : relis-la avant de répondre.");
    expect(replyErrorText("validation_failed", "The request is invalid")).toBe("La réponse doit faire 1 à 2000 caractères et ne pas commencer par « - ».");
    expect(replyErrorText("held_elsewhere", "")).toBe("La session a été ouverte dans l'app Claude ou un terminal : continue-la là-bas.");
  });

  it("keeps the problem's detail for a code it does not know", () => {
    expect(replyErrorText("other", "Boom")).toBe("Boom");
    expect(replyErrorText(null, "")).toBe("L’API ne répond pas.");
  });
});
