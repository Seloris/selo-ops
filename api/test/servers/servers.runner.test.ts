import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createPluginRunner, pluginOf, runEnv } from "../../src/features/servers/servers.runner.js";
import { isPidAlive } from "../../src/features/sessions/sessions.outside.js";

// A stub of the selo plugin: its run.mjs records its pid and its environment in the checkout, then does what the first
// name says (ok: answers then lives 3 s; fail: exits 1 with a reason; hang: never answers); never a real server.
const STUB_RUN = `import { writeFileSync } from "node:fs";
import { join } from "node:path";
export const main = async (names, { cwd, out }) => {
  writeFileSync(join(cwd, "run.json"), JSON.stringify({ pid: process.pid, names, startedBy: process.env.SELO_STARTED_BY ?? null, port: process.env.PORT ?? null }));
  if (names[0] === "fail") { out("[api] Error: boom"); out("api exited (1) before answering on http://localhost:1."); process.exit(1); }
  if (names[0] === "hang") { setInterval(() => {}, 1000); return 0; }
  out("api  http://localhost:1"); out("SELO_RUN {}"); out("never written");
  setTimeout(() => process.exit(0), 3000);
  return 0;
};
if (process.argv[2] === "--stop") { writeFileSync(join(process.cwd(), "stop.json"), JSON.stringify(process.argv.slice(3))); process.exit(process.argv[3] === "refused" ? 1 : 0); }
`;
const STUB_MANIFEST = `export const readManifest = (dir) => ({ root: dir, fixedPorts: false, services: [{ name: "azurite", port: 10000, start: "azurite" }],
  components: [{ name: "api", path: "api", port: 3000, reloads: true, needs: [], services: ["azurite"], kind: "api", commands: { serve: "npm run dev", test: "x" } }, { name: "lib", path: "lib", port: null, reloads: false, needs: [], services: [], commands: {} }] });
`;

const spawned: number[] = [];
afterEach(() => {
  // Only the processes this file's stub started.
  for (const pid of spawned.splice(0)) if (isPidAlive(pid)) process.kill(pid);
});

function setup(version = "3.13.0") {
  const base = mkdtempSync(join(tmpdir(), "selo-ops-runner-"));
  const plugin = join(base, "plugin");
  mkdirSync(join(plugin, "scripts"), { recursive: true });
  writeFileSync(join(plugin, "scripts", "run.mjs"), STUB_RUN);
  writeFileSync(join(plugin, "scripts", "manifest.mjs"), STUB_MANIFEST);
  const root = join(base, "project");
  mkdirSync(root);
  execFileSync("git", ["init", "-q"], { cwd: root });
  const pluginsFile = join(base, "installed_plugins.json");
  writeFileSync(pluginsFile, JSON.stringify({ plugins: { "selo-flow@selo": [{ scope: "user", installPath: plugin, version }] } }));
  const recorded = () => {
    const run = JSON.parse(readFileSync(join(root, "run.json"), "utf8")) as { pid: number; names: string[]; startedBy: string | null; port: string | null };
    spawned.push(run.pid);
    return run;
  };
  return { root, pluginsFile, recorded };
}

describe("pluginOf", () => {
  it("takes the install of the checkout's main checkout, else the user's", () => {
    // Arrange
    const dir = mkdtempSync(join(tmpdir(), "selo-ops-plugins-"));
    const file = join(dir, "installed_plugins.json");
    writeFileSync(file, JSON.stringify({ plugins: { "selo-flow@selo": [{ scope: "user", installPath: "C:/user", version: "3.13.0" }, { scope: "project", projectPath: "C:\\code\\app", installPath: "C:/project", version: "3.12.0" }], "other@x": [] } }));

    // Act
    const inWorktree = pluginOf(file, "C:/code/app/.claude/worktrees/feature");
    const elsewhere = pluginOf(file, "C:/code/other");

    // Assert
    expect(inWorktree).toEqual({ path: "C:/project", version: "3.12.0" });
    expect(elsewhere).toEqual({ path: "C:/user", version: "3.13.0" });
    expect(pluginOf(join(dir, "missing.json"), "C:/code/app")).toBeNull();
  });
});

describe("runEnv", () => {
  it("keeps Selo Ops' own settings out of what it starts, and says Selo Ops starts it", () => {
    // Act
    const env = runEnv({ PATH: "p", PORT: "3900", PHONE_PORT: "3901", PGLITE_DIR: "x", CLAUDE_CODE_SESSION_ID: "s" });

    // Assert
    expect(env).toEqual({ PATH: "p", SELO_STARTED_BY: "selo-ops" });
  });

  it("gives the plugin this API's address, whatever Selo Ops its own environment names (`server` BR-16)", () => {
    // Act
    const env = runEnv({ PATH: "p", SELO_OPS_URL: "http://127.0.0.1:1" }, "http://127.0.0.1:2");

    // Assert
    expect(env).toEqual({ PATH: "p", SELO_STARTED_BY: "selo-ops", SELO_OPS_URL: "http://127.0.0.1:2" });
  });
});

describe("createPluginRunner", { timeout: 30_000 }, () => {
  it("reads the checkout's manifest through the plugin's own reader", async () => {
    // Arrange
    const { root, pluginsFile } = setup();

    // Act
    const manifest = await createPluginRunner({ pluginsFile }).manifest(root);

    // Assert
    expect(manifest).toEqual({
      fixedPorts: false,
      services: [{ name: "azurite", port: 10000, start: "azurite" }],
      components: [{ name: "api", path: "api", port: 3000, reloads: true, services: ["azurite"], kind: "api", needs: [], serve: "npm run dev" }, { name: "lib", path: "lib", port: null, reloads: false, services: [], kind: null, needs: [], serve: null }],
    });
  });

  it("starts run.mjs detached, started by Selo Ops, and resolves once it answers; the run lives on", async () => {
    // Arrange
    const { root, pluginsFile, recorded } = setup();

    // Act
    await createPluginRunner({ pluginsFile }).start(root, ["ok", "web"]);

    // Assert
    const run = recorded();
    expect(run).toMatchObject({ names: ["ok", "web"], startedBy: "selo-ops", port: null });
    expect(isPidAlive(run.pid)).toBe(true);
  });

  it("rejects with the run's reason when it ends before answering", async () => {
    // Arrange
    const { root, pluginsFile, recorded } = setup();

    // Act
    const failure = createPluginRunner({ pluginsFile, pollMs: 50 }).start(root, ["fail"]);

    // Assert
    await expect(failure).rejects.toMatchObject({ status: 502, code: "server_start_failed", message: "api exited (1) before answering on http://localhost:1." });
    recorded();
  });

  it("gives up waiting after its timeout, the run left to its own", async () => {
    // Arrange
    const { root, pluginsFile, recorded } = setup();

    // Act
    const failure = createPluginRunner({ pluginsFile, timeoutMs: 1500, pollMs: 50 }).start(root, ["hang"]);

    // Assert
    await expect(failure).rejects.toMatchObject({ code: "server_start_failed", message: expect.stringContaining("No answer within") as string });
    expect(isPidAlive(recorded().pid)).toBe(true);
  });

  it("refuses a plugin older than 3.13.0, nothing run", async () => {
    // Arrange
    const { root, pluginsFile } = setup("3.12.4");

    // Act
    const refused = createPluginRunner({ pluginsFile }).start(root, ["ok"]);

    // Assert
    await expect(refused).rejects.toMatchObject({ status: 422, code: "plugin_too_old" });
    expect(existsSync(join(root, "run.json"))).toBe(false);
  });

  it("stops through run.mjs --stop, awaited, its failure an error", async () => {
    // Arrange
    const { root, pluginsFile } = setup();
    const runner = createPluginRunner({ pluginsFile });

    // Act
    await runner.stop(root, ["api", "web"]);
    const stopped = JSON.parse(readFileSync(join(root, "stop.json"), "utf8")) as string[];
    const refused = runner.stop(root, ["refused"]);

    // Assert
    expect(stopped).toEqual(["api", "web"]);
    await expect(refused).rejects.toMatchObject({ status: 502, code: "server_stop_failed" });
  });
});
