import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { uptime } from "node:os";
import { join } from "node:path";
import type { AppSettingsRepository } from "../features/settings/settings.repository.js";
import type { RunManifest, ServerRunner } from "../features/servers/servers.runner.js";
import type { ListeningProcess, ServerSystem } from "../features/servers/servers.system.js";
import type { StoredSettings } from "../features/servers/servers.settings.js";

// `servers` FR-01 to FR-13: the demo's servers, covering the mockup's states with the demo's own projects: selo-ops runs
// everything (its worktree landed-prs by a session) beside the desktop app's reserved ports; atelier-web an API, a front
// starting, a stopped Mailpit its API needs, and on its worktree size-guide two crashes, one « Garder lancé » given up;
// harbor-mobile fixed ports, two servers « Lancé ailleurs », Azurite and a SQL Server « vu seulement »; ledger-api no selo.yaml.
// A fake runner and a fake machine: its actions rewrite these records only, never start nor stop anything.

const component = (name: string, path: string, port: number, serve: string, extra: Partial<RunManifest["components"][number]> = {}) => ({ name, path, port, serve, reloads: false, services: [], kind: null, needs: [], ...extra });

export async function seedDemoServers(root: string, now: number, appSettings: AppSettingsRepository): Promise<{ runner: ServerRunner; system: ServerSystem }> {
  const at = (secondsAgo: number) => new Date(now - secondsAgo * 1000).toISOString();
  const boot = Date.now() - uptime() * 1000;
  const key = (path: string) => path.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  const seloOps = `${root}/selo-ops`;
  const atelier = `${root}/atelier-web`;
  const harbor = `${root}/harbor-mobile`;
  const parcelDesk = `${root}/parcel-desk`;
  const worktree = (project: string, name: string) => `${project}/.claude/worktrees/${name}`;
  const seloDir = (project: string) => join(project, ".git", "selo");

  const seloManifest: RunManifest = { fixedPorts: false, services: [], components: [component("api", "api", 3000, "npm run dev", { reloads: true }), component("web", "web", 5173, "npm run dev", { reloads: true, kind: "front", needs: ["api"] })] };
  const atelierManifest: RunManifest = {
    fixedPorts: false,
    services: [{ name: "mailpit", port: 8025, start: "mailpit" }],
    components: [component("api", "api", 3000, "npm start", { services: ["mailpit"] }), component("web", "web", 5173, "npx vite", { kind: "front", needs: ["api"] })],
  };
  const harborManifest: RunManifest = {
    fixedPorts: true,
    services: [{ name: "azurite", port: 10000, start: "azurite --silent" }],
    components: [component("api", "src/Harbor.Api", 7001, "dotnet run", { services: ["azurite"] }), component("backoffice", "src/Harbor.Web", 4201, "npx nx serve backoffice", { kind: "front", needs: ["api"] }), component("frontoffice", "src/Harbor.Web", 4200, "npx nx serve frontoffice", { kind: "front", needs: ["api"] })],
  };
  const manifests = new Map<string, RunManifest>([
    [key(seloOps), seloManifest],
    [key(worktree(seloOps, "landed-prs")), seloManifest],
    [key(atelier), atelierManifest],
    [key(worktree(atelier, "size-guide")), atelierManifest],
    [key(worktree(atelier, "one-step-checkout")), atelierManifest],
    [key(harbor), harborManifest],
    // The release train's worktrees (`seedDemo`): blocked while develop holds the fixed ports (`servers` FR-08).
    [key(worktree(harbor, "driver-signature")), harborManifest],
    [key(worktree(harbor, "stop-notes")), harborManifest],
    // The add of a project at its last steps (`demo.setups.ts`): an app to start.
    [key(parcelDesk), { fixedPorts: false, services: [], components: [component("api", "api", 3000, "npm run dev"), component("web", "web", 5173, "npm run dev", { kind: "front", needs: ["api"] })] }],
  ]);
  // `server` BR-01: harbor-mobile's worktrees a checkout on disk, as seedDemo writes atelier-web's (landed-prs, a real one, kept).
  for (const path of [worktree(seloOps, "landed-prs"), worktree(harbor, "driver-signature"), worktree(harbor, "stop-notes")]) {
    if (existsSync(join(path, ".git"))) continue;
    mkdirSync(path, { recursive: true });
    writeFileSync(join(path, ".git"), "gitdir: demo\n");
  }
  for (const [project, text] of [
    [atelier, "selo: 3.13.0\nname: atelier-web\n"],
    [harbor, "selo: 3.13.0\nname: harbor-mobile\nbase_branch: develop\nfixed_ports: true\n"],
  ] as const) writeFileSync(join(project, "selo.yaml"), text);

  const writeLog = (project: string, file: string, lines: string[]) => {
    const path = join(seloDir(project), "logs", file).replace(/\\/g, "/");
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, `${lines.join("\n")}\n`);
    return path;
  };
  const writeRecord = (project: string, sub: string, name: string, rec: object) => {
    mkdirSync(join(seloDir(project), sub), { recursive: true });
    writeFileSync(join(seloDir(project), sub, `${name}.json`), `${JSON.stringify({ v: 2, ...rec }, null, 2)}\n`);
  };
  const live = (startedAt: string, readyAt: string | null, startedBy: object, log: string) => ({ pid: process.pid, supervisor: process.pid, startedAt, readyAt, startedBy, log });
  const selo = { kind: "selo-ops" };
  const serving = (port: number) => [`> dev`, `listening on http://localhost:${String(port)}`, "GET /v1/sessions 200 12ms"];

  writeRecord(seloOps, "slots", "0", {
    slot: 0, root: seloOps, pid: process.pid, boot, startedAt: at(8040), stoppedAt: null, exited: [],
    components: [
      { name: "api", mode: "dev", url: "http://localhost:3000", ...live(at(8040), at(8036), selo, writeLog(seloOps, "0/api.dev.log", serving(3000))) },
      { name: "web", mode: "dev", url: "http://localhost:5173", ...live(at(8035), at(8030), selo, writeLog(seloOps, "0/web.dev.log", ["VITE ready in 412 ms", "Local: http://localhost:5173/"])) },
    ],
  });
  const landedPrs = { kind: "session", sessionId: "7d4f1b26-a83e-4c50-b9d7-1e6a2c8f0b35" };
  writeRecord(seloOps, "slots", "2", {
    slot: 2, root: worktree(seloOps, "landed-prs"), pid: process.pid, boot, startedAt: at(720), stoppedAt: null, exited: [],
    components: [
      { name: "api", mode: "dev", url: "http://localhost:3020", ...live(at(720), at(716), landedPrs, writeLog(seloOps, "2/api.dev.log", serving(3020))) },
      { name: "web", mode: "dev", url: "http://localhost:5193", ...live(at(715), at(712), landedPrs, writeLog(seloOps, "2/web.dev.log", ["VITE ready in 388 ms"])) },
    ],
  });
  // atelier-web's slot 0, as the projects page reads it, now with what the plugin records since 3.13.0.
  writeRecord(atelier, "slots", "0", {
    slot: 0, root: atelier, pid: process.pid, boot, startedAt: at(3780), stoppedAt: null, exited: [],
    components: [
      { name: "api", mode: "dev", url: "http://localhost:3000", ...live(at(3780), at(3776), selo, writeLog(atelier, "0/api.dev.log", ["> atelier-api@1.4.0 start", "listening on http://localhost:3000"])) },
      { name: "web", mode: "dev", url: "http://localhost:5173", ...live(at(8), null, selo, writeLog(atelier, "0/web.dev.log", ["> vite"])) },
    ],
  });
  const sizeGuide = { kind: "session", sessionId: "5c8e2a71-d4f9-4b36-a0e7-91b3f6d2c845" };
  const crashLog = (file: string, lines: string[]) => writeLog(atelier, file, lines);
  writeRecord(atelier, "slots", "3", {
    slot: 3, root: worktree(atelier, "size-guide"), pid: 1, boot, startedAt: at(1500), stoppedAt: at(240), components: [],
    exited: [
      { name: "api", mode: "dev", url: "http://localhost:3030", startedAt: at(1500), exitedAt: at(1260), exitCode: 1, asked: false, startedBy: sizeGuide,
        log: crashLog("3/api.dev.log", ["> atelier-api@1.4.0 start", "listening on http://localhost:3030", "GET /v1/invoices 200 14ms", "node:internal/modules/cjs/loader:1228", "  throw err;", "Error: Cannot find module './pdf/render.js'"]) },
      { name: "web", mode: "dev", url: "http://localhost:5203", startedAt: at(300), exitedAt: at(240), exitCode: 1, asked: false, startedBy: selo,
        log: crashLog("3/web.dev.log", ["> npx vite", "Error: Cannot find module 'vite'"]) },
    ],
  });
  writeRecord(atelier, "services", "mailpit", { name: "mailpit", port: 8025, pid: 1, boot, startedAt: at(9000), readyAt: at(8990), startedBy: selo, log: writeLog(atelier, "services/mailpit.log", ["[smtp] listening on :1025"]), exitedAt: at(3000), exitCode: "signal", asked: true, stoppedBy: selo });
  writeRecord(harbor, "services", "azurite", { name: "azurite", port: 10000, pid: process.pid, boot, startedAt: at(35100), readyAt: at(35095), startedBy: selo, log: writeLog(harbor, "services/azurite.log", ["Azurite Blob service is successfully listening at http://127.0.0.1:10000"]) });

  const id = (path: string) => path.replace(/[^A-Za-z0-9]/g, "-");
  const settings: StoredSettings = {
    projects: { [id(harbor)]: { seen: [{ name: "SQL Server", windowsService: "MSSQLSERVER" }] } },
    servers: {
      [`${id(seloOps)}\n${key(seloOps)}\nweb`]: { isKeepAlive: true, isWantedRunning: true },
      [`${id(seloOps)}\n${key(worktree(seloOps, "landed-prs"))}\nweb`]: { isKeepAlive: true },
      [`${id(atelier)}\n${key(atelier)}\nweb`]: { isKeepAlive: true, isWantedRunning: true },
      [`${id(atelier)}\n${key(worktree(atelier, "size-guide"))}\nweb`]: {
        isKeepAlive: true, crashes: [at(478), at(468), at(438), at(378), at(278)], givenUpAt: at(238), givenUpLine: "Error: Cannot find module 'vite'",
      },
    },
  };
  await appSettings.write("servers", settings);
  // `apps` FR-05: two of the demo's fronts shown in « Apps », one named and described.
  await appSettings.write("apps", {
    [id(atelier)]: { web: { isShown: true } },
    [id(harbor)]: { frontoffice: { isShown: true, name: "Harbor client", description: "Le portail des clients, sur develop" } },
  });

  const answering = new Set([3900, 3901, 6379]);
  let processes: ListeningProcess[] = [
    { port: 7001, pid: 31072, name: "Harbor.Api.exe", path: `${harbor}/src/Harbor.Api/bin/Debug/net8.0/Harbor.Api.exe`.replace(/\//g, "\\"), commandLine: null },
    { port: 4201, pid: 3028, name: "node.exe", path: "C:\\Program Files\\nodejs\\node.exe", commandLine: `node ${harbor.replace(/\//g, "\\")}\\node_modules\\nx\\bin\\nx.js serve backoffice` },
  ];
  // The demo's actions rewrite the records as a run would.
  const slotFile = (project: string, checkout: string) => {
    const dir = join(seloDir(project), "slots");
    mkdirSync(dir, { recursive: true });
    // The checkout's own slot first, wherever it is; else the lowest free one.
    let free: number | null = null;
    for (let n = 0; n < 20; n += 1) {
      const file = join(dir, `${String(n)}.json`);
      if (!existsSync(file)) {
        free ??= n;
        continue;
      }
      const rec = JSON.parse(readFileSync(file, "utf8")) as { root: string; slot: number; components: { name: string; [k: string]: unknown }[]; exited?: { name: string; [k: string]: unknown }[]; [k: string]: unknown };
      if (key(rec.root) === key(checkout)) return { file, rec: { ...rec, pid: process.pid, boot, stoppedAt: null, exited: rec.exited ?? [] } };
    }
    if (free === null) throw new Error("no free slot");
    return { file: join(dir, `${String(free)}.json`), rec: { v: 2, slot: free, root: checkout, pid: process.pid, boot, startedAt: new Date().toISOString(), stoppedAt: null, components: [], exited: [] } };
  };
  const projectOf = (checkout: string) => [seloOps, atelier, harbor, parcelDesk].find((p) => key(checkout).startsWith(key(p))) ?? seloOps;
  const runner: ServerRunner = {
    manifest: (path) => {
      const m = manifests.get(key(path));
      return m === undefined ? Promise.reject(new Error(`No selo.yaml found from ${path} upwards`)) : Promise.resolve(m);
    },
    start: (checkout, names) => {
      const project = projectOf(checkout);
      const m = manifests.get(key(checkout));
      const { file, rec } = slotFile(project, checkout);
      for (const name of names) {
        const c = m?.components.find((x) => x.name === name);
        const svc = m?.services.find((x) => x.name === name);
        if (svc !== undefined) writeRecord(project, "services", name, { name, port: svc.port, pid: process.pid, boot, startedAt: new Date().toISOString(), readyAt: new Date().toISOString(), startedBy: selo, log: writeLog(project, `services/${name}.log`, ["started by the demo"]) });
        if (c === undefined) continue;
        rec.components = [...rec.components.filter((x) => x.name !== name), { name, mode: "dev", url: `http://localhost:${String((c.port ?? 0) + 10 * rec.slot)}`, ...live(new Date().toISOString(), new Date().toISOString(), selo, writeLog(project, `${String(rec.slot)}/${name}.dev.log`, ["started by the demo"])) }];
        rec.exited = rec.exited.filter((x) => x.name !== name);
      }
      writeFileSync(file, JSON.stringify(rec, null, 2));
      return Promise.resolve();
    },
    stop: (checkout, names) => {
      const project = projectOf(checkout);
      const { file, rec } = slotFile(project, checkout);
      for (const c of rec.components.filter((x) => names.includes(x.name))) rec.exited = [...rec.exited.filter((x) => x.name !== c.name), { ...c, exitedAt: new Date().toISOString(), exitCode: "signal", asked: true, stoppedBy: selo }];
      rec.components = rec.components.filter((x) => !names.includes(x.name));
      writeFileSync(file, JSON.stringify(rec, null, 2));
      for (const name of names) {
        const svcFile = join(seloDir(project), "services", `${name}.json`);
        if (existsSync(svcFile)) writeFileSync(svcFile, JSON.stringify({ ...(JSON.parse(readFileSync(svcFile, "utf8")) as object), exitedAt: new Date().toISOString(), exitCode: "signal", asked: true, stoppedBy: selo }, null, 2));
      }
      return Promise.resolve();
    },
  };
  const system: ServerSystem = {
    answers: (port) => Promise.resolve(answering.has(port) || processes.some((p) => p.port === port)),
    listeners: (ports) => Promise.resolve(processes.filter((p) => ports.includes(p.port))),
    killTree: (pid) => {
      processes = processes.filter((p) => p.pid !== pid);
      return Promise.resolve();
    },
    isRunning: (target) => Promise.resolve(target.windowsService === "MSSQLSERVER"),
  };
  return { runner, system };
}
