import { describe, expect, it } from "vitest";
import { cliStateOf, gitCommandsOf, installBlockOf, installFailureOf, missingOf, missingText, prerequisiteBlockOf, withRefusedGit, type Prerequisites } from "./prerequisites.ts";

const READY: Prerequisites = {
  isClaudeFound: true,
  plugins: [
    { name: "selo-flow", state: "ready", commands: [] },
    { name: "selo-feed", state: "ready", commands: [] },
  ],
  marketplace: { source: "C:/code/selo-ops", isKnown: true },
  git: { isFound: true, hasName: true, hasEmail: true },
  installing: null,
};
const NOTHING: Prerequisites = {
  ...READY,
  isClaudeFound: false,
  plugins: [
    { name: "selo-feed", state: "disabled", commands: ["b"] },
    { name: "selo-flow", state: "missing", commands: ["a"] },
  ],
  git: { isFound: true, hasName: false, hasEmail: false },
};

describe("cliStateOf (projects FR-29)", () => {
  it("tells the CLI mode off from settings not read yet or that could not be read", () => {
    expect(cliStateOf(true, null)).toBe("on");
    expect(cliStateOf(true, "cliOff")).toBe("off");
    expect(cliStateOf(false, "cliOff")).toBe("reading");
    expect(cliStateOf(false, "apiDown")).toBe("failed");
  });
});

describe("missingOf (projects FR-42, project BR-67)", () => {
  it("shows nothing when nothing is missing", () => {
    expect(missingOf("on", READY)).toEqual([]);
    expect(missingOf(null, READY)).toEqual([]);
  });

  it("gives a setup's lines in their order, whatever the API's", () => {
    expect(missingOf("off", NOTHING).map(missingText)).toEqual([
      "Claude Code introuvable",
      "« Lancer les sessions en CLI » est désactivé",
      "Plugin selo-flow non installé",
      "Plugin selo-feed désactivé",
      "Git n’a ni nom ni email pour signer le premier commit",
    ]);
  });

  it("gives a rescan selo-feed's line alone", () => {
    expect(missingOf(null, NOTHING).map(missingText)).toEqual(["Plugin selo-feed désactivé"]);
  });

  it("counts nothing not read yet as missing", () => {
    expect(missingOf("reading", undefined)).toEqual([]);
    expect(missingOf("failed", READY)).toEqual([]);
    expect(missingOf("off", undefined).map(missingText)).toEqual(["« Lancer les sessions en CLI » est désactivé"]);
  });

  it("says what git lacks, or git itself", () => {
    const git = (value: Prerequisites["git"]) => missingOf("on", { ...READY, git: value }).map(missingText);
    expect(git({ isFound: true, hasName: false, hasEmail: true })).toEqual(["Git n’a pas de nom pour signer le premier commit"]);
    expect(git({ isFound: true, hasName: true, hasEmail: false })).toEqual(["Git n’a pas d’email pour signer le premier commit"]);
    expect(git({ isFound: false, hasName: false, hasEmail: false })).toEqual(["Git introuvable"]);
  });
});

describe("withRefusedGit (projects FR-42)", () => {
  it("shows what the add's refusal says git lacks, over what is read", () => {
    const refused = { isFound: true, hasName: true, hasEmail: false };
    expect(missingOf("on", withRefusedGit(READY, refused)).map(missingText)).toEqual(["Git n’a pas d’email pour signer le premier commit"]);
    expect(withRefusedGit(READY, null)).toBe(READY);
    expect(withRefusedGit(undefined, refused)).toBeUndefined();
  });
});

describe("gitCommandsOf (projects FR-42)", () => {
  it("gives the command of each one missing, none while git is not found", () => {
    expect(gitCommandsOf({ isFound: true, hasName: false, hasEmail: false })).toEqual(['git config --global user.name "Ton nom"', 'git config --global user.email "ton@email"']);
    expect(gitCommandsOf({ isFound: true, hasName: true, hasEmail: false })).toEqual(['git config --global user.email "ton@email"']);
    expect(gitCommandsOf({ isFound: false, hasName: false, hasEmail: false })).toEqual([]);
  });
});

describe("prerequisiteBlockOf (projects FR-29)", () => {
  const read = { isReading: false, hasFailed: false };

  it("names the first one missing, even while they are read again", () => {
    expect(prerequisiteBlockOf(missingOf("off", NOTHING), read)).toBe("Prérequis manquant : Claude Code");
    expect(prerequisiteBlockOf(missingOf("off", READY), { isReading: true, hasFailed: false })).toBe("Prérequis manquant : « Lancer les sessions en CLI »");
    expect(prerequisiteBlockOf(missingOf(null, NOTHING), read)).toBe("Prérequis manquant : plugin selo-feed");
    expect(prerequisiteBlockOf(missingOf("on", { ...READY, git: NOTHING.git }), read)).toBe("Prérequis manquant : nom et email de git");
    expect(prerequisiteBlockOf(missingOf("on", { ...READY, git: { isFound: true, hasName: false, hasEmail: true } }), read)).toBe("Prérequis manquant : nom de git");
    expect(prerequisiteBlockOf(missingOf("on", { ...READY, git: { isFound: true, hasName: true, hasEmail: false } }), read)).toBe("Prérequis manquant : email de git");
    expect(prerequisiteBlockOf(missingOf("on", { ...READY, git: { isFound: false, hasName: false, hasEmail: false } }), read)).toBe("Prérequis manquant : git");
  });

  it("says they are being read, or could not be", () => {
    expect(prerequisiteBlockOf([], { isReading: true, hasFailed: false })).toBe("Vérification des prérequis…");
    expect(prerequisiteBlockOf([], { isReading: true, hasFailed: true })).toBe("Les prérequis n’ont pas pu être lus");
  });

  it("blocks nothing once all are there", () => {
    expect(prerequisiteBlockOf([], read)).toBeNull();
  });
});

describe("installBlockOf (projects FR-42, FR-43)", () => {
  it("waits for Claude Code, then for the other plugin's installation", () => {
    expect(installBlockOf(false, null)).toBe("Claude Code introuvable");
    expect(installBlockOf(true, "selo-flow")).toBe("Une autre installation est en cours");
    expect(installBlockOf(true, null)).toBeNull();
  });
});

describe("installFailureOf (projects FR-43)", () => {
  it("words each failure by its code, never with the API's text", () => {
    const codes = ["install_running", "claude_not_found", "marketplace_add_failed", "plugin_install_failed", "install_timeout"];
    const texts = codes.map((code) => installFailureOf(code, "API detail").text);
    expect(new Set(texts).size).toBe(codes.length);
    for (const text of texts) {
      expect(text).toMatch(/^L’installation a échoué : /);
      expect(text).not.toContain("API detail");
    }
  });

  it("gives Claude Code's own message under its refusals alone", () => {
    expect(installFailureOf("plugin_install_failed", "EBUSY").detail).toBe("EBUSY");
    expect(installFailureOf("marketplace_add_failed", "no folder").detail).toBe("no folder");
    expect(installFailureOf("plugin_install_failed", "").detail).toBeNull();
    expect(installFailureOf("install_timeout", "did not return in time").detail).toBeNull();
  });

  it("words an API that does not answer, and a refusal it does not know", () => {
    expect(installFailureOf(null, "Failed to fetch")).toEqual({ text: "L’installation a échoué : l’API ne répond pas", detail: null });
    expect(installFailureOf("forbidden", "x")).toEqual({ text: "L’installation a échoué : Selo Ops l’a refusée", detail: null });
  });
});
