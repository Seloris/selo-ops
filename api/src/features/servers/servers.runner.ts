import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { z } from "zod";
import { AppError, BusinessRuleError } from "../../shared/errors.js";
import { isPidAlive } from "../sessions/sessions.outside.js";

const run = promisify(execFile);

// `server` BR-02: what a checkout's manifest says a server is, read by the installed selo plugin's own reader.
export interface ManifestComponent {
  name: string;
  path: string;
  // Its base port: slot n listens on port + 10 × n.
  port: number | null;
  // Its `serve` command; a component without one is no server.
  serve: string | null;
  // `server` BR-07: the manifest's `reloads: true`.
  reloads: boolean;
  // The services it needs.
  services: string[];
  // Its block's `kind` (`front`, `api`, …); null when its CLAUDE.md gives none.
  kind: string | null;
  // The components it needs, as the manifest's `needs` (services apart).
  needs: string[];
}
export interface ManifestService {
  name: string;
  port: number;
  start: string;
}
export interface RunManifest {
  fixedPorts: boolean;
  components: ManifestComponent[];
  services: ManifestService[];
}

// `server` BR-02: the selo plugin's own scripts, never a command, a path or a port of a request.
export interface ServerRunner {
  manifest(root: string): Promise<RunManifest>;
  // Starts the named components (and those they need) or services on the checkout, as `run.mjs` does, started by Selo Ops;
  // resolves once they answer, rejects with the run's reason. `isDemo`: their demo (`server` BR-14).
  start(root: string, names: string[], isDemo?: boolean): Promise<void>;
  // `run.mjs --stop {names}`, awaited.
  stop(root: string, names: string[]): Promise<void>;
}

export const MIN_PLUGIN_VERSION = "3.13.0";
export const SLOT_STEP = 10;

const SELO_PORT_ENV = ["PORT", "PHONE_PORT", "API_HOST", "PGLITE_DIR", "WEB_DIST_DIR", "REBUILD_STATE_FILE", "SELO_DESKTOP_EXE", "BUGS_DIR", "ATTACHMENTS_DIR", "SELO_OPS_ALLOWED_HOSTS", "CLAUDE_CODE_SESSION_ID"];
// Selo Ops' own settings stay out of what it starts (another API would take its data folder), and it says it starts it.
// `apiUrl`: where the plugin asks this Selo Ops whether it can resume a session (`server` BR-16).
export const runEnv = (env: NodeJS.ProcessEnv = process.env, apiUrl?: string): NodeJS.ProcessEnv => ({
  ...Object.fromEntries(Object.entries(env).filter(([key]) => !SELO_PORT_ENV.includes(key))),
  SELO_STARTED_BY: "selo-ops",
  ...(apiUrl === undefined ? {} : { SELO_OPS_URL: apiUrl }),
});

const norm = (path: string) => path.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
export const mainOf = (root: string) => root.replace(/[\\/]\.claude[\\/]worktrees[\\/][^\\/]+[\\/]?$/i, "");
export const isOlder = (version: string, than: string) => version.localeCompare(than, "en", { numeric: true }) < 0;

const installSchema = z.object({ installPath: z.string(), version: z.string(), scope: z.string().nullish(), projectPath: z.string().nullish() });

// As the project's selo-run.mjs finds it: the install of the checkout or of its main checkout, else the user's, else the first.
export function pluginOf(pluginsFile: string, root: string, name = "selo-flow"): { path: string; version: string } | null {
  let installs: z.infer<typeof installSchema>[];
  try {
    const plugins = (JSON.parse(readFileSync(pluginsFile, "utf8")) as { plugins?: Record<string, unknown> }).plugins ?? {};
    installs = Object.entries(plugins)
      .filter(([key]) => key.split("@")[0] === name)
      .flatMap(([, list]) => (Array.isArray(list) ? list : []))
      .flatMap((i) => {
        const parsed = installSchema.safeParse(i);
        return parsed.success ? [parsed.data] : [];
      });
  } catch {
    return null;
  }
  const at = (p: string | null | undefined) => p != null && (norm(p) === norm(root) || norm(p) === norm(mainOf(root)));
  const found = installs.find((i) => at(i.projectPath)) ?? installs.find((i) => i.scope === "user") ?? installs[0];
  return found === undefined ? null : { path: found.installPath, version: found.version };
}

const manifestSchema = z.object({
  fixedPorts: z.boolean(),
  components: z.array(
    z.object({
      name: z.string(),
      path: z.string(),
      port: z.number().nullable(),
      reloads: z.boolean(),
      services: z.array(z.string()).catch([]),
      kind: z.string().nullable().catch(null),
      needs: z.array(z.string()).catch([]),
      commands: z.record(z.string(), z.string()),
    }),
  ),
  services: z.array(z.object({ name: z.string(), port: z.number(), start: z.string() })),
});

// The run, detached from the process that launches it (`server` BR-03): its output goes to a file until every server
// answers (the `SELO_RUN` line), then nowhere, so it never grows; the plugin's own logs keep the servers' output.
const WRAPPER = `const [runUrl, outFile, cwd, ...names] = process.argv.slice(1);
const { appendFileSync } = require("node:fs");
let open = true;
const out = (l) => { if (!open) return; try { appendFileSync(outFile, l + "\\n"); } catch {} if (l.startsWith("SELO_RUN ")) open = false; };
import(runUrl).then((m) => m.main(names, { cwd, out })).then((code) => { if (code) { out("SELO_EXIT " + code); process.exit(code); } }, (e) => { out(e.message); process.exit(1); });`;
// The plugin's service keeper pattern: a process that exits at once, so that no process tree of Selo Ops holds the run.
const LAUNCH = `const c = require("node:child_process").spawn(process.execPath, JSON.parse(process.argv[1]), { detached: true, stdio: "ignore", windowsHide: true }); c.unref(); console.log(c.pid ?? "");`;

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const read = (file: string) => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
};
// The run's reason: its last line that is not a server's output.
const reasonOf = (out: string) => {
  const lines = out.split("\n").map((l) => l.trim()).filter((l) => l !== "" && !l.startsWith("SELO_EXIT"));
  return [...lines].reverse().find((l) => !l.startsWith("[")) ?? lines.at(-1) ?? "the run ended without a word";
};

export function createPluginRunner({ pluginsFile, apiUrl, timeoutMs = 65_000, pollMs = 250, alive = isPidAlive }: { pluginsFile: string; apiUrl?: string; timeoutMs?: number; pollMs?: number; alive?: (pid: number) => boolean }): ServerRunner {
  const plugin = (root: string) => {
    const found = pluginOf(pluginsFile, root);
    if (found === null) throw new BusinessRuleError("plugin_missing", `selo-flow is not installed for ${root}`);
    return found;
  };
  // `server` BR-02: a run through a plugin that cannot record Selo Ops as its launcher is refused.
  const recentPlugin = (root: string) => {
    const found = plugin(root);
    if (isOlder(found.version, MIN_PLUGIN_VERSION)) throw new BusinessRuleError("plugin_too_old", `selo-flow ${found.version} is installed; Selo Ops needs ${MIN_PLUGIN_VERSION} or later`);
    return found;
  };
  const script = (root: string, name: string) => join(recentPlugin(root).path, "scripts", name);
  return {
    manifest: async (root) => {
      const file = join(plugin(root).path, "scripts", "manifest.mjs");
      const { readManifest } = (await import(pathToFileURL(file).href)) as { readManifest: (dir: string, opts: { env: NodeJS.ProcessEnv }) => unknown };
      const m = manifestSchema.parse(readManifest(root, { env: {} }));
      return {
        fixedPorts: m.fixedPorts,
        services: m.services,
        components: m.components.map((c) => ({ name: c.name, path: c.path, port: c.port, reloads: c.reloads, services: c.services, kind: c.kind, needs: c.needs, serve: c.commands["serve"] ?? null })),
      };
    },
    start: async (root, names, isDemo = false) => {
      const runUrl = pathToFileURL(script(root, "run.mjs")).href;
      const dir = mkdtempSync(join(tmpdir(), "selo-ops-run-"));
      const outFile = join(dir, "out.log");
      try {
        const { stdout } = await run(process.execPath, ["-e", LAUNCH, JSON.stringify(["-e", WRAPPER, runUrl, outFile, root, ...names, ...(isDemo ? ["--demo"] : [])])], { cwd: root, env: runEnv(process.env, apiUrl), windowsHide: true, timeout: 15_000 });
        const pid = Number(stdout.trim());
        if (!pid) throw new AppError(502, "server_start_failed", "The run could not be started");
        for (const until = Date.now() + timeoutMs; ; await sleep(pollMs)) {
          const out = read(outFile);
          if (out.includes("SELO_RUN ")) return;
          if (!alive(pid)) throw new AppError(502, "server_start_failed", reasonOf(read(outFile)));
          if (Date.now() > until) throw new AppError(502, "server_start_failed", `No answer within ${String(Math.round(timeoutMs / 1000))} s: ${reasonOf(out)}`);
        }
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
    stop: async (root, names) => {
      const runPath = script(root, "run.mjs");
      if (!existsSync(runPath)) throw new AppError(502, "server_stop_failed", `No ${runPath}`);
      try {
        await run(process.execPath, [runPath, "--stop", ...names], { cwd: root, env: runEnv(process.env, apiUrl), windowsHide: true, timeout: 60_000 });
      } catch (error) {
        const out = (error as { stdout?: string }).stdout ?? "";
        throw new AppError(502, "server_stop_failed", reasonOf(out || (error instanceof Error ? error.message : String(error))));
      }
    },
  };
}
