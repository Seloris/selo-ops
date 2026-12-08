import { describe, expect, it } from "vitest";
import { errorText } from "./workbenchView.ts";
import { batchOf, countsText, freeQaBlock, generationOf, isGenerationValid, pickedCount, qaHandOff, qaRunTitle, qaStateLabel, sortedChecks, type QaCheck } from "./qaView.ts";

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

  describe("« Générer les tickets » (FR-61, `ticket` BR-20)", () => {
    const full = (verdict: QaCheck["verdict"], title: string, handedAt: string | null = null): QaCheck => ({
      ...check(verdict, verdict === "failed" ? "major" : null),
      title,
      steps: ["Ouvrir", "Cliquer"],
      expected: "Ça marche",
      observed: "Ça casse",
      evidence: "capture.png",
      handedAt,
    });
    const run = (checks: QaCheck[]) => ({ id: "run-1", sessionId: "qa-session", report: { summary: "", checks } });

    it("makes each « KO » a Bug checked and each « Bloqué » a Bug unchecked, an « OK » nothing, as « Créer un bug » fills them", () => {
      // Act
      const lines = generationOf(run([full("passed", "Accueil"), full("blocked", "Photo"), full("failed", "Tri")]), []);

      // Assert
      expect(lines.map((l) => [l.key, l.type, l.title, l.isChecked, l.taken])).toEqual([
        ["run-1:2", "bug", "Tri", true, null],
        ["run-1:1", "bug", "Photo", false, null],
      ]);
      expect(lines[0]?.fields.bug).toEqual({ steps: "1. Ouvrir\n2. Cliquer", expected: "Ça marche", observed: "Ça casse", evidence: "capture.png" });
      expect(lines[0]?.fields.dev.description).toContain("Observé :\nÇa casse");
      expect(lines[0]?.fields.dev.description).toContain("qa-session");
    });

    it("disables a check a ticket records, with its number, and one whose fix was handed", () => {
      // Act
      const lines = generationOf(run([full("failed", "Tri"), full("failed", "Sync", "2026-11-20T10:00:00.000Z"), full("failed", "Bouton")]), [{ id: 7, source: { kind: "recette", key: "run-1:0" } }, { id: 8, source: { kind: "recette", key: "other:2" } }]);

      // Assert
      expect(lines.map((l) => [l.key, l.isChecked, l.taken?.kind ?? null])).toEqual([
        ["run-1:0", false, "ticket"],
        ["run-1:1", false, "handed"],
        ["run-1:2", true, null],
      ]);
      expect(lines[0]?.taken).toEqual({ kind: "ticket", id: 7 });
    });

    it("sends the lines picked with their type's fiche, their check and the recette's session, and waits for every title", () => {
      // Arrange
      const [tri, photo] = generationOf(run([full("failed", "Tri"), full("blocked", "Photo")]), []);
      const lines = [{ ...tri!, type: "dev" as const }, { ...photo!, isChecked: true }];

      // Act
      const batch = batchOf(lines, "qa-session");

      // Assert
      expect(batch.map((b) => [b.type, b.title, Object.keys(b.fields), b.source.key, b.reportedSessionId])).toEqual([
        ["dev", "Tri", ["description"], "run-1:0", "qa-session"],
        ["bug", "Photo", ["steps", "expected", "observed", "evidence"], "run-1:1", "qa-session"],
      ]);
      expect([pickedCount(lines), isGenerationValid(lines)]).toEqual([2, true]);
      expect(isGenerationValid([{ ...photo!, isChecked: true, title: "  " }])).toBe(false);
      expect(isGenerationValid([photo!])).toBe(false);
    });
  });

  it("words the recette's refusals by their code", () => {
    expect(errorText("already_handed")).toBe("la correction est déjà confiée à l'agent dev");
    expect(errorText("qa_check_not_failed")).toBe("seul un contrôle « KO » se confie");
    expect(errorText("qa_unrecorded")).toBe("Claude Code n'a pas nommé la session de la recette");
  });
});
