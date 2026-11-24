import { describe, expect, it } from "vitest";
import type { SessionWait } from "../data/sessionView.ts";
import { answersOf, countdownText, isAnswerComplete, isAnswered, isLabelsOnly, isOneTap, isResolvedCode, permissionAnswerOf, readOnlyReason, sentOutcomeOf, timeLeft, type AnswerDraft } from "./waits.ts";

const NOW = Date.parse("2026-11-16T10:00:00.000Z");

const question = (overrides: Partial<NonNullable<SessionWait["questions"]>[number]> = {}) => ({
  question: "Which colour?",
  header: "Colour",
  options: [
    { label: "Blue", description: null },
    { label: "Red", description: null },
  ],
  multiSelect: false,
  ...overrides,
});

const buildWait = (overrides: Partial<SessionWait> = {}): SessionWait => ({
  stamp: "5e1c0d2a-7b3f-4c91-8a6e-000000000001",
  kind: "question",
  agentId: null,
  at: "2026-11-16T09:55:00.000Z",
  isWaiting: true,
  waitUntil: "2026-11-16T10:08:12.000Z",
  isRead: false,
  questions: [question()],
  toolName: null,
  summary: null,
  description: null,
  ...overrides,
});

const sizes = question({ question: "Which sizes?", header: null, multiSelect: true, options: [{ label: "S", description: null }, { label: "M", description: null }] });

describe("waits (sessions-live FR-74, FR-75)", () => {
  describe("countdown", () => {
    it("gives the time left until the deadline, by the second", () => {
      expect(timeLeft(buildWait(), NOW)).toBe(492_000);
      expect(countdownText(492_000)).toBe("Encore 8 min 12");
      expect(countdownText(65_000)).toBe("Encore 1 min 05");
      expect(countdownText(42_000)).toBe("Encore 42 s");
    });

    it("turns read-only at zero, with « Délai dépassé »", () => {
      const wait = buildWait({ waitUntil: "2026-11-16T10:00:00.000Z" });
      expect(timeLeft(wait, NOW)).toBeNull();
      expect(readOnlyReason(wait, NOW)).toBe("Délai dépassé : réponds dans Claude Code");
    });

    it("says the phone mode was off when the hook did not wait", () => {
      const wait = buildWait({ isWaiting: false, waitUntil: null });
      expect(timeLeft(wait, NOW)).toBeNull();
      expect(readOnlyReason(wait, NOW)).toBe("Réponds dans Claude Code : réponses dans Selo Ops désactivées");
    });

    it("gives no reason while the wait is open", () => {
      expect(readOnlyReason(buildWait(), NOW)).toBeNull();
    });
  });

  describe("answer form", () => {
    it("sends a single question with one choice on one tap", () => {
      expect(isOneTap([question()])).toBe(true);
      expect(isOneTap([question({ multiSelect: true })])).toBe(false);
      expect(isOneTap([question(), sizes])).toBe(false);
    });

    it("enables « Envoyer » once every question has an option or a text", () => {
      const questions = [question(), sizes];
      const partial: AnswerDraft = { "Which colour?": { picked: ["Blue"], text: "" } };
      const blank: AnswerDraft = { ...partial, "Which sizes?": { picked: [], text: "   " } };
      const complete: AnswerDraft = { ...partial, "Which sizes?": { picked: [], text: "XL" } };
      expect(isAnswerComplete(questions, {})).toBe(false);
      expect(isAnswerComplete(questions, partial)).toBe(false);
      expect(isAnswerComplete(questions, blank)).toBe(false);
      expect(isAnswerComplete(questions, complete)).toBe(true);
    });

    it("ticks a question once it has an option or a text", () => {
      expect(isAnswered(question(), {})).toBe(false);
      expect(isAnswered(question(), { "Which colour?": { picked: [], text: "  " } })).toBe(false);
      expect(isAnswered(question(), { "Which colour?": { picked: ["Blue"], text: "" } })).toBe(true);
      expect(isAnswered(question(), { "Which colour?": { picked: [], text: "Green" } })).toBe(true);
    });

    it("lays options with no description side by side", () => {
      expect(isLabelsOnly(question())).toBe(true);
      expect(isLabelsOnly(question({ options: [{ label: "Blue", description: "Calm." }, { label: "Red", description: null }] }))).toBe(false);
    });

    it("sends each question's option, a multi-select's labels, or the text typed, trimmed", () => {
      const questions = [question(), sizes];
      expect(answersOf(questions, { "Which colour?": { picked: ["Red"], text: "" }, "Which sizes?": { picked: ["S", "M"], text: "" } })).toEqual({ "Which colour?": "Red", "Which sizes?": ["S", "M"] });
      expect(answersOf(questions, { "Which colour?": { picked: ["Red"], text: " Green " }, "Which sizes?": { picked: ["S"], text: "" } })).toEqual({ "Which colour?": "Green", "Which sizes?": ["S"] });
    });

    it("denies with the message typed, trimmed, or with none", () => {
      expect(permissionAnswerOf("allow", "ignored")).toEqual({ behavior: "allow" });
      expect(permissionAnswerOf("deny", "  Pas maintenant.  ")).toEqual({ behavior: "deny", message: "Pas maintenant." });
      expect(permissionAnswerOf("deny", "  ")).toEqual({ behavior: "deny" });
    });

    it("reads a 409 as « Déjà résolue », any other failure as an error", () => {
      expect(isResolvedCode("wait_resolved")).toBe(true);
      expect(isResolvedCode("validation_failed")).toBe(false);
      expect(isResolvedCode(null)).toBe(false);
    });
  });

  describe("release (sessions-live FR-75, `session` BR-33)", () => {
    it("reads a release sent as « Relâchée », any other answer as « Réponse envoyée »", () => {
      expect(sentOutcomeOf({ release: true })).toBe("released");
      expect(sentOutcomeOf({ behavior: "allow" })).toBe("sent");
      expect(sentOutcomeOf({ answers: { "Which colour?": "Blue" } })).toBe("sent");
    });
  });
});
