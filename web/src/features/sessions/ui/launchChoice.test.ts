import { describe, expect, it } from "vitest";
import { launchChoiceOf } from "./launchChoice.ts";

const idle = { replyBlock: null } as const;

describe("launchChoiceOf", () => {
  it("launches in this session by default while Selo Ops can resume it", () => {
    expect(launchChoiceOf(idle, true)).toEqual({ place: "here", hereReason: null });
  });

  it.each([
    ["waiting", "Indisponible : la session attend ta réponse. Revient une fois le tour fini."],
    ["working", "La session travaille encore"],
    ["held", "Ouverte dans l'app Claude ou un terminal : continue-la là-bas"],
    // An archived session lists no « Action suivante » (FR-21): it only falls back here.
    ["archived", "Session archivée"],
    ["replied", "Réponse envoyée · la session reprend"],
    ["gone", "Dossier de la session introuvable"],
  ] as const)("launches in a new session by default when the session reads %s, saying why", (replyBlock, reason) => {
    expect(launchChoiceOf({ replyBlock }, true)).toEqual({ place: "new", hereReason: reason });
  });

  it("offers no launch while the CLI mode is off", () => {
    expect(launchChoiceOf(idle, false)).toBeNull();
  });
});
