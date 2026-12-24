import { describe, expect, it, vi } from "vitest";
import { declaredGroups, isNothingDeclared, sendAskingTrust, trustErrorText, type Declared, type RefusedFolder } from "./trustStep.ts";

interface Answer {
  data?: string;
  error?: { code?: string; untrusted?: RefusedFolder };
}

const NONE: Declared = { hooks: [], commands: [], mcpServers: [], allowRules: [], permissionModes: [], extraFolders: [], envNames: [], plugins: [], unreadable: [] };

describe("declaredGroups (app FR-47)", () => {
  it("lists each kind the root declares, in one order, the empty ones left out", () => {
    expect(
      declaredGroups({
        ...NONE,
        hooks: [
          { event: "PostToolUse", matcher: "Edit|Write", run: "npx prettier --write ." },
          { event: "SessionStart", matcher: null, run: "node hello.js" },
        ],
        commands: [{ setting: "statusLine", command: "node status.js" }],
        mcpServers: [{ name: "maps", run: "npx -y maps-mcp" }],
        allowRules: ["Bash(npm run *)"],
        permissionModes: ["bypassPermissions"],
        extraFolders: ["../shared-assets"],
        envNames: ["ANTHROPIC_BASE_URL"],
        plugins: ["selo-flow@selo"],
      }),
    ).toEqual([
      { label: "Hooks", items: ["PostToolUse (Edit|Write) : npx prettier --write .", "SessionStart : node hello.js"] },
      { label: "Commandes lancées par les réglages", items: ["statusLine : node status.js"] },
      { label: "Serveurs MCP", items: ["maps : npx -y maps-mcp"] },
      { label: "Règles d’autorisation", items: ["Bash(npm run *)"] },
      { label: "Mode d’autorisation par défaut", items: ["bypassPermissions"] },
      { label: "Dossiers supplémentaires", items: ["../shared-assets"] },
      { label: "Variables d’environnement", items: ["ANTHROPIC_BASE_URL"] },
      { label: "Plugins", items: ["selo-flow@selo"] },
    ]);
    expect(declaredGroups({ ...NONE, plugins: ["a@b"] }).map((g) => g.label)).toEqual(["Plugins"]);
  });

  it("names an MCP server that says nothing of what it runs", () => {
    expect(declaredGroups({ ...NONE, mcpServers: [{ name: "maps", run: "" }] })).toEqual([{ label: "Serveurs MCP", items: ["maps"] }]);
  });
});

describe("isNothingDeclared (app FR-47)", () => {
  it("holds only when every file was read and declares nothing", () => {
    expect(isNothingDeclared(NONE)).toBe(true);
    expect(isNothingDeclared({ ...NONE, allowRules: ["Read"] })).toBe(false);
    expect(isNothingDeclared({ ...NONE, permissionModes: ["acceptEdits"] })).toBe(false);
    expect(isNothingDeclared({ ...NONE, envNames: ["PATH"] })).toBe(false);
    expect(isNothingDeclared({ ...NONE, unreadable: [".mcp.json"] })).toBe(false);
  });
});

describe("trustErrorText (app FR-47)", () => {
  it("words each refusal by its code, sending to « Ouvrir Claude Code ici » all but the home folder's", () => {
    const codes = ["trust_config_missing", "trust_config_unreadable", "trust_config_busy", "trust_not_recorded"];
    const texts = codes.map((code) => trustErrorText(code, "API detail"));
    expect(new Set(texts).size).toBe(codes.length);
    for (const text of texts) {
      expect(text).toContain("« Ouvrir Claude Code ici »");
      expect(text).not.toContain("API detail");
    }
    const home = trustErrorText("trust_home_folder", "API detail");
    expect(home).not.toContain("API detail");
    expect(home).not.toContain("« Ouvrir Claude Code ici »");
  });

  it("says a folder gone or forgotten, and an API out of reach", () => {
    expect(trustErrorText("not_found", "Refused folder x")).toBe("Ce dossier n’existe plus, ou Selo Ops a redémarré depuis : « Réessayer » relance la demande.");
    expect(trustErrorText(null, "")).toBe("L’API ne répond pas.");
    expect(trustErrorText("forbidden", "Only a page")).toBe("Only a page");
  });
});

describe("sendAskingTrust (app FR-47)", () => {
  const untrusted = { id: "f1", root: "C:/code/app" };
  const refused = { error: { code: "folder_not_trusted", untrusted } };
  const done: Answer = { data: "started" };

  it("asks nothing when the launch goes, or is refused for another reason", async () => {
    const ask = vi.fn();
    expect(await sendAskingTrust(async () => done, ask)).toBe(done);
    const other = { error: { code: "quota_near" } };
    expect(await sendAskingTrust(async () => other, ask)).toBe(other);
    expect(ask).not.toHaveBeenCalled();
  });

  it("starts again what was refused once trusted, telling the send it is a second one", async () => {
    const send = vi.fn<(isAgain: boolean) => Promise<Answer>>().mockResolvedValueOnce(refused).mockResolvedValueOnce(done);
    const ask = vi.fn().mockResolvedValue(true);
    expect(await sendAskingTrust(send, ask)).toBe(done);
    expect(send.mock.calls).toEqual([[false], [true]]);
    expect(ask.mock.calls).toEqual([[untrusted, false]]);
  });

  it("starts nothing on « Annuler »: the refusal stays", async () => {
    const send = vi.fn().mockResolvedValue(refused);
    expect(await sendAskingTrust(send, async () => false)).toBe(refused);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("asks again, saying so, while « Réessayer » is still refused", async () => {
    const send = vi.fn().mockResolvedValueOnce(refused).mockResolvedValueOnce(refused).mockResolvedValueOnce(done);
    const ask = vi.fn().mockResolvedValue(true);
    expect(await sendAskingTrust(send, ask)).toBe(done);
    expect(ask.mock.calls).toEqual([
      [untrusted, false],
      [untrusted, true],
    ]);
  });
});
