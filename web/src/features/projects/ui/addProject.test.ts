import { describe, expect, it } from "vitest";
import { addBlockOf, addErrorText, folderErrorText, folderKindText, folderNameOf, modesOf, nameRefusalOf, needsSession, newFolderBlockOf, newFolderErrorOf, newFolderOf, resumedAdd, shownModeOf } from "./addProject.ts";

describe("folderKindText (projects FR-28)", () => {
  it("says what each folder is, an empty one as one outside git", () => {
    expect(folderKindText("plain")).toBe("Pas un dépôt git : il sera initialisé");
    expect(folderKindText("empty")).toBe("Pas un dépôt git : il sera initialisé");
    expect(folderKindText("git")).toBe("Dépôt git · pas encore selo");
    expect(folderKindText("attached")).toBe("Projet selo · attaché");
    expect(folderKindText("detached")).toBe("Projet selo · détaché");
  });

  it("says a missing folder does not exist", () => {
    expect(folderKindText("missing")).toBe("Ce dossier n’existe pas.");
  });
});

describe("modes (projects FR-28, project BR-31)", () => {
  it("offers both modes, « Détaché » alone for a detached project", () => {
    expect(modesOf(undefined)).toEqual(["attached", "detached"]);
    expect(modesOf("attached")).toEqual(["attached", "detached"]);
    expect(modesOf("detached")).toEqual(["detached"]);
  });

  it("keeps the mode chosen, « Détaché » once a detached project is read", () => {
    expect(shownModeOf("git", "attached")).toBe("attached");
    expect(shownModeOf("git", "detached")).toBe("detached");
    expect(shownModeOf("detached", "attached")).toBe("detached");
    expect(shownModeOf(undefined, "attached")).toBe("attached");
  });
});

describe("needsSession (project BR-31)", () => {
  it("needs a setup session for a new project", () => {
    expect(needsSession("new", undefined, "attached")).toBe(true);
  });

  it("needs one for a folder new to selo, or an attached one chosen detached", () => {
    expect(needsSession("existing", "plain", "attached")).toBe(true);
    expect(needsSession("existing", "empty", "detached")).toBe(true);
    expect(needsSession("existing", "git", "attached")).toBe(true);
    expect(needsSession("existing", "attached", "detached")).toBe(true);
  });

  it("needs none for a selo project already in the mode chosen", () => {
    expect(needsSession("existing", "attached", "attached")).toBe(false);
    expect(needsSession("existing", "detached", "detached")).toBe(false);
  });

  it("counts a folder not read yet as needing one", () => {
    expect(needsSession("existing", undefined, "attached")).toBe(true);
  });
});

describe("addBlockOf (projects FR-29)", () => {
  it("disables « Ajouter » while the path is empty, before any prerequisite", () => {
    expect(addBlockOf("  ", null)).toBe("Indique le dossier du projet");
    expect(addBlockOf("", "Prérequis manquant : git")).toBe("Indique le dossier du projet");
  });

  it("gives the prerequisites' reason once a path is typed, and none when nothing blocks", () => {
    expect(addBlockOf("C:/p", "Prérequis manquant : git")).toBe("Prérequis manquant : git");
    expect(addBlockOf("C:/p", null)).toBeNull();
  });
});

describe("addErrorText (projects FR-29)", () => {
  it("words the refusals by their code", () => {
    expect(addErrorText("folder_not_new", "x")).toBe("Ce dossier n’est pas vide, ou il est déjà dans un dépôt git : choisis « Dossier existant ».");
    expect(addErrorText("folder_unreadable", "x")).toBe("Ce dossier ne peut pas être lu : vérifie son chemin, et que son lecteur ou son partage réseau répond.");
    expect(addErrorText("already_listed", "x")).toBe("Selo Ops liste déjà ce projet.");
    expect(addErrorText("prerequisites_missing", "x")).toBe("Il manque un prérequis à cet ajout.");
    expect(addErrorText("add_in_progress", "x")).toBe("Ce dossier est déjà en cours d’ajout.");
    expect(addErrorText("setup_running", "x")).toBe("Un setup est déjà en cours dans ce dossier.");
    expect(addErrorText("detached_to_attached", "x")).toBe("Un projet détaché ne redevient jamais attaché.");
  });

  it("gives the API's message for another failure, a fallback when it has none", () => {
    expect(addErrorText("git_init_failed", "boom")).toBe("L’ajout a échoué : boom");
    expect(addErrorText(null, "")).toBe("L’ajout a échoué : l’API ne répond pas");
  });
});

describe("nameRefusalOf (projects FR-29)", () => {
  it("says nothing of an empty name, nor of one that can name a folder", () => {
    for (const name of ["", "  ", "my-app", "Mon projet", ".config", "a.b", "console", "com10", "été"]) expect(nameRefusalOf(name)).toBeNull();
  });

  it("refuses each character Windows refuses", () => {
    for (const c of ["<", ">", ":", '"', "/", "\\", "|", "?", "*", "\t"]) expect(nameRefusalOf(`a${c}b`)).toBe('Un nom de dossier ne contient aucun de ces caractères : < > : " / \\ | ? *');
  });

  it("refuses a final dot or space, « . » and « .. » with them", () => {
    for (const name of ["app.", "app ", ".", ".."]) expect(nameRefusalOf(name)).toBe("Un nom de dossier ne finit ni par un point ni par une espace.");
  });

  it("refuses Windows' reserved names, whatever their case or extension", () => {
    for (const name of ["CON", "nul", "Aux.txt", "prn", "com1", "LPT9.log"]) expect(nameRefusalOf(name)).toBe("Windows réserve ce nom : choisis-en un autre.");
  });
});

describe("newFolderOf (projects FR-28)", () => {
  it("joins the name with the parent's own separator", () => {
    expect(newFolderOf("app", "C:\\WS")).toBe("C:\\WS\\app");
    expect(newFolderOf("app", "C:/WS")).toBe("C:/WS/app");
    expect(newFolderOf("app", "/home/me")).toBe("/home/me/app");
  });

  it("adds no second separator to a drive, the root or a trailing one", () => {
    expect(newFolderOf("app", "C:\\")).toBe("C:\\app");
    expect(newFolderOf("app", " C:\\WS\\ ")).toBe("C:\\WS\\app");
    expect(newFolderOf("app", "/")).toBe("/app");
  });

  it("gives none while a field is empty or the name cannot name a folder", () => {
    expect(newFolderOf("", "C:\\WS")).toBe("");
    expect(newFolderOf("app", " ")).toBe("");
    expect(newFolderOf("a/b", "C:\\WS")).toBe("");
  });
});

describe("newFolderBlockOf (projects FR-29)", () => {
  it("says which field « Ajouter » waits for, null once both give a folder", () => {
    expect(newFolderBlockOf(" ", "")).toBe("Indique le nom du projet");
    expect(newFolderBlockOf("nul", "C:\\WS")).toBe("Windows réserve ce nom : choisis-en un autre.");
    expect(newFolderBlockOf("app", " ")).toBe("Indique le dossier parent");
    expect(newFolderBlockOf("app", "C:\\WS")).toBeNull();
  });
});

describe("newFolderErrorOf (project BR-30)", () => {
  it("accepts a folder missing or empty, outside a repository", () => {
    expect(newFolderErrorOf({ kind: "missing", isInRepo: false })).toBeNull();
    expect(newFolderErrorOf({ kind: "empty", isInRepo: false })).toBeNull();
  });

  it("refuses a parent in a repository, and a name already taken", () => {
    expect(newFolderErrorOf({ kind: "missing", isInRepo: true })?.field).toBe("parent");
    expect(newFolderErrorOf({ kind: "plain", isInRepo: false })?.field).toBe("name");
    for (const kind of ["git", "attached", "detached"] as const) expect(newFolderErrorOf({ kind, isInRepo: true })?.field).toBe("name");
  });
});

describe("folderErrorText (projects FR-44)", () => {
  it("words the refusals by their code, the API's message or a fallback otherwise", () => {
    expect(folderErrorText("folder_unreadable", "x")).toBe("Ce dossier ne peut pas être lu.");
    expect(folderErrorText("network_path", "x")).toBe("Les dossiers d’un partage réseau ne sont pas listés.");
    expect(folderErrorText("other", "boom")).toBe("Les dossiers n’ont pas pu être lus : boom");
    expect(folderErrorText(null, "")).toBe("Les dossiers n’ont pas pu être lus : l’API ne répond pas");
  });
});

describe("resumedAdd (projects FR-29, app FR-47)", () => {
  it("goes on with the folder Selo Ops made as an existing one, everything else as chosen", () => {
    expect(resumedAdd({ path: "C:/p", kind: "new", mode: "attached", isAutoMode: true })).toEqual({ path: "C:/p", kind: "existing", mode: "attached", isAutoMode: true });
    expect(resumedAdd({ path: "C:/p", kind: "existing", mode: "detached" })).toEqual({ path: "C:/p", kind: "existing", mode: "detached" });
  });
});

describe("folderNameOf", () => {
  it("gives the folder's last segment, either separator, a trailing one ignored", () => {
    expect(folderNameOf("C:\\WS\\my-app\\")).toBe("my-app");
    expect(folderNameOf("/home/me/app")).toBe("app");
  });
});
