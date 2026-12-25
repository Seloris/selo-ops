import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { uptime } from "node:os";
import { dirname, join } from "node:path";
import { headBranch } from "../features/projects/projects.home.js";
import type { InstancePlace, InstanceTool } from "../features/projects/projects.instance.js";
import type { RunManifest, ServerRunner } from "../features/servers/servers.runner.js";
import type { ListeningProcess, ServerSystem } from "../features/servers/servers.system.js";

// `server` BR-12 to BR-16: the demo's projects with one instance of their app. Their queue is the plugin's own
// `instance.mjs`, but for what stops an app: their servers are fake, their records bearing the demo's own pid, which the
// plugin would kill.

const COMPONENT = "app";
const START = "npm run dev";
// Never bound: the plugin only looks whether something answers there.
const PORT = 47_310;
const RECORD = ".git/selo/instance.json";
export const INSTANCE_FILES = {
  "selo.yaml": `name: queue\nchangelog: fragments\nfixed_ports: true\ncomponents:\n  - {name: ${COMPONENT}, path: src, port: ${String(PORT)}}\n`,
  "src/CLAUDE.md": `\`\`\`component\nkind: front\ncommands:\n  build: npm run build\n  serve: ${START}\n\`\`\`\n`,
};

export interface DemoInstance {
  // `app`: Selo Ops runs it in the main checkout; `outside`: started from the person's IDE.
  runs: "app" | "outside" | null;
  // The session testing now, then those waiting, in order.
  turn: { sessionId: string; root: string } | null;
  places: { sessionId: string; root: string }[];
}
interface Stored {
  v: number;
  turn: object | null;
  tested: object | null;
  loan: object | null;
  places: InstancePlace[];
}

export function createDemoInstances(base: { runner: ServerRunner; system: ServerSystem }, plugin: InstanceTool) {
  const key = (path: string) => path.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  const roots = new Set<string>();
  const outside = new Map<string, ListeningProcess>();
  const ownPort = new Set<string>();
  const json = (root: string, path: string, value: object) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), `${JSON.stringify(value, null, 2)}\n`);
  };
  // The outside program's port is its project's alone, the fake machine being one for all.
  const portOf = (checkout: string) => (ownPort.has(projectOf(checkout) ?? "") ? PORT + 1 : PORT);
  const manifestOf = (checkout: string): RunManifest => ({ fixedPorts: true, services: [], components: [{ name: COMPONENT, path: "src", port: portOf(checkout), serve: START, reloads: true, services: [], kind: "front", needs: [] }] });
  const projectOf = (checkout: string) => [...roots].find((r) => key(checkout) === r || key(checkout).startsWith(`${r}/`));
  const mainOf = (checkout: string) => checkout.replace(/[\\/]\.claude[\\/]worktrees[\\/].*$/, "");
  const running = new Set<string>();
  const runApp = (checkout: string, isRunning: boolean, startedAt = new Date().toISOString()) => {
    if (isRunning) running.add(key(checkout));
    else running.delete(key(checkout));
    json(mainOf(checkout), ".git/selo/slots/0.json", {
      v: 2, slot: 0, root: checkout, pid: process.pid, boot: Date.now() - uptime() * 1000, startedAt, stoppedAt: isRunning ? null : new Date().toISOString(), exited: [],
      components: isRunning ? [{ name: COMPONENT, mode: "dev", url: `http://localhost:${String(portOf(checkout))}`, pid: process.pid, supervisor: process.pid, startedAt, readyAt: startedAt, startedBy: { kind: "selo-ops" } }] : [],
    });
  };

  const runner: ServerRunner = {
    manifest: (root) => (projectOf(root) === undefined ? base.runner.manifest(root) : Promise.resolve(manifestOf(root))),
    start: (root, names, isDemo) => (projectOf(root) === undefined ? base.runner.start(root, names, isDemo) : Promise.resolve(runApp(root, true))),
    stop: (root, names) => (projectOf(root) === undefined ? base.runner.stop(root, names) : Promise.resolve(runApp(root, false))),
  };
  const system: ServerSystem = {
    ...base.system,
    answers: async (port) => [...outside.values()].some((p) => p.port === port) || (await base.system.answers(port)),
    listeners: async (ports) => [...[...outside.values()].filter((p) => ports.includes(p.port)), ...(await base.system.listeners(ports))],
    killTree: async (pid) => {
      const found = [...outside].find(([, p]) => p.pid === pid);
      if (found === undefined) await base.system.killTree(pid);
      else outside.delete(found[0]);
    },
  };

  // As the plugin's `lend`, on the fake servers.
  const lend = async (gitDir: string, root: string, id: string, isConfirmed: boolean) => {
    const rec = JSON.parse(readFileSync(join(root, RECORD), "utf8")) as Stored;
    const rank = rec.places.findIndex((p) => p.sessionId === id);
    const place = rec.places[rank];
    const branch = headBranch(root);
    const program = outside.get(key(root));
    const isRunning = running.has(key(root));
    if (rec.turn !== null || place === undefined || (program === undefined && !isRunning && branch === "main")) return plugin.run(gitDir, "lend", id);
    if (program !== undefined && !isConfirmed) return { action: "foreign", ports: [program.port] };
    if (program !== undefined) await system.killTree(program.pid);
    if (isRunning) runApp(root, false);
    const since = new Date().toISOString();
    json(root, RECORD, {
      ...rec,
      turn: { sessionId: id, root: place.root, since, given: "selo-ops", rank, waitedSince: place.since },
      loan: { from: { kind: branch !== "main" ? "branch" : program !== undefined ? "foreign" : "app", branch, root, since }, to: id, by: "selo-ops", since, servers: isRunning || program !== undefined ? [{ name: COMPONENT, mode: "dev" }] : [] },
      places: rec.places.filter((p) => p !== place),
    });
    return { action: "given" };
  };
  const tool: InstanceTool = {
    run: (gitDir, ...args) => {
      const root = gitDir.replace(/[\\/]\.git[\\/]?$/, "");
      const [command, id = ""] = args;
      if (projectOf(root) === undefined) return plugin.run(gitDir, ...args);
      if (command === "lend") return lend(gitDir, root, id, args.includes("--foreign"));
      if (command === "status" && outside.has(key(root))) return Promise.resolve({ action: "status", holder: { kind: "foreign" } });
      return plugin.run(gitDir, ...args);
    },
  };

  return {
    runner,
    system,
    tool,
    seed: (root: string, { runs, turn, places }: DemoInstance, at: (secondsAgo: number) => string) => {
      roots.add(key(root));
      if (runs === "app") runApp(root, true, at(1500));
      if (runs === "outside") {
        ownPort.add(key(root));
        outside.set(key(root), { port: portOf(root), pid: 41_872, name: "node.exe", path: "C:\\Program Files\\nodejs\\node.exe", commandLine: `node ${root.replace(/\//g, "\\")}\\node_modules\\vite\\bin\\vite.js` });
      }
      const branch = headBranch(root);
      json(root, RECORD, {
        v: 1, loan: null,
        turn: turn === null ? null : { ...turn, since: at(240), given: "claim" },
        tested: branch === "main" ? null : { branch, since: at(600) },
        places: places.map((p, i) => ({ kind: "session", ...p, since: at(420 - i * 120) })),
      });
    },
  };
}
export type DemoInstances = ReturnType<typeof createDemoInstances>;
