import { describe, expect, it } from "vitest";
import { landingTitleOf, titleOf, type TitleFacts } from "../../src/features/sessions/sessions.title.js";

// `session` BR-75: a session's title, the first found of its sources.

const facts = (overrides: Partial<TitleFacts> = {}): TitleFacts => ({
  name: null,
  ticket: null,
  landing: null,
  blueprint: null,
  request: { text: "Fix the build", isImage: false },
  ...overrides,
});

describe("session title", () => {
  describe("sources, in order", () => {
    it("takes the name first, over every other source", () => {
      expect(titleOf(facts({ name: "Refonte du header", landing: "Merge x", blueprint: "Due date" }))).toBe("Refonte du header");
    });

    it("prefixes the name with its linked ticket's number", () => {
      expect(titleOf(facts({ name: "Refonte du header", ticket: { id: 227, title: "Header" } }))).toBe("#227 Refonte du header");
    });

    it.each([["#227 Refonte du header"], ["Fix #227 du header"], ["Fix (#227)"]])("does not prefix a name already holding « #n » as a word: %j", (name) => {
      expect(titleOf(facts({ name, ticket: { id: 227, title: "Header" } }))).toBe(name);
    });

    it("prefixes a name holding another number that only starts the same", () => {
      expect(titleOf(facts({ name: "Fix #2270", ticket: { id: 227, title: "Header" } }))).toBe("#227 Fix #2270");
    });

    it("takes a landing's title when it has no name", () => {
      expect(titleOf(facts({ landing: "Merge due-date", ticket: { id: 3, title: "Due date" }, blueprint: "Due date" }))).toBe("Merge due-date");
    });

    it("takes its linked ticket's number and title next", () => {
      expect(titleOf(facts({ ticket: { id: 12, title: "Filtre par branche" }, blueprint: "Due date" }))).toBe("#12 Filtre par branche");
    });

    it("takes the blueprint's title next", () => {
      expect(titleOf(facts({ blueprint: "Session title" }))).toBe("Session title");
    });

    it("takes the first request last", () => {
      expect(titleOf(facts())).toBe("Fix the build");
    });
  });

  describe("the request", () => {
    const fromRequest = (text: string, isImage = false) => titleOf(facts({ request: { text, isImage } }));

    it("drops the leading slash command, a plugin's or a plain one", () => {
      expect(fromRequest("/selo-flow:pilot Ajoute un filtre par branche")).toBe("Ajoute un filtre par branche");
      expect(fromRequest("/review the last commit")).toBe("the last commit");
    });

    it("drops the options after its text", () => {
      expect(fromRequest("/selo-flow:pilot Ajoute un filtre --questions none --single-commit")).toBe("Ajoute un filtre");
      expect(fromRequest("/selo-flow:pilot Ajoute un filtre --worktree filter --mockup .planning/mockups/a.html --model opus --yes")).toBe("Ajoute un filtre");
      expect(fromRequest("/selo-flow:fastlane Corrige le tri --worktree")).toBe("Corrige le tri");
      expect(fromRequest("/selo-flow:fastlane Corrige le tri --model opus --effort high --worktree")).toBe("Corrige le tri");
      // `session` BR-96: « Relecture guidée », and the option it replaced in an old request.
      expect(fromRequest("/selo-flow:pilot Ajoute un filtre --guided-review --worktree --questions none")).toBe("Ajoute un filtre");
      expect(fromRequest("/selo-flow:pilot Ajoute un filtre --step-by-step --worktree --questions none")).toBe("Ajoute un filtre");
    });

    it("keeps a « --word » inside its sentence", () => {
      expect(fromRequest("Ajouter une option --json à la commande today")).toBe("Ajouter une option --json à la commande today");
      expect(fromRequest("/selo-flow:pilot Ajouter une option --json à la commande today --questions none")).toBe("Ajouter une option --json à la commande today");
    });

    it("reads a request that is only a blueprint's path as the blueprint's name", () => {
      expect(fromRequest(".planning/blueprints/2026-11-01-stats.md")).toBe("stats");
      expect(fromRequest("/selo-flow:build .planning/blueprints/2026-10-22-project-cards.md --single-commit")).toBe("project-cards");
    });

    it("keeps its first sentence only, ended by a punctuation and a space or by a line break", () => {
      expect(fromRequest("Corrige le tri. Puis relance les tests.")).toBe("Corrige le tri.");
      expect(fromRequest("Pourquoi ça casse ? Regarde les logs")).toBe("Pourquoi ça casse ?");
      expect(fromRequest("Corrige le tri\nPuis relance")).toBe("Corrige le tri");
      expect(fromRequest("Lis .planning/blueprints/x.md et dis-moi")).toBe("Lis .planning/blueprints/x.md et dis-moi");
    });

    it("drops an attached file's reference", () => {
      expect(fromRequest("Regarde ça [attached: C:/data/a.png]")).toBe("Regarde ça");
    });

    it("reads an image with no text, and any other empty request, as BR-10 says", () => {
      expect(fromRequest("", true)).toBe("Image seule, sans texte");
      expect(fromRequest("")).toBe("Demande non lisible dans l’export");
      expect(fromRequest("/selo-flow:pilot --questions none")).toBe("Demande non lisible dans l’export");
    });
  });

  describe("the cut", () => {
    it("keeps a title of 60 characters whole", () => {
      const text = "a".repeat(60);
      expect(titleOf(facts({ name: text }))).toBe(text);
    });

    it("cuts a longer one at a word within 60 characters, « … » included", () => {
      const title = titleOf(facts({ name: "Refonte complète du header et de la navigation principale du site web" }));
      expect(title).toBe("Refonte complète du header et de la navigation principale…");
      expect(title.length).toBeLessThanOrEqual(60);
    });

    it("cuts a word longer than the limit at 59 characters", () => {
      expect(titleOf(facts({ name: "b".repeat(80) }))).toBe(`${"b".repeat(59)}…`);
    });
  });

  describe("a landing's request", () => {
    it.each([
      ["Land the worktree due-date on the base branch: when the project…", "Merge due-date"],
      ["Land due-date", "Merge due-date"],
      ["Land the release train size-guide +2: the worktrees size-guide, due-date, tags", "Merge size-guide +2"],
      ["Land size-guide +2", "Merge size-guide +2"],
    ])("reads %j as %j", (request, title) => {
      expect(landingTitleOf(request)).toBe(title);
    });

    it("reads no worktree in another request", () => {
      expect(landingTitleOf("Land the plane safely")).toBeNull();
    });
  });
});
