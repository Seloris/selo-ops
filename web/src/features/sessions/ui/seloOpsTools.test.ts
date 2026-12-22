import { describe, expect, it } from "vitest";
import { seloOpsLabel, toolLabel, toolTarget } from "./seloOpsTools.ts";

const selo = (tool: string) => `mcp__plugin_selo-flow_selo-ops__${tool}`;

describe("toolLabel", () => {
  it.each([
    ["list_children", "Enfants"],
    ["list_projects", "Projets"],
    ["launch_child", "Lancer un enfant"],
    ["reply_child", "Répondre"],
    ["answer_wait", "Répondre à l’attente"],
    ["chain_after", "Enchaîner après"],
    ["drop_held", "Oublier le travail en attente"],
    ["hand_off", "Confier"],
    ["ask_research", "Demander une recherche"],
    ["read_conversation", "Lire la conversation"],
    ["list_tickets", "Tickets"],
    ["create_ticket", "Créer un ticket"],
    ["update_ticket", "Modifier le ticket"],
    ["delete_ticket", "Supprimer le ticket"],
    ["research_ticket", "Approfondir le ticket"],
    ["launch_ticket", "Lancer le ticket"],
    ["list_landings", "File de merge"],
    ["land", "Merger"],
    ["remove_landing", "Retirer de la file"],
    ["archive_merged_sessions", "Archiver les sessions mergées"],
    ["clean_worktrees", "Nettoyer les worktrees"],
    ["list_sessions", "Sessions"],
  ])("names %s « Selo Ops · %s »", (tool, label) => {
    expect(toolLabel(selo(tool))).toBe(`Selo Ops · ${label}`);
  });

  it("keeps the bare name of a Selo Ops tool it does not know", () => {
    expect(toolLabel(selo("stop_child"))).toBe("Selo Ops · stop_child");
  });

  it("leaves any other tool's name unchanged", () => {
    expect(toolLabel("Bash")).toBe("Bash");
    expect(toolLabel("mcp__claude-in-chrome__navigate")).toBe("mcp__claude-in-chrome__navigate");
  });
});

describe("toolTarget", () => {
  it("words a cleanup's preview and its count of worktrees", () => {
    expect(toolTarget(selo("clean_worktrees"), null)).toBe("aperçu");
    expect(toolTarget(selo("clean_worktrees"), "1")).toBe("1 worktree");
    expect(toolTarget(selo("clean_worktrees"), "3")).toBe("3 worktrees");
  });

  it("names the project of a hand-off or a research, its id kept when unknown", () => {
    const projectName = (id: string) => (id === "C--work-ledger-api" ? "ledger-api" : null);
    expect(toolTarget(selo("hand_off"), "C--work-ledger-api Arrondir la TVA", projectName)).toBe("ledger-api Arrondir la TVA");
    expect(toolTarget(selo("ask_research"), "C--work-ledger-api Pourquoi ?", projectName)).toBe("ledger-api Pourquoi ?");
    expect(toolTarget(selo("hand_off"), "C--work-gone Arrondir", projectName)).toBe("C--work-gone Arrondir");
    expect(toolTarget(selo("hand_off"), "C--work-ledger-api Arrondir")).toBe("C--work-ledger-api Arrondir");
  });

  it("gives a Selo Ops tool's bare label, none for another tool", () => {
    expect(seloOpsLabel(selo("land"))).toBe("Merger");
    expect(seloOpsLabel(selo("stop_child"))).toBe("stop_child");
    expect(seloOpsLabel("Bash")).toBeNull();
  });

  it("keeps the other targets as the API gives them", () => {
    expect(toolTarget(selo("land"), "offline-sync +1")).toBe("offline-sync +1");
    expect(toolTarget(selo("update_ticket"), "#12")).toBe("#12");
    expect(toolTarget(selo("list_landings"), null)).toBeNull();
    expect(toolTarget("Bash", "npm test")).toBe("npm test");
  });
});
