import { describe, expect, it } from "vitest";
import { commandOf, EMPTY_FORM } from "../../sessions/ui/newSession.ts";
import { filterBugs, filterCounts, fixAvailability, fixPresetOf, fixRequestOf, monitorCount, openCount, readErrorText, sendAvailability, sendErrorText, staleText, statusColor, statusErrorText, statusLabel, type Bug } from "./bugView.ts";

const bug = (overrides: Partial<Bug> = {}): Bug => ({
  id: "20261117-101500-1",
  status: "open",
  project: { name: "ledger-api", folder: "C:/code/ledger-api" },
  sessionId: "5e1b9d70-2c4a-4f83-8d6e-a9f0c3b7e214",
  title: "Le solde ignore les avoirs",
  description: "",
  evidence: "",
  fixPrompt: "",
  createdAt: "2026-11-17T10:15:00.000Z",
  updatedAt: "2026-11-17T10:15:00.000Z",
  fixSession: null,
  ...overrides,
});
const on = { isBugMonitorOn: true, isCliLaunchOn: true };

describe("sendAvailability", () => {
  it("is ready for an open bug, with or without a project, both switches on", () => {
    expect(sendAvailability(bug(), on)).toBe("ready");
    expect(sendAvailability(bug({ project: null }), on)).toBe("ready");
  });

  it("hides the button for a bug that is not open", () => {
    for (const status of ["launched", "fixed", "dismissed"] as const) expect(sendAvailability(bug({ status }), on)).toBe("hidden");
  });

  it("gives the first reason that holds: the monitor off, then the CLI mode off", () => {
    expect(sendAvailability(bug(), { isBugMonitorOn: false, isCliLaunchOn: false })).toBe("monitorOff");
    expect(sendAvailability(bug(), { isBugMonitorOn: true, isCliLaunchOn: false })).toBe("cliOff");
  });
});

describe("fixAvailability", () => {
  const project = { id: "C--code-selo-ops", folder: "C:/code/selo-ops" };

  it("is ready for an open bug while new sessions can start and Selo Ops' project is found", () => {
    expect(fixAvailability(bug(), project, null)).toBe("ready");
  });

  it("hides the button for a bug that is not open", () => {
    expect(fixAvailability(bug({ status: "launched" }), project, null)).toBe("hidden");
  });

  it("gives the new session's block first, then the missing project", () => {
    expect(fixAvailability(bug(), null, "cliOff")).toBe("cliOff");
    expect(fixAvailability(bug(), null, "apiDown")).toBe("apiDown");
    expect(fixAvailability(bug(), null, null)).toBe("noProject");
  });
});

describe("fixRequestOf", () => {
  it("drops the fix prompt's leading pilot command, the window adding it", () => {
    expect(fixRequestOf("/selo-flow:pilot  Garde le filtre au retour")).toBe("Garde le filtre au retour");
    expect(fixRequestOf("Garde le filtre au retour")).toBe("Garde le filtre au retour");
    expect(fixRequestOf("  /selo-flow:pilot\nGarde le filtre")).toBe("Garde le filtre");
  });
});

describe("fixPresetOf", () => {
  it("opens on the pilot choosing the lane, in a new worktree, autonomous, whatever the remembered choices", () => {
    const remembered = { ...EMPTY_FORM, mode: "simple" as const, card: "quick" as const, newWorktree: false, isAutonomous: false };
    expect(commandOf({ ...remembered, ...fixPresetOf("/selo-flow:pilot Garde le filtre") })).toBe("/selo-flow:pilot Garde le filtre — worktree — autonomous");
  });
});

describe("filterBugs and filterCounts", () => {
  const bugs = [
    bug({ id: "20261117-101500-1", status: "open", title: "Export CSV vide" }),
    bug({ id: "20261117-101500-2", status: "open", evidence: "le fichier export.csv est vide" }),
    bug({ id: "20261117-101500-3", status: "launched", description: "Le diff d'un fichier renommé" }),
    bug({ id: "20261117-101500-4", status: "fixed" }),
    bug({ id: "20261117-101500-5", status: "dismissed" }),
  ];

  it("counts each status and all of them", () => {
    expect(filterCounts(bugs)).toEqual({ open: 2, launched: 1, fixed: 1, dismissed: 1, all: 5 });
  });

  it("keeps the bugs of the status chosen, or every bug for « Tous »", () => {
    expect(filterBugs(bugs, "open", "").map((b) => b.id)).toEqual(["20261117-101500-1", "20261117-101500-2"]);
    expect(filterBugs(bugs, "all", "")).toHaveLength(5);
  });

  it("searches the id, title, description and evidence, ignoring case and accents", () => {
    expect(filterBugs(bugs, "all", "EXPORT").map((b) => b.id)).toEqual(["20261117-101500-1", "20261117-101500-2"]);
    expect(filterBugs(bugs, "all", "renomme").map((b) => b.id)).toEqual(["20261117-101500-3"]);
    expect(filterBugs(bugs, "all", "101500-4").map((b) => b.id)).toEqual(["20261117-101500-4"]);
    expect(filterBugs(bugs, "open", "renommé")).toEqual([]);
  });
});

describe("openCount and monitorCount", () => {
  const data = { bugs: [bug(), bug({ status: "launched" }), bug({ status: "open" })] };

  it("counts the open bugs", () => {
    expect(openCount(data.bugs)).toBe(2);
  });

  it("gives the monitor's session its count of open bugs and of all, none at 0 or before the list is read", () => {
    expect(monitorCount(data)).toEqual({ open: 2, total: 3 });
    expect(monitorCount({ bugs: [bug({ status: "fixed" })] })).toBeNull();
    expect(monitorCount(undefined)).toBeNull();
  });
});

describe("statusLabel and statusColor", () => {
  it("names each status in French, each in its own colour", () => {
    expect(["open", "launched", "fixed", "dismissed"].map((s) => statusLabel(s as Bug["status"]))).toEqual(["ouvert", "lancé", "corrigé", "écarté"]);
    expect(new Set(["open", "launched", "fixed", "dismissed"].map((s) => statusColor(s as Bug["status"]))).size).toBe(4);
  });
});

describe("sendErrorText", () => {
  it("words a refusal by its code, any other failure as unknown, never the API's message (FR-07)", () => {
    expect(sendErrorText("cli_launch_off")).toBe("« Lancer les sessions en CLI » est désactivé dans les Réglages");
    expect(sendErrorText("bug_monitor_off")).toBe("« Moniteur de bugs » est désactivé dans les Réglages");
    expect(sendErrorText("bug_not_open")).toBe("Ce bug n’est plus ouvert");
    expect(sendErrorText("not_found")).toBe("Ce bug n’est plus dans la liste");
    expect(sendErrorText("bugs_unreadable")).toBe("Envoi impossible : dossier inaccessible");
    expect(sendErrorText("disk full")).toBe("Envoi impossible : erreur inconnue");
    expect(sendErrorText("toString")).toBe("Envoi impossible : erreur inconnue");
    expect(sendErrorText(null)).toBe("Envoi impossible : erreur inconnue");
  });
});

describe("statusErrorText", () => {
  it("words a refused status change by its code, any other failure as unknown (FR-07)", () => {
    expect(statusErrorText("not_found")).toBe("Statut non modifié : ce bug n’est plus dans la liste");
    expect(statusErrorText("validation_failed")).toBe("Statut non modifié : statut invalide");
    expect(statusErrorText("bugs_unreadable")).toBe("Statut non modifié : dossier inaccessible");
    expect(statusErrorText("internal")).toBe("Statut non modifié : erreur inconnue");
    expect(statusErrorText(null)).toBe("Statut non modifié : erreur inconnue");
  });
});

describe("readErrorText and staleText", () => {
  it("names the unreadable folder, any other read failure as unknown (FR-01, FR-07)", () => {
    expect(readErrorText("bugs_unreadable", "C:/code/selo-ops/.claude/local/bugs")).toBe("Liste des bugs illisible : le dossier C:/code/selo-ops/.claude/local/bugs est inaccessible.");
    expect(readErrorText("internal", "Something broke")).toBe("Impossible de lire les bugs : erreur inconnue");
    expect(readErrorText(null, null)).toBe("Impossible de lire les bugs : erreur inconnue");
  });

  it("says why a refresh failed in French, the list kept", () => {
    expect(staleText("bugs_unreadable")).toBe("Rafraîchissement impossible (dossier inaccessible) : la liste est celle de la dernière lecture");
    expect(staleText(null)).toBe("Rafraîchissement impossible (erreur inconnue) : la liste est celle de la dernière lecture");
  });
});
