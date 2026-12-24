import { describe, expect, it, vi } from "vitest";
import { askOnce, refusalsAfter, seloUpdateView, updatableOf, updateAll, updateErrorText, updateToastOf, type UpdateOutcome } from "./seloUpdate.ts";

describe("seloUpdateView (projects FR-41)", () => {
  it("offers the update of a project with no session open", () => {
    expect(seloUpdateView({ sessionId: null, isStarting: false, block: null })).toEqual({ kind: "start", isStarting: false, off: null });
  });

  it("gives the reason of a CLI mode off, or unread", () => {
    expect(seloUpdateView({ sessionId: null, isStarting: false, block: "cliOff" })).toEqual({ kind: "start", isStarting: false, off: "Active le mode CLI dans Réglages" });
    expect(seloUpdateView({ sessionId: null, isStarting: false, block: "apiDown" })).toEqual({ kind: "start", isStarting: false, off: "API injoignable : les réglages n’ont pas pu être lus" });
  });

  it("says a start under way", () => {
    expect(seloUpdateView({ sessionId: null, isStarting: true, block: null })).toEqual({ kind: "start", isStarting: true, off: null });
  });

  it("links the session open, whatever the CLI mode or a start still settling", () => {
    expect(seloUpdateView({ sessionId: "s1", isStarting: true, block: "cliOff" })).toEqual({ kind: "open", sessionId: "s1" });
  });
});

describe("updateErrorText (projects FR-41)", () => {
  it("words each refusal by its code", () => {
    const codes = ["update_running", "landing_running", "not_behind", "plugin_not_newer", "cli_launch_off", "quota_near", "claude_not_found", "folder_not_trusted"];
    const texts = codes.map((code) => updateErrorText(code, "API detail"));
    expect(new Set(texts).size).toBe(codes.length);
    for (const text of texts) expect(text).not.toContain("API detail");
    expect(updateErrorText("landing_running", "")).toBe("Un merge du projet est en cours : relance la mise à jour une fois qu’il est fini.");
  });

  it("gives another failure's message, or says it is unknown", () => {
    expect(updateErrorText("launch_failed", "exit 1")).toBe("La mise à jour n’a pas démarré : exit 1");
    expect(updateErrorText(null, "")).toBe("La mise à jour n’a pas démarré : l’API ne répond pas");
  });
});

describe("updateToastOf (projects FR-41)", () => {
  it("names the project started and its session", () => {
    expect(updateToastOf("ledger-api", { sessionId: "s1" })).toEqual({ title: "Mise à jour selo lancée dans ledger-api", sessionId: "s1" });
  });

  it("offers no session when Claude Code gave none", () => {
    expect(updateToastOf("ledger-api", { sessionId: null })).toEqual({ title: "Mise à jour selo lancée dans ledger-api", sessionId: undefined });
  });

  it("says a refusal's reason", () => {
    expect(updateToastOf("ledger-api", { refusal: "Non." })).toEqual({ title: "Non.", tone: "warn" });
  });
});

describe("« Tout mettre à jour » (app FR-45)", () => {
  const projects = [
    { id: "a", updateSessionId: null },
    { id: "b", updateSessionId: "s1" },
    { id: "c", updateSessionId: null },
    { id: "d", updateSessionId: null },
  ];

  it("takes the projects with no session open nor starting", () => {
    expect(updatableOf(projects, new Set(["c"])).map((p) => p.id)).toEqual(["a", "d"]);
    expect(updatableOf([], new Set())).toEqual([]);
  });

  it("starts them one after the other, a refusal never stopping the others", async () => {
    const log: string[] = [];
    const start = async ({ id }: { id: string }): Promise<UpdateOutcome> => {
      log.push(`start ${id}`);
      await Promise.resolve();
      log.push(`end ${id}`);
      return id === "a" ? { refusal: "Non." } : { sessionId: id };
    };
    const outcomes: [string, UpdateOutcome][] = [];
    await updateAll([{ id: "a" }, { id: "c" }], start, (id, outcome) => outcomes.push([id, outcome]));
    expect(log).toEqual(["start a", "end a", "start c", "end c"]);
    expect(outcomes).toEqual([
      ["a", { refusal: "Non." }],
      ["c", { sessionId: "c" }],
    ]);
  });

  it("keeps a refusal on its project until a later start takes it away", () => {
    const refused = refusalsAfter({ b: "Autre." }, "a", { refusal: "Non." });
    expect(refused).toEqual({ a: "Non.", b: "Autre." });
    expect(refusalsAfter(refused, "a", { sessionId: "s2" })).toEqual({ b: "Autre." });
    expect(refusalsAfter({}, "a", { sessionId: null })).toEqual({});
  });

  it("asks the quota's question once, its answer holding for the others", async () => {
    const ask = vi.fn<(hold: string) => Promise<boolean>>(() => Promise.resolve(false));
    const once = askOnce(ask);
    expect([await once("5 h"), await once("7 j")]).toEqual([false, false]);
    expect(ask).toHaveBeenCalledTimes(1);
  });
});
