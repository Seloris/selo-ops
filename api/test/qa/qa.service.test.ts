import { describe, expect, it } from "vitest";
import { reportOf } from "../../src/features/qa/qa.service.js";
import type { ConversationMessage } from "../../src/features/sessions/sessions.schema.js";

// `qa` BR-04, BR-05: the report read from the recette's last message of Claude.

const claude = (text: string, offset = 1): ConversationMessage => ({ offset, role: "claude", at: null, parts: [{ kind: "text", text }], received: null });
const block = (json: unknown) => `\`\`\`qa-report\n${typeof json === "string" ? json : JSON.stringify(json)}\n\`\`\``;
const check = (overrides: Record<string, unknown> = {}) => ({ title: "Code promo", verdict: "passed", steps: ["Ouvrir le panier"], expected: "Le code reste", observed: "Le code reste", evidence: "", ...overrides });
const FOOTER = "---\n## ✅ JOB DONE\n> Recette ciblée du panier terminée.";

describe("reportOf", () => {
  it("reads a well-formed report followed by the done footer", () => {
    // Arrange
    const text = `Résumé : un KO.\n\n${block({ summary: "Un KO", checks: [check(), check({ verdict: "failed", severity: "major" }), check({ verdict: "blocked", severity: null })] })}\n\n${FOOTER}`;

    // Act
    const read = reportOf([claude(text)]);

    // Assert
    expect(read.isMalformed).toBe(false);
    expect(read.report?.summary).toBe("Un KO");
    expect(read.report?.checks.map((c) => [c.verdict, c.severity])).toEqual([["passed", null], ["failed", "major"], ["blocked", null]]);
  });

  it("keeps three backticks inside a JSON string of the evidence", () => {
    // Arrange
    const text = block({ summary: "OK", checks: [check({ evidence: "```\nTypeError: x is undefined\n```" })] });

    // Act
    const read = reportOf([claude(text)]);

    // Assert
    expect(read.report?.checks[0]?.evidence).toBe("```\nTypeError: x is undefined\n```");
  });

  it("says malformed for a block that is not JSON, or a failed check without a severity", () => {
    // Act
    const notJson = reportOf([claude(block("{ summary: oups"))]);
    const noSeverity = reportOf([claude(block({ summary: "KO", checks: [check({ verdict: "failed" })] }))]);
    const passedWithSeverity = reportOf([claude(block({ summary: "OK", checks: [check({ severity: "minor" })] }))]);

    // Assert
    expect(notJson).toEqual({ report: null, isMalformed: true });
    expect(noSeverity).toEqual({ report: null, isMalformed: true });
    expect(passedWithSeverity).toEqual({ report: null, isMalformed: true });
  });

  it("finds no report when the last message of Claude holds none, even if an earlier one did", () => {
    // Arrange
    const earlier = claude(block({ summary: "OK", checks: [check()] }), 1);

    // Act
    const read = reportOf([earlier, claude("Je relance le test.", 2)]);

    // Assert
    expect(read).toEqual({ report: null, isMalformed: false });
  });

  it("reads the last message of Claude with text, past the person's and a tool-only one", () => {
    // Arrange
    const messages: ConversationMessage[] = [
      claude(block({ summary: "OK", checks: [check()] }), 1),
      { offset: 2, role: "claude", at: null, parts: [{ kind: "tool", name: "Bash", target: "git status" }], received: null },
    ];

    // Act
    const read = reportOf(messages);

    // Assert
    expect(read.report?.checks).toHaveLength(1);
  });
});
