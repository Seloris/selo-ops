import { describe, expect, it } from "vitest";
import { launchChoiceOf } from "./launchChoice.ts";

const ended = { canReply: true, state: "turn-ended", origin: "cli" } as const;

describe("launchChoiceOf", () => {
  it("launches in this session by default while Selo Ops can resume it", () => {
    expect(launchChoiceOf(ended, true)).toEqual({ place: "here", hereReason: null });
  });

  it.each([
    ["waits on the person", { canReply: false, state: "awaiting-answer", origin: "cli" }, "Indisponible : la session attend ta réponse. Revient une fois le tour fini."],
    ["waits on a permission", { canReply: false, state: "awaiting-permission", origin: "cli" }, "Indisponible : la session attend ta réponse. Revient une fois le tour fini."],
    ["works", { canReply: false, state: "working", origin: "cli" }, "La session travaille encore"],
    ["is open in the desktop app", { canReply: false, state: "turn-ended", origin: "app" }, "Ouverte dans l'app Claude ou un terminal : continue-la là-bas"],
    ["is a terminal's, waiting", { canReply: false, state: "awaiting-answer", origin: null }, "Ouverte dans l'app Claude ou un terminal : continue-la là-bas"],
    // An archived session lists no « Action suivante » (FR-21): it only falls back here.
    ["is archived", { canReply: false, state: "turn-ended", origin: "cli" }, "Ouverte dans l'app Claude ou un terminal : continue-la là-bas"],
    ["is held by a process outside the background", { canReply: false, state: "job-done", origin: "cli" }, "Ouverte dans l'app Claude ou un terminal : continue-la là-bas"],
  ] as const)("launches in a new session by default when the session %s, saying why", (_what, session, reason) => {
    expect(launchChoiceOf(session, true)).toEqual({ place: "new", hereReason: reason });
  });

  it("offers no launch while the CLI mode is off", () => {
    expect(launchChoiceOf(ended, false)).toBeNull();
  });
});
