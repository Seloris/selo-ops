import { describe, expect, it } from "vitest";
import { launchTestHint, sessionTestHint, testSentOf, ticketTestHint } from "./testChoice.ts";

const tested = { isTested: true, lock: null };
const untested = { isTested: false, lock: null };
const FACTS = { entry: null, isOrchestrated: false, base: "develop" };
const waiting = { isTested: true, isAwaiting: true, rank: 1 };

describe("testSentOf (workbench FR-84)", () => {
  it("sends the choice only once changed, so that an untouched launch keeps the ticket's", () => {
    expect(testSentOf(undefined, true, undefined)).toBeUndefined();
    expect(testSentOf(true, true, undefined)).toBeUndefined();
    expect(testSentOf(false, true, undefined)).toBe(false);
    expect(testSentOf(true, false, undefined)).toBe(true);
  });

  it("sends none « Sur le checkout », with no branch to test, nor in a project without the queue", () => {
    expect(testSentOf(false, true, { checkout: true })).toBeUndefined();
    expect(testSentOf(false, undefined, undefined)).toBeUndefined();
  });
});

describe("launchTestHint (workbench FR-84, sessions-live FR-248)", () => {
  it("says the project's setting, then where the finished branch goes unticked", () => {
    expect(launchTestHint(true)).toBe("Dans les réglages du projet : oui. Décoché, la branche finie va dans la file de merge.");
    expect(launchTestHint(false)).toBe("Dans les réglages du projet : oui. Décoché ici, la branche finie va dans la file de merge.");
  });
});

describe("ticketTestHint (workbench FR-84)", () => {
  it("says where the branch will go while the work is not finished", () => {
    expect(ticketTestHint(tested, FACTS)).toBe("Dans les réglages du projet : oui. Pour ce ticket, la branche finie ira dans la file de test.");
    expect(ticketTestHint(untested, FACTS)).toBe("Dans les réglages du projet : oui. Pour ce ticket, la branche finie ira dans la file de merge.");
  });

  it("speaks of the sub-sessions to come for an orchestrator, whatever its entries", () => {
    expect(ticketTestHint(untested, { ...FACTS, isOrchestrated: true, entry: waiting })).toBe("Dans les réglages du projet : oui. Pour ses prochaines sous-sessions, la branche finie ira dans la file de merge.");
  });

  it("gives a waiting branch its rank", () => {
    expect(ticketTestHint(tested, { ...FACTS, entry: waiting })).toBe("1re dans la file. Décoché, elle passe tout de suite dans la file de merge.");
    expect(ticketTestHint(tested, { ...FACTS, entry: { ...waiting, rank: 3 } })).toBe("3e dans la file. Décoché, elle passe tout de suite dans la file de merge.");
  });

  it("says a finished branch that skips its test, and one just moved, whose entry still reads its former queue", () => {
    const skipping = { isTested: false, isAwaiting: false, rank: null };
    expect(ticketTestHint(untested, { ...FACTS, entry: skipping })).toBe("Dans la file de merge. Coché, elle repart dans la file de test.");
    expect(ticketTestHint(untested, { ...FACTS, entry: waiting })).toBe("Dans la file de merge. Coché, elle repart dans la file de test.");
    expect(ticketTestHint(tested, { ...FACTS, entry: skipping })).toBe("Dans la file de test. Décoché, elle passe tout de suite dans la file de merge.");
  });

  it("claims no queue for a branch that waits in none, its landing failed", () => {
    expect(ticketTestHint(tested, { ...FACTS, entry: { isTested: true, isAwaiting: false, rank: null } })).toBe("Dans les réglages du projet : oui. Pour ce ticket, la branche finie ira dans la file de test.");
  });

  it("says why the choice is fixed, under test and from the merge on", () => {
    expect(ticketTestHint({ isTested: true, lock: "under_test" }, { ...FACTS, entry: waiting })).toBe("« Validé » l’envoie au merge.");
    expect(ticketTestHint({ isTested: true, lock: "merging" }, FACTS)).toBe("La branche part dans develop : trop tard pour la tester ici.");
    expect(ticketTestHint({ isTested: true, lock: "merging" }, { ...FACTS, base: undefined })).toBe("La branche part dans la branche de base : trop tard pour la tester ici.");
  });
});

describe("sessionTestHint (sessions-live FR-249)", () => {
  it("says where the finished branch goes, or why the choice is fixed", () => {
    expect(sessionTestHint(tested, "main")).toBe("Coché : la branche finie ira dans la file de test");
    expect(sessionTestHint(untested, "main")).toBe("Décoché : la branche finie ira dans la file de merge");
    expect(sessionTestHint({ isTested: true, lock: "under_test" }, "main")).toBe("« Validé » l’envoie au merge.");
    expect(sessionTestHint({ isTested: false, lock: "merging" }, "main")).toBe("La branche part dans main : trop tard pour la tester ici.");
  });
});
