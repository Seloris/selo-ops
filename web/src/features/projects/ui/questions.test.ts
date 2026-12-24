import { describe, expect, it } from "vitest";
import type { Proposal, Question } from "../data/useQuestions.ts";
import { acceptLabel, answerMeta, askErrorText, failureText, questionTitle, settledText, settleErrorText, stateText, textCheck, tokensText } from "./questions.ts";

const question = (overrides: Partial<Question> = {}): Question => ({
  id: "q1",
  projectId: "p1",
  targetKind: "blueprint",
  path: ".planning/blueprints/2026-01-01-due-date.md",
  preset: null,
  text: "Pourquoi ?",
  state: "running",
  answer: null,
  error: null,
  errorDetail: null,
  model: null,
  durationMs: null,
  tokens: null,
  askedAt: "2026-01-01T00:00:00.000Z",
  startedAt: "2026-01-01T00:00:00.000Z",
  answeredAt: null,
  developedAt: null,
  proposals: [],
  agentSessionId: null,
  ...overrides,
});

const age = (ms: number) => `${Math.floor(ms / 1000)} s`;
const NOW = Date.parse("2026-01-01T00:00:12.000Z");

describe("a folder not trusted (project BR-65)", () => {
  it("says why a research could not start, its folder named", () => {
    expect(failureText(question({ state: "failed", error: "folder-not-trusted", errorDetail: "C:/code/app" }))).toBe("Claude Code ne fait pas confiance à ce dossier : C:/code/app");
  });

  it("says it of a proposal's development", () => {
    expect(settleErrorText("folder_not_trusted", "app")).toBe("Claude Code ne fait pas confiance à ce dossier : rien n’a été lancé.");
  });
});

describe("textCheck", () => {
  it("refuses an empty or blank text", () => {
    expect([textCheck(""), textCheck("   ")].map((c) => c.isSendable)).toEqual([false, false]);
  });

  it("accepts up to 2000 characters, trimmed, and refuses one more", () => {
    expect(textCheck(` ${"a".repeat(2000)} `)).toEqual({ count: 2000, isSendable: true, isTooLong: false });
    expect(textCheck("a".repeat(2001))).toEqual({ count: 2001, isSendable: false, isTooLong: true });
  });
});

describe("questionTitle", () => {
  it("gives a preset's name, else the text", () => {
    expect(questionTitle(question({ preset: "explain", text: null }))).toBe("Explique-moi vite");
    expect(questionTitle(question())).toBe("Pourquoi ?");
  });
});

describe("stateText", () => {
  it("gives « En cours » with the time elapsed since the researcher was sent it, its wait « En file » left out", () => {
    expect(stateText(question({ startedAt: "2026-01-01T00:00:05.000Z" }), NOW, age)).toBe("En cours · 7 s");
  });

  it("gives « Répondu » and « Échec »", () => {
    expect(stateText(question({ state: "answered" }), NOW, age)).toBe("Répondu");
    expect(stateText(question({ state: "failed" }), NOW, age)).toBe("Échec");
  });

  it("gives « En file » while it waits for the researcher", () => {
    expect(stateText(question({ state: "queued" }), NOW, age)).toBe("En file");
  });
});

describe("proposals (sessions-live FR-131)", () => {
  const proposal = (overrides: Partial<Proposal> = {}): Proposal => ({ kind: "development", title: "T", text: "X", status: "waiting", settledAt: null, bugId: null, ...overrides });

  it("words each kind's « Oui »", () => {
    expect(acceptLabel("development", "ledger")).toBe("Oui, l’envoyer à ledger/dev");
    expect(acceptLabel("idea", "ledger")).toBe("Oui, la noter dans les idées");
    expect(acceptLabel("bug", "ledger")).toBe("Oui, le noter dans les bugs");
  });

  it("shrinks a settled one to its line", () => {
    const at = "2026-01-01T00:00:02.000Z";
    expect(settledText(proposal({ status: "accepted", settledAt: at }), "ledger", NOW, age)).toBe("Envoyée à ledger/dev · 10 s");
    expect(settledText(proposal({ kind: "idea", status: "accepted", settledAt: at }), "ledger", NOW, age)).toBe("Notée dans les idées");
    expect(settledText(proposal({ kind: "bug", status: "accepted", settledAt: at, bugId: "B-7" }), "ledger", NOW, age)).toBe("Notée dans les bugs · B-7");
    expect(settledText(proposal({ status: "refused", settledAt: at }), "ledger", NOW, age)).toBe("Refusée");
  });

  it("says why a « Oui » was refused", () => {
    expect(settleErrorText("no_dev_agent", "ledger")).toBe("Démarre ledger/dev pour lui confier ce développement");
    expect(settleErrorText("research_developed", "ledger")).toBe("Cette recherche est déjà envoyée à ledger/dev");
    expect(settleErrorText(null, "ledger")).toBe("Selo Ops ne répond pas.");
  });
});

describe("failureText", () => {
  it("says « Interrompue » for a run cut by Selo Ops stopping", () => {
    expect(failureText(question({ state: "failed", error: "interrupted" }))).toBe("Interrompue");
  });

  it("words a research's failures", () => {
    expect(failureText(question({ state: "failed", error: "malformed" }))).toBe("La réponse de la recherche n’a pas la forme attendue");
  });

  it("adds Claude Code's own words", () => {
    expect(failureText(question({ state: "failed", error: "run-failed", errorDetail: "API Error: 529" }))).toBe("La réponse a échoué : API Error: 529");
  });
});

describe("askErrorText", () => {
  it("says why a question was refused, in French", () => {
    expect(askErrorText(409)).toBe("« Lancer les sessions en CLI » est désactivé : la recherche ne peut pas démarrer.");
    expect(askErrorText(404)).toBe("Ce fichier n’est plus dans le projet.");
    expect(askErrorText(null)).toBe("Selo Ops ne répond pas.");
    expect(askErrorText(409, "quota_near")).toBe("Quota proche : la recherche ne démarrera qu’une fois le quota sous le seuil de « Réglages ».");
  });
});

describe("tokensText", () => {
  it("gives the four kinds summed, abbreviated, with each kind's exact count in the tooltip", () => {
    // Arrange
    const answered = question({ state: "answered", tokens: { input: 18, cacheRead: 38_400, cacheWrite: 6_150, output: 912 } });

    // Act
    const text = tokensText(answered);

    // Assert
    // French typography: a narrow no-break space before the unit and between thousands.
    const n = " ";
    expect(text?.label).toBe(`45${n}k tokens`);
    expect(text?.hint).toBe(`45${n}480 tokens : Entrée 18 · Cache lu 38${n}400 · Cache écrit 6${n}150 · Sortie 912`);
  });

  it("gives nothing for an answer kept without its tokens", () => {
    expect(tokensText(question({ state: "answered" }))).toBeNull();
  });
});

describe("answerMeta", () => {
  it("gives the model and the duration", () => {
    expect(answerMeta(question({ state: "answered", model: "claude-sonnet-5-5", durationMs: 41_000 }), age)).toBe("claude-sonnet-5-5 · 41 s");
  });
});
