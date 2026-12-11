import { describe, expect, it } from "vitest";
import type { SessionWait } from "../data/sessionView.ts";
import { answerSetOf, answersByWaitOf, answersOf, composerAnswersOf, isAnswerComplete, isAnswered, isLabelsOnly, isOneTap, isOpenWait, isResolvedCode, mergedWaitOf, otherConfirmOf, permissionAnswerOf, readOnlyReason, sentOutcomeOf, waitGroupsOf, type AnswerDraft } from "./waits.ts";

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
  questions: [question()],
  toolName: null,
  summary: null,
  description: null,
  ...overrides,
});

const sizes = question({ question: "Which sizes?", header: null, multiSelect: true, options: [{ label: "S", description: null }, { label: "M", description: null }] });

describe("waits (sessions-live FR-74, FR-75)", () => {
  describe("open or read-only", () => {
    it("takes an answer while the hook holds it", () => {
      expect(isOpenWait(buildWait(), NOW)).toBe(true);
    });

    it("turns read-only once the hook stopped holding it, with « Le délai de Selo Ops est passé »", () => {
      const wait = buildWait({ waitUntil: "2026-11-16T10:00:00.000Z" });
      expect(isOpenWait(wait, NOW)).toBe(false);
      expect(readOnlyReason(wait, NOW)).toBe("Le délai de Selo Ops est passé : réponds dans Claude Code");
    });

    it("says the phone mode was off when the hook did not wait", () => {
      const wait = buildWait({ isWaiting: false, waitUntil: null });
      expect(isOpenWait(wait, NOW)).toBe(false);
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

    describe("an other answer confirmed with Entrée, as an option tapped", () => {
      const shape = question({ question: "Which shape?", header: "Shape" });
      const typed = (text: string, rest: AnswerDraft = {}): AnswerDraft => ({ "Which colour?": { picked: [], text }, ...rest });

      it("sends a single question", () => {
        expect(otherConfirmOf([question()], typed("Green"), 0)).toBe("send");
        expect(otherConfirmOf([sizes], { "Which sizes?": { picked: ["S"], text: "XL" } }, 0)).toBe("send");
      });

      it("moves a set to its next question left unanswered", () => {
        expect(otherConfirmOf([question(), sizes, shape], typed("Green"), 0)).toBe(1);
        expect(otherConfirmOf([question(), sizes, shape], typed("Green", { "Which sizes?": { picked: ["S"], text: "" } }), 0)).toBe(2);
        expect(otherConfirmOf([sizes, shape, question()], typed("Green", { "Which sizes?": { picked: ["S"], text: "" } }), 2)).toBe(1);
      });

      it("sends a set its text leaves complete", () => {
        expect(otherConfirmOf([question(), sizes], typed("Green", { "Which sizes?": { picked: ["S"], text: "" } }), 0)).toBe("send");
      });

      it("does nothing for a blank text", () => {
        expect(otherConfirmOf([question()], typed("   "), 0)).toBeNull();
        expect(otherConfirmOf([question(), sizes], {}, 0)).toBeNull();
      });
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

  // Ticket #225: two AskUserQuestion calls of one message, pending at the same time.
  describe("one set of questions (sessions-live FR-75)", () => {
    const first = buildWait({ stamp: "a", at: "2026-11-16T09:55:00.000Z", questions: [question()] });
    const second = buildWait({ stamp: "b", at: "2026-11-16T09:55:01.000Z", questions: [sizes] });
    const allow = buildWait({ stamp: "p", kind: "permission", questions: null, toolName: "Bash" });

    it("puts the open question waits of one asker in one group, in order; a permission stays its own", () => {
      expect(waitGroupsOf([first, allow, second], NOW).map((g) => g.map((w) => w.stamp))).toEqual([["a", "b"], ["p"]]);
    });

    it("keeps apart a read-only wait and a subagent's", () => {
      const late = buildWait({ stamp: "r", waitUntil: "2026-11-16T09:59:00.000Z" });
      const agent = buildWait({ stamp: "s", agentId: "agent-1" });
      expect(waitGroupsOf([first, late, agent, second], NOW).map((g) => g.map((w) => w.stamp))).toEqual([["a", "b"], ["r"], ["s"]]);
    });

    it("merges a group's questions, the first wait's then the next's", () => {
      expect(mergedWaitOf([first, second]).questions?.map((q) => q.question)).toEqual(["Which colour?", "Which sizes?"]);
      expect(mergedWaitOf([first])).toBe(first);
    });

    it("gives each wait the answers to its own questions, or the release", () => {
      expect(answersByWaitOf([first, second], { answers: { "Which colour?": "Red", "Which sizes?": ["S"] } })).toEqual([
        { stamp: "a", body: { answers: { "Which colour?": "Red" } } },
        { stamp: "b", body: { answers: { "Which sizes?": ["S"] } } },
      ]);
      expect(answersByWaitOf([first, second], { release: true })).toEqual([
        { stamp: "a", body: { release: true } },
        { stamp: "b", body: { release: true } },
      ]);
    });
  });

  describe("release (sessions-live FR-75, `session` BR-33)", () => {
    it("reads a release sent as « Relâchée », any other answer as « Réponse envoyée »", () => {
      expect(sentOutcomeOf({ release: true })).toBe("released");
      expect(sentOutcomeOf({ behavior: "allow" })).toBe("sent");
      expect(sentOutcomeOf({ answers: { "Which colour?": "Blue" } })).toBe("sent");
    });
  });
  describe("« Répondre » answering the set (sessions-live FR-177)", () => {
    const unsent = () => false;

    it("takes the composer as the answer while the session's only wait is an open question set", () => {
      const first = buildWait();
      const second = buildWait({ stamp: "second", questions: [sizes] });
      expect(answerSetOf([first, second], NOW, unsent)).toEqual([first, second]);
    });

    it("keeps the composer disabled for a permission, a read-only wait or several waits", () => {
      expect(answerSetOf([buildWait({ kind: "permission", questions: null })], NOW, unsent)).toBeNull();
      expect(answerSetOf([buildWait({ waitUntil: "2026-11-16T10:00:00.000Z" })], NOW, unsent)).toBeNull();
      expect(answerSetOf([buildWait(), buildWait({ stamp: "sub", agentId: "agent-1" })], NOW, unsent)).toBeNull();
      expect(answerSetOf([buildWait({ questions: [] })], NOW, unsent)).toBeNull();
      expect(answerSetOf([], NOW, unsent)).toBeNull();
    });

    it("answers only the waits of a set partly sent, none once all went", () => {
      const first = buildWait();
      const second = buildWait({ stamp: "second", questions: [sizes] });
      expect(answerSetOf([first, second], NOW, (stamp) => stamp === first.stamp)).toEqual([second]);
      expect(answerSetOf([first, second], NOW, () => true)).toBeNull();
    });

    it("gives the text to every question left unanswered, the choices picked kept", () => {
      const draft: AnswerDraft = { "Which colour?": { picked: ["Red"], text: "" } };
      expect(composerAnswersOf([question(), sizes], draft, "  Medium please ")).toEqual({ "Which colour?": "Red", "Which sizes?": "Medium please" });
      expect(composerAnswersOf([question()], {}, "Green")).toEqual({ "Which colour?": "Green" });
    });

    it("leaves no question for the text once the carousel answered them all, so « Envoyer » waits", () => {
      const draft: AnswerDraft = { "Which colour?": { picked: ["Red"], text: "" }, "Which sizes?": { picked: [], text: "XL" } };
      expect(isAnswerComplete([question(), sizes], draft)).toBe(true);
      expect(composerAnswersOf([question(), sizes], draft, "dropped")).toEqual({ "Which colour?": "Red", "Which sizes?": "XL" });
    });

    it("ignores the draft of a question already sent, answering only the waits left", () => {
      const first = buildWait();
      const second = buildWait({ stamp: "second", questions: [sizes] });
      const left = answerSetOf([first, second], NOW, (stamp) => stamp === first.stamp)!;
      const draft: AnswerDraft = { "Which colour?": { picked: [], text: "sent before" } };
      const questions = left.flatMap((w) => w.questions ?? []);
      expect(isAnswerComplete(questions, draft)).toBe(false);
      expect(composerAnswersOf(questions, draft, "M")).toEqual({ "Which sizes?": "M" });
    });
  });
});
