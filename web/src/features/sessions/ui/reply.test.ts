import { describe, expect, it } from "vitest";
import { canSendReply, replyErrorText, replyOptions } from "./reply.ts";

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

describe("replyErrorText", () => {
  it("says why in the page's words, Claude Code's own as the detail", () => {
    expect(replyErrorText("claude_not_found", "spawn claude ENOENT")).toBe("Claude Code introuvable : spawn claude ENOENT");
    expect(replyErrorText("run_changed", "")).toBe("La session a changé entre-temps : relis-la avant de répondre.");
    expect(replyErrorText("not_resumable", "")).toBe("La session a changé entre-temps : relis-la avant de répondre.");
    expect(replyErrorText("validation_failed", "The request is invalid")).toBe("La réponse doit faire 1 à 2000 caractères et ne pas commencer par « - ».");
  });

  it("keeps the problem's detail for a code it does not know", () => {
    expect(replyErrorText("other", "Boom")).toBe("Boom");
    expect(replyErrorText(null, "")).toBe("L’API ne répond pas.");
  });
});
