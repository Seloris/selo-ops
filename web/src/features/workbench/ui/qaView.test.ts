import { describe, expect, it } from "vitest";
import { errorText } from "./workbenchView.ts";
import { countsText, freeQaBlock, qaHandOff, qaRunTitle, qaStateLabel, sortedChecks, type QaCheck } from "./qaView.ts";

const check = (verdict: QaCheck["verdict"], severity: QaCheck["severity"] = null, title = verdict): QaCheck => ({
  title,
  verdict,
  severity,
  steps: [],
  expected: "",
  observed: "",
  evidence: "",
  handedAt: null,
});

describe("qaView (workbench FR-29 to FR-32)", () => {
  it("words the states and the counts", () => {
    expect(qaStateLabel("running")).toBe("En cours");
    expect(qaStateLabel("reported")).toBe("Terminée");
    expect(qaStateLabel("no-report")).toBe("Sans rapport");
    expect(countsText({ passed: 3, failed: 1, blocked: 0 })).toBe("3 OK · 1 KO · 0 bloqué(s)");
  });

  it("names a free recette, cuts a targeted one's text", () => {
    expect(qaRunTitle({ request: null })).toBe("Recette libre (30 min)");
    expect(qaRunTitle({ request: "the login" })).toBe("the login");
    expect(qaRunTitle({ request: "x".repeat(100) })).toHaveLength(80);
  });

  it("puts « KO » first by severity, keeping each check's index in the report", () => {
    const checks = [check("passed"), check("failed", "minor"), check("blocked"), check("failed", "blocker"), check("failed", "major")];
    expect(sortedChecks(checks).map(({ index }) => index)).toEqual([3, 4, 1, 0, 2]);
  });

  it("offers the hand-off on a « KO » only, once, and blocks it while the project has no dev agent", () => {
    expect(qaHandOff(check("passed"), "dev-1")).toEqual({ kind: "hidden" });
    expect(qaHandOff(check("failed", "major"), "dev-1")).toEqual({ kind: "ready" });
    expect(qaHandOff(check("failed", "major"), undefined)).toEqual({ kind: "ready" });
    expect(qaHandOff(check("failed", "major"), null)).toEqual({ kind: "noAgent" });
    const handed = qaHandOff({ verdict: "failed", handedAt: "2026-11-20T10:00:00.000Z" }, null);
    expect(handed.kind).toBe("handed");
    expect(handed.kind === "handed" && /^2026-11-2\d$/.test(handed.date)).toBe(true);
  });

  it("blocks a free recette with sessions-live FR-60's reasons", () => {
    expect(freeQaBlock(null)).toBeNull();
    expect(freeQaBlock("cliOff")).toBe("Active le mode CLI dans Réglages");
    expect(freeQaBlock("apiDown")).toBe("API injoignable : les réglages n’ont pas pu être lus");
  });

  it("words the recette's refusals by their code", () => {
    expect(errorText("already_handed")).toBe("la correction est déjà confiée à l'agent dev");
    expect(errorText("qa_check_not_failed")).toBe("seul un contrôle « KO » se confie");
    expect(errorText("qa_unrecorded")).toBe("Claude Code n'a pas nommé la session de la recette");
  });
});
