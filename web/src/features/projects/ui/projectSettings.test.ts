import { describe, expect, it } from "vitest";
import type { components } from "../../../api/schema.d.ts";
import {
  baseBranchErrorText,
  changedCount,
  changelogModeKey,
  filesByFolder,
  flowHeadText,
  inheritedLine,
  localSettingsLine,
  manifestStateText,
  remoteText,
  sectionInView,
  sectionsOf,
  settingsErrorText,
  uncommittedText,
  type SectionId,
} from "./projectSettings.ts";

type Values = components["schemas"]["ProjectSeloSettings"]["values"];
type Levels = components["schemas"]["FlowLevels"];

const NONE: Values = {
  SELO_QUESTIONS: null,
  SELO_COMMITS: null,
  SELO_SINGLE_COMMIT: null,
  SELO_COMMIT_MESSAGE: null,
  SELO_WORKTREE: null,
  SELO_REVIEW: null,
  SELO_CODE_REVIEW: null,
  SELO_MERGE: null,
  SELO_REFLECTION: null,
  SELO_TARGET: null,
};
const LEVELS: Levels = {
  SELO_QUESTIONS: "business",
  SELO_COMMITS: "auto",
  SELO_SINGLE_COMMIT: "off",
  SELO_COMMIT_MESSAGE: "short",
  SELO_WORKTREE: "always",
  SELO_REVIEW: "useful",
  SELO_CODE_REVIEW: "useful",
  SELO_MERGE: "auto",
  SELO_TARGET: null,
  SELO_REFLECTION: "notes",
};

describe("sectionsOf", () => {
  it("orders an attached project's sections, without the companion's files", () => {
    expect(sectionsOf(false)).toEqual(["places", "review", "flow", "repo", "config"]);
  });

  it("ends a detached project's with the companion's files", () => {
    expect(sectionsOf(true)).toEqual(["places", "review", "flow", "repo", "config", "companion"]);
  });
});

describe("sectionInView", () => {
  // A content 831 px tall scrolling 1298 px, its sections' tops from the content's top when unscrolled.
  const TOPS: [SectionId, number][] = [["places", 0], ["review", 878], ["flow", 1108], ["repo", 1346], ["config", 1700]];
  const at = (scrolled: number) => sectionInView(TOPS.map(([id, top]) => [id, top - scrolled]), 831, scrolled, 1298 - scrolled);

  it("marks the first section unscrolled, and the last one whose top passed the line near the top", () => {
    expect(at(0)).toBe("places");
    expect(at(300)).toBe("places");
    expect(at(700)).toBe("review");
  });

  it("marks every section on a full scroll, in order, the last one at the end", () => {
    const seen = [...new Set(Array.from({ length: 1299 }, (_, s) => at(s)))];
    expect(seen).toEqual(["places", "review", "flow", "repo", "config"]);
    expect(at(1298)).toBe("config");
  });

  it("marks the first section of a content that does not scroll", () => {
    expect(sectionInView([["places", 0], ["review", 300]], 831, 0, 0)).toBe("places");
  });
});

describe("manifestStateText", () => {
  it("says the manifest equals its last commit, in the project or in the companion", () => {
    expect(manifestStateText(false, false)).toBe("identique au dernier commit");
    expect(manifestStateText(false, true)).toBe("identique au dernier commit du compagnon");
  });

  it("says the base branch waits for a commit in the repository holding the manifest", () => {
    expect(manifestStateText(true, false)).toBe("modifié, à commiter dans le projet");
    expect(manifestStateText(true, true)).toBe("modifié, à commiter dans le compagnon");
  });

  it("says nothing while the commit state is unread", () => {
    expect(manifestStateText(null, false)).toBeNull();
  });
});

describe("uncommittedText", () => {
  it("names the repository to commit the base branch in", () => {
    expect(uncommittedText(false)).toBe("modifié, à commiter dans le projet");
    expect(uncommittedText(true)).toBe("modifié, à commiter dans le compagnon");
  });
});

const own = (values: Values, value: string | null = null, isTestQueueOn = false, isAutoArchiveOn = false) => ({ values, outputStyle: { value, inherited: "default" }, isTestQueueOn, isAutoArchiveOn });

describe("localSettingsLine", () => {
  it("names « Verbosité des agents » among what the file sets (settings BR-38)", () => {
    expect(localSettingsLine({ isPresent: true, isIgnored: null }, own({ ...NONE, SELO_MERGE: "ask" }, "Concise"), false).text).toBe("2 réglages posés : Merge, Verbosité des agents");
    expect(changedCount(own(NONE, "Mine"))).toBe(1);
    expect(changedCount(own(NONE, "default"))).toBe(1);
  });

  it("counts and names « File de test » once it is on (settings BR-41)", () => {
    expect(changedCount(own(NONE, null, true))).toBe(1);
    expect(localSettingsLine({ isPresent: true, isIgnored: null }, own({ ...NONE, SELO_MERGE: "ask" }, null, true), false).text).toBe("2 réglages posés : Merge, File de test");
  });

  it("counts and names « Archivage des sessions mergées » once it is on (settings BR-42)", () => {
    expect(changedCount(own(NONE, null, false, true))).toBe(1);
    expect(localSettingsLine({ isPresent: true, isIgnored: null }, own(NONE, null, true, true), false).text).toBe("2 réglages posés : File de test, Archivage des sessions mergées");
  });

  it("says an absent file leaves everything inherited", () => {
    expect(localSettingsLine({ isPresent: false, isIgnored: true }, own(NONE), false)).toEqual({ text: "Absent : tout est « Hérité » de C", tone: "muted" });
  });

  it("names the settings the file sets, and that git ignores it", () => {
    expect(localSettingsLine({ isPresent: true, isIgnored: true }, own({ ...NONE, SELO_COMMITS: "ask", SELO_COMMIT_MESSAGE: "short", SELO_CODE_REVIEW: "useful" }), false)).toEqual({
      text: "3 réglages posés : Commits, Message de commit, Relecture du code · ignoré par git",
      tone: "ok",
    });
  });

  it("counts one setting in the singular, « Branche cible » included", () => {
    expect(localSettingsLine({ isPresent: true, isIgnored: null }, own({ ...NONE, SELO_TARGET: "develop" }), false)).toEqual({ text: "1 réglage posé : Branche cible", tone: "ok" });
  });

  it("warns while git does not ignore the file", () => {
    expect(localSettingsLine({ isPresent: true, isIgnored: false }, own({ ...NONE, SELO_MERGE: "ask" }), false)).toEqual({ text: "1 réglage posé : Merge · pas ignoré par git", tone: "warn" });
  });

  it("says a present file that sets nothing", () => {
    expect(localSettingsLine({ isPresent: true, isIgnored: true }, own(NONE), false)).toEqual({ text: "Aucun réglage posé : tout est « Hérité » de C · ignoré par git", tone: "ok" });
  });

  it("says an unreadable file, whatever it holds", () => {
    expect(localSettingsLine({ isPresent: true, isIgnored: true }, own(NONE), true)).toEqual({ text: "Illisible · ignoré par git", tone: "warn" });
  });

  it("says only that the file is there while its settings are unread", () => {
    expect(localSettingsLine({ isPresent: true, isIgnored: true }, null, false)).toEqual({ text: "Présent · ignoré par git", tone: "ok" });
  });
});

describe("inheritedLine", () => {
  it("counts the values « Hérité » shows and names the first three", () => {
    expect(inheritedLine(LEVELS)).toBe("10 valeurs : Questions Métier, Commits Seuls, Un seul commit Non…");
  });

  it("counts « Branche cible » when it is set, by its branch", () => {
    expect(inheritedLine({ ...LEVELS, SELO_TARGET: "develop" })).toBe("11 valeurs : Questions Métier, Commits Seuls, Un seul commit Non…");
  });
});

describe("changedCount and flowHeadText", () => {
  it("counts the settings the project sets", () => {
    expect(changedCount(own(NONE))).toBe(0);
    expect(changedCount(own({ ...NONE, SELO_COMMITS: "ask", SELO_TARGET: "develop" }))).toBe(2);
  });

  it("heads « Réglages avancés » with its thirteen settings, and the changed ones when there are", () => {
    expect(flowHeadText(0)).toBe("Réglages avancés · 13");
    expect(flowHeadText(1)).toBe("Réglages avancés · 13 · 1 changé");
    expect(flowHeadText(2)).toBe("Réglages avancés · 13 · 2 changés");
  });
});

describe("remoteText", () => {
  it("drops the scheme of the companion's remote", () => {
    expect(remoteText("https://github.com/harbor-labs/selo-companion.git")).toBe("github.com/harbor-labs/selo-companion.git");
    expect(remoteText("git@github.com:a/b.git")).toBe("git@github.com:a/b.git");
  });
});

describe("baseBranchErrorText", () => {
  it("words each refusal of the base branch by its code", () => {
    expect(baseBranchErrorText("landing_running")).toBe("une session de merge du projet tourne, réessaie quand elle a fini");
    expect(baseBranchErrorText("manifest_missing")).toBe("le checkout du projet n’a pas de selo.yaml lisible");
    expect(baseBranchErrorText("git_failed")).toBe("les branches du dépôt sont illisibles");
    expect(baseBranchErrorText("branch_under_test")).toBe("une branche est en test dans le checkout, réessaie une fois son test fini");
    expect(baseBranchErrorText(null)).toBe("erreur inconnue");
  });
});

describe("settingsErrorText (settings BR-41)", () => {
  it("words why « File de test » is refused, by its code", () => {
    expect(settingsErrorText("branch_under_test", "worktree-menus")).toBe("la branche worktree-menus est en test : attends son merge, ou abandonne son test");
    expect(settingsErrorText("plugin_missing", "x")).toBe("selo-flow n’est pas installé pour ce projet");
    expect(settingsErrorText("plugin_too_old", "x")).toBe("le selo-flow installé est trop ancien pour la file de test : mets-le à jour");
  });

  it("keeps the API's own words for any other failure", () => {
    expect(settingsErrorText(null, "The file could not be written")).toBe("The file could not be written");
    expect(settingsErrorText("settings_unreadable", "Unreadable")).toBe("Unreadable");
  });
});

describe("filesByFolder", () => {
  it("groups the files by their folder, the home's own files first, each folder in order", () => {
    expect(filesByFolder(["components/web.md", ".planning/pages/home.md", "selo.yaml", ".planning/pages/about.md", "VERSION", ".planning/changelog.md"])).toEqual([
      { folder: "", files: ["VERSION", "selo.yaml"] },
      { folder: ".planning", files: ["changelog.md"] },
      { folder: ".planning/pages", files: ["about.md", "home.md"] },
      { folder: "components", files: ["web.md"] },
    ]);
  });

  it("gives no group for no file", () => {
    expect(filesByFolder([])).toEqual([]);
  });

  it("has no group of the home's own files when every file sits in a folder", () => {
    expect(filesByFolder(["a/b.md"])).toEqual([{ folder: "a", files: ["b.md"] }]);
  });
});

describe("changelogModeKey", () => {
  it("names each changelog mode", () => {
    expect(changelogModeKey("file")).toBe("projects.config.changelog.file");
    expect(changelogModeKey("fragments")).toBe("projects.config.changelog.fragments");
    expect(changelogModeKey("fragments-keep")).toBe("projects.config.changelog.fragmentsKeep");
  });
});
