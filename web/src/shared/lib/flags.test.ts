import { describe, expect, it } from "vitest";
import { carryOverOf, toggleFlag, toggleNotify, toggleState, type NotifyChoice } from "./flags.ts";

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
