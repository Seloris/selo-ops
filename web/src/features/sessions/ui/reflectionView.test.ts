import { describe, expect, it } from "vitest";
import { improvementsToValidate, proposalGroups, reflectionErrorText } from "./reflectionView.ts";

describe("improvementsToValidate (sessions-live FR-213)", () => {
  it("sums the proposals waiting of the project's works only", () => {
    const reflections = [
      { projectId: "p-harbor", waitingCount: 2 },
      { projectId: "p-harbor", waitingCount: 1 },
      { projectId: "p-selo", waitingCount: 4 },
      { projectId: "p-harbor", waitingCount: 0 },
    ];
    expect(improvementsToValidate(reflections, "p-harbor")).toBe(3);
    expect(improvementsToValidate(reflections, "p-none")).toBe(0);
    expect(improvementsToValidate([], "p-harbor")).toBe(0);
  });
});

describe("proposalGroups (sessions-live FR-212)", () => {
  it("puts the proposals waiting first, the settled ones after, each in order", () => {
    const proposals = [
      { index: 0, status: "accepted" as const },
      { index: 1, status: "waiting" as const },
      { index: 2, status: "refused" as const },
      { index: 3, status: "waiting" as const },
    ];
    const groups = proposalGroups(proposals);
    expect(groups.waiting.map((p) => p.index)).toEqual([1, 3]);
    expect(groups.settled.map((p) => p.index)).toEqual([0, 2]);
    expect(proposalGroups([])).toEqual({ waiting: [], settled: [] });
  });
});

describe("reflectionErrorText (`reflection` BR-05)", () => {
  it("words each refusal in French, else gives the API's words", () => {
    for (const code of ["proposal_settled", "no_dev_agent", "selo_ops_unknown"]) expect(reflectionErrorText(code, "api")).not.toBe("api");
    expect(reflectionErrorText("other", "api")).toBe("api");
    expect(reflectionErrorText(null, "api")).toBe("api");
  });
});
