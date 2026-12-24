import { describe, expect, it } from "vitest";
import { addBlockOf, addErrorText, folderKindText, folderNameOf, modesOf, needsSession, resumedAdd, shownModeOf } from "./addProject.ts";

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
  it("disables « Ajouter » while the path is empty", () => {
    expect(addBlockOf("  ", false, null)).toBe("Indique le dossier du projet");
  });

  it("disables it while a session is needed and the CLI mode is off or unread", () => {
    expect(addBlockOf("C:/p", true, "cliOff")).toBe("Active le mode CLI dans Réglages");
    expect(addBlockOf("C:/p", true, "apiDown")).toBe("API injoignable : les réglages n’ont pas pu être lus");
  });

  it("leaves it enabled for a rescan whatever the CLI mode, and when nothing blocks", () => {
    expect(addBlockOf("C:/p", false, "cliOff")).toBeNull();
    expect(addBlockOf("C:/p", true, null)).toBeNull();
  });
});

describe("addErrorText (projects FR-29)", () => {
  it("words the refusals by their code", () => {
    expect(addErrorText("folder_not_new", "x")).toBe("Ce dossier n’est pas vide, ou il est déjà dans un dépôt git : choisis « Dossier existant ».");
    expect(addErrorText("already_listed", "x")).toBe("Selo Ops liste déjà ce projet.");
    expect(addErrorText("add_in_progress", "x")).toBe("Ce dossier est déjà en cours d’ajout.");
    expect(addErrorText("detached_to_attached", "x")).toBe("Un projet détaché ne redevient jamais attaché.");
  });

  it("gives the API's message for another failure, a fallback when it has none", () => {
    expect(addErrorText("git_init_failed", "boom")).toBe("L’ajout a échoué : boom");
    expect(addErrorText(null, "")).toBe("L’ajout a échoué : l’API ne répond pas");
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
