import { describe, expect, it } from "vitest";
import { carryOverOf, isNothingNotified, projectModeOf, setProjectMode, statesOf, toggleFlag, toggleNotify, toggleProjectState, toggleState, type NotifyChoice } from "./flags.ts";

const choice = (flagged: string[], notify: string[], states: NotifyChoice["states"] = []): NotifyChoice => ({ states, flagged, notify });

describe("notify choice", () => {
  it("flags then unflags a session", () => {
    const flagged = toggleFlag(choice([], []), "a");
    expect(flagged).toEqual(choice(["a"], []));
    expect(toggleFlag(flagged, "a")).toEqual(choice([], []));
  });

  it("notifies only for a flagged session", () => {
    expect(toggleNotify(choice([], []), "a")).toEqual(choice([], []));
    expect(toggleNotify(choice(["a"], []), "a")).toEqual(choice(["a"], ["a"]));
    expect(toggleNotify(choice(["a"], ["a"]), "a")).toEqual(choice(["a"], []));
  });

  it("notifies a dev agent, always pinned, with no stored pin (sessions-live FR-42)", () => {
    expect(toggleNotify(choice([], []), "d", true)).toEqual(choice([], ["d"]));
    expect(toggleNotify(choice([], ["d"]), "d", true)).toEqual(choice([], []));
  });

  it("stops the notifications when unflagged", () => {
    expect(toggleFlag(choice(["a", "b"], ["a", "b"]), "a")).toEqual(choice(["b"], ["b"]));
  });

  it("checks then unchecks a state, the flags kept", () => {
    const checked = toggleState(choice(["a"], ["a"]), "job-done");
    expect(checked).toEqual(choice(["a"], ["a"], ["job-done"]));
    expect(toggleState(checked, "job-done")).toEqual(choice(["a"], ["a"]));
  });

  it("carries over what the browser stored, read defensively", () => {
    expect(carryOverOf({ flagged: ["a", 3], notify: ["a", "b"] }, ["stopped", 1, "sleeping"])).toEqual(choice(["a"], ["a"], ["stopped"]));
    expect(carryOverOf(null, ["job-done"])).toEqual(choice([], [], ["job-done"]));
  });

  it("carries over nothing when the browser stored nothing", () => {
    expect(carryOverOf(null, null)).toBeNull();
    expect(carryOverOf("x", "y")).toBeNull();
    expect(carryOverOf({ flagged: [], notify: ["a"] }, [])).toBeNull();
  });
});

describe("each project's notify choice (app FR-36)", () => {
  const base: NotifyChoice = { states: ["awaiting-answer"], flagged: [], notify: [] };

  it("follows « Par défaut » until the project has its own choice, which starts from it", () => {
    expect(statesOf(base, "p")).toEqual(["awaiting-answer"]);
    const custom = toggleProjectState(setProjectMode(base, "p", "custom"), "p", "job-done");
    expect(statesOf(custom, "p")).toEqual(["awaiting-answer", "job-done"]);
    expect(projectModeOf(custom, "p")).toBe("custom");
    expect(statesOf(custom, "q")).toEqual(["awaiting-answer"]);
  });

  it("notifies nothing on « Aucune », its states kept for a later « Personnalisé », and drops it back to « Par défaut »", () => {
    const none = setProjectMode({ ...base, projects: { p: { mode: "custom", states: ["stopped"] } } }, "p", "none");
    expect(statesOf(none, "p")).toEqual([]);
    expect(statesOf(setProjectMode(none, "p", "custom"), "p")).toEqual(["stopped"]);
    expect(setProjectMode(none, "p", "default").projects).toEqual({});
  });

  it("toggles nothing for a project that follows « Par défaut »", () => {
    expect(toggleProjectState(base, "p", "job-done")).toBe(base);
  });

  it("reads nothing notified only when no state is checked anywhere", () => {
    expect(isNothingNotified(base)).toBe(false);
    expect(isNothingNotified({ ...base, states: [], projects: { p: { mode: "none", states: ["stopped"] } } })).toBe(true);
    expect(isNothingNotified({ ...base, states: [], projects: { p: { mode: "custom", states: ["stopped"] } } })).toBe(false);
  });
});
