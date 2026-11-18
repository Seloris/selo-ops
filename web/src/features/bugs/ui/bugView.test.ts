import { describe, expect, it } from "vitest";
import { commandOf, EMPTY_FORM } from "../../sessions/ui/newSession.ts";
import type { ConversationMessage } from "../../sessions/data/conversation.ts";
import { bugsNotedIn, deleteErrorText, directFixOf, folderErrorText, filterBugs, filterCounts, fixAvailability, fixPresetOf, fixRequestOf, monitorCount, queueAvailability, openCount, readErrorText, staleText, statusColor, statusErrorText, statusLabel, type Bug } from "./bugView.ts";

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
  it("opens on the pilot choosing the lane, in a new worktree, with no question, whatever the remembered choices", () => {
    const remembered = { ...EMPTY_FORM, mode: "simple" as const, card: "quick" as const, newWorktree: false, questions: "all" as const };
    expect(commandOf({ ...remembered, ...fixPresetOf(bug({ fixPrompt: "/selo-flow:pilot Garde le filtre" })) })).toBe(
      "/selo-flow:pilot Garde le filtre Read the session 5e1b9d70-2c4a-4f83-8d6e-a9f0c3b7e214 it was found in through Selo Ops (its entry and its conversation), reproduce the bug first, then fix it. — worktree --questions none",
    );
  });

  it("locks the agent on the bug monitor", () => {
    expect(fixPresetOf(bug())).toMatchObject({ agent: "bugMonitor", isAgentLocked: true });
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

describe("statusErrorText", () => {
  it("words a refused status change by its code, any other failure as unknown (FR-07)", () => {
    expect(statusErrorText("not_found")).toBe("Statut non modifié : ce bug n’est plus dans la liste");
    expect(statusErrorText("validation_failed")).toBe("Statut non modifié : statut invalide");
    expect(statusErrorText("bugs_unreadable")).toBe("Statut non modifié : dossier inaccessible");
    expect(statusErrorText("internal")).toBe("Statut non modifié : erreur inconnue");
    expect(statusErrorText(null)).toBe("Statut non modifié : erreur inconnue");
  });
});

describe("deleteErrorText and folderErrorText", () => {
  it("words a refused deletion by its code, any other failure as unknown (FR-07, FR-09)", () => {
    expect(deleteErrorText("not_found")).toBe("Bug non supprimé : ce bug n’est plus dans la liste");
    expect(deleteErrorText("internal")).toBe("Bug non supprimé : erreur inconnue");
  });

  it("words a folder that cannot be opened by its code, any other failure as unknown (FR-07, FR-08)", () => {
    expect(folderErrorText("bugs_folder_missing")).toBe("Dossier non ouvert : le dossier des bugs n'existe pas encore");
    expect(folderErrorText("bugs_folder_open_failed")).toBe("Dossier non ouvert : l'explorateur de fichiers n'a pas pu démarrer");
    expect(folderErrorText(null)).toBe("Dossier non ouvert : erreur inconnue");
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

describe("bugsNotedIn", () => {
  const message = (offset: number, role: "person" | "claude", text: string): ConversationMessage => ({ offset, role, at: null, parts: [{ kind: "text", text }] });
  const open = bug({ id: "20261117-101500-1" });
  const launched = bug({ id: "20261117-101500-2", status: "launched" });
  const fixed = bug({ id: "20261117-101500-3", status: "fixed" });

  it("puts each open or launched bug under the first reply of Claude that names its id (sessions-live FR-107)", () => {
    const messages = [
      message(1, "person", "Retour bug : 20261117-101500-1"),
      message(2, "claude", "J'ai créé `20261117-101500-1.json` et noté 20261117-101500-2."),
      message(3, "claude", "Le bug 20261117-101500-1 est déjà noté."),
    ];
    expect(bugsNotedIn(messages, [open, launched])).toEqual(new Map([[2, [open, launched]]]));
  });

  it("leaves out a fixed or dismissed bug, an id the list does not hold and tool calls", () => {
    const call: ConversationMessage = { offset: 2, role: "claude", at: null, parts: [{ kind: "tool", name: "Bash", target: "cat 20261117-101500-1.json" }] };
    expect(bugsNotedIn([message(1, "claude", "20261117-101500-3 et 20261117-101500-9"), call], [open, fixed])).toEqual(new Map());
  });
});

describe("directFixOf", () => {
  it("starts the pilot in fastlane, in a new worktree, with no question, in Selo Ops' checkout, the bug named", () => {
    const fix = directFixOf(bug({ fixPrompt: "/selo-flow:pilot Le solde ignore les avoirs" }), { id: "C--code-selo-ops", folder: "C:/code/selo-ops" });
    expect(fix).toEqual({
      projectId: "C--code-selo-ops",
      body: {
        folder: "C:/code/selo-ops",
        command:
          "/selo-flow:pilot Le solde ignore les avoirs Read the session 5e1b9d70-2c4a-4f83-8d6e-a9f0c3b7e214 it was found in through Selo Ops (its entry and its conversation), reproduce the bug first, then fix it. --fastlane --worktree --questions none",
        title: "Le solde ignore les avoirs",
        isAutoMode: true,
        bugId: "20261117-101500-1",
      },
    });
  });
});

describe("queueAvailability (bugs FR-10)", () => {
  it("disables « Mettre en file » while the bug's task is in the file, else follows « Lancer la correction »", () => {
    expect(queueAvailability("ready", false)).toBe("ready");
    expect(queueAvailability("ready", true)).toBe("queued");
    expect(queueAvailability("cliOff", false)).toBe("cliOff");
    expect(queueAvailability("hidden", true)).toBe("hidden");
  });
});
