import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createSeloPluginReader } from "../../src/features/prerequisites/prerequisites.plugins.js";
import { createPrerequisiteService } from "../../src/features/prerequisites/prerequisites.service.js";
import { createDemoPrerequisites, type DemoPrerequisites } from "../../src/seed/demo.prerequisites.js";

// `project` BR-67: what the browser tests meet with DEMO_PREREQUISITES.
function demo(mode: DemoPrerequisites) {
  const dir = mkdtempSync(join(tmpdir(), "selo-ops-demo-prerequisites-"));
  const folders = { claudePluginsFile: join(dir, "installed_plugins.json"), claudeSettingsFile: join(dir, "settings.json") };
  const user = [{ scope: "user", installPath: dir, version: "3.27.0" }];
  writeFileSync(folders.claudePluginsFile, JSON.stringify({ version: 2, plugins: { "selo-flow@selo": user, "selo-feed@selo": user } }));
  writeFileSync(folders.claudeSettingsFile, JSON.stringify({ model: "opus", enabledPlugins: { "selo-flow@selo": true, "selo-feed@selo": true } }));
  const tools = createDemoPrerequisites(folders, mode, 0);
  return createPrerequisiteService({ tools, plugins: createSeloPluginReader({ pluginsFile: folders.claudePluginsFile, settingsFile: folders.claudeSettingsFile, mainCheckout: dir }) });
}
const statesOf = async (service: ReturnType<typeof demo>) => {
  const { isClaudeFound, plugins, git } = await service.read();
  return [isClaudeFound, ...plugins.map((p) => p.state), git.hasName];
};

describe("the demo's prerequisites", () => {
  it("are all present by default, and Claude Code missing too with `no-claude`", async () => {
    // Act, Assert
    expect(await statesOf(demo(undefined))).toEqual([true, "ready", "ready", true]);
    expect(await statesOf(demo("no-claude"))).toEqual([false, "missing", "missing", false]);
  });

  it("are installed one after the other with `missing`, selo-feed on the second try, git's identity then there", async () => {
    // Arrange
    const service = demo("missing");
    expect(await statesOf(service)).toEqual([true, "missing", "missing", false]);

    // Act
    await expect(service.install("selo-feed")).rejects.toMatchObject({ code: "plugin_install_failed" });
    await service.install("selo-feed");
    const between = await statesOf(service);
    await service.install("selo-flow");

    // Assert
    expect(between).toEqual([true, "missing", "ready", false]);
    expect(await statesOf(service)).toEqual([true, "ready", "ready", true]);
  });

  it("lack git's identity in a folder just initialised alone with `git-elsewhere`", async () => {
    // Arrange
    const service = demo("git-elsewhere");
    const folder = mkdtempSync(join(tmpdir(), "selo-ops-demo-prerequisites-"));

    // Act, Assert
    expect(await statesOf(service)).toEqual([true, "ready", "ready", true]);
    await expect(service.assertIdentity(folder)).resolves.toBeUndefined();
    mkdirSync(join(folder, ".git"));
    await expect(service.assertIdentity(folder)).rejects.toMatchObject({ code: "prerequisites_missing" });
  });
});
