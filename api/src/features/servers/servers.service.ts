import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { ConflictError, NotFoundError, type ProblemDetails } from "../../shared/errors.js";
import type { Clock } from "../../shared/clock.js";
import type { RunEntry, RunRecord, ServiceRecord, SlotReader } from "../projects/projects.slots.js";
import { gitDirOf, type InstanceHolder, type InstanceReader } from "../projects/projects.instance.js";
import { seloPath } from "../projects/projects.home.js";
import { MANIFEST_FILE } from "../projects/projects.manifest.js";
import type { Project } from "../projects/projects.schema.js";
import { logUnder, tailLog, type ChangedFiles } from "./servers.files.js";
import { SLOT_STEP, type ManifestComponent, type RunManifest, type ServerRunner } from "./servers.runner.js";
import type {
  ProjectServerSettingsInput,
  ProjectServerSettingsResponse,
  ProjectServiceRow,
  Server,
  ServerAction,
  ServerCheckout,
  ServerLog,
  ServerSettingsInput,
  ServerStartedBy,
  ServersProject,
  ServersResponse,
} from "./servers.schema.js";
import { keyParts, serverKey, type ServerSettings, type ServerSettingsStore, type StoredSettings } from "./servers.settings.js";
import type { ListeningProcess, ServerSystem } from "./servers.system.js";

// `server` BR-10: Selo Ops' own reserved ports (`desktop` BR-03, BR-04).
export const DESKTOP_PORTS = [3900, 3901, 3902];
// `server` BR-06.
export const KEEP_ALIVE_DELAYS_S = [2, 5, 15, 30, 60];
const CRASH_WINDOW_MS = 10 * 60_000;
const MAX_FAILURES = 5;
// `server` BR-07.
const RESTART_QUIET_MS = 3000;
const RELOADING_COMMAND = /\bwatch\b|\bvite\b|nx serve/i;
// `server` BR-09: dev services Selo Ops knows by their usual port.
const KNOWN_SERVICES = [
  { name: "Azurite (blob)", port: 10000 },
  { name: "SQL Server", port: 1433 },
  { name: "PostgreSQL", port: 5432 },
  { name: "Redis", port: 6379 },
  { name: "RabbitMQ", port: 5672 },
  { name: "MongoDB", port: 27017 },
  { name: "Mailpit", port: 8025 },
  { name: "Cosmos DB", port: 8081 },
];
const MAX_SLOTS = 20;

const norm = (path: string) => path.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
const same = (a: string, b: string) => norm(a) === norm(b);
const time = (iso: string | null | undefined) => (iso == null ? 0 : Date.parse(iso) || 0);
const newest = <T>(items: T[], at: (item: T) => string | null | undefined) => [...items].sort((a, b) => time(at(b)) - time(at(a)))[0];
const worktreeOf = (root: string) => /\/\.claude\/worktrees\/([^/]+)$/i.exec(root.replace(/\\/g, "/").replace(/\/+$/, ""))?.[1] ?? null;
const urlOf = (port: number, slot: number) => `http://localhost:${String(port + SLOT_STEP * slot)}`;
// `server` BR-05: a folder boundary, so that `C:/WS/app-old` or a worktree `feat2` is never taken for `C:/WS/app` or `feat`.
export const isPathUnder = (path: string | null, root: string) => path !== null && norm(path).startsWith(`${norm(root)}/`);
export const namesFolder = (commandLine: string | null, root: string) => {
  if (commandLine === null) return false;
  const t = commandLine.replace(/\\/g, "/").toLowerCase();
  const r = norm(root);
  for (let i = t.indexOf(r); i !== -1; i = t.indexOf(r, i + 1)) if ([undefined, "/", '"', " "].includes(t[i + r.length])) return true;
  return false;
};

// `servers` FR-09: refused, the port and the program holding it given.
export class PortHeldError extends ConflictError {
  constructor(readonly held: { port: number; program: string | null; pid: number | null }) {
    super("port_held", `Port ${String(held.port)} is held by another program${held.program === null ? "" : ` (${held.program}, pid ${String(held.pid)})`}`);
  }

  override toProblemDetails(): ProblemDetails {
    return { ...super.toProblemDetails(), held: this.held };
  }
}

// `server` BR-08: refused, the checkout holding the fixed ports given (`servers` FR-08).
export class FixedPortsHeldError extends ConflictError {
  constructor(readonly heldBy: { branch: string | null; components: string[] }) {
    super("fixed_ports_held", `The fixed ports are held by ${heldBy.branch ?? "another checkout"}`);
  }

  override toProblemDetails(): ProblemDetails {
    return { ...super.toProblemDetails(), heldBy: this.heldBy };
  }
}

export interface SessionInfo {
  title: string | null;
  // Neither ended nor archived (`server` BR-04: a stop or a restart asks first).
  isOpen: boolean;
  // Not archived, ended or not (`servers` FR-03: its launcher links to it).
  isLinkable: boolean;
}

interface CheckoutRef {
  root: string;
  branch: string | null;
  isBase: boolean;
}

// What the page and the keeper read of one server, beside what the page shows.
interface Row {
  key: string;
  server: Server | ProjectServiceRow;
  root: string;
  // `server` BR-06: how its last run ended when it does not run: a stop asked, or a run record left by a reboot.
  ended: "asked" | "lost" | null;
}

interface ProjectView {
  project: ServersProject;
  rows: Row[];
  manifest: RunManifest | null;
  runs: RunRecord[];
  serviceRecords: ServiceRecord[];
  // `server` BR-12: who has the project's one instance; null when nobody known, or each checkout its slot.
  instance: InstanceHolder | null;
}

// `server` BR-14: a program « Lancé ailleurs » on the ports of an instance to lend, the server it is and its checkout.
export interface PlacedProgram {
  name: string;
  root: string;
  port: number;
  pid: number;
  program: string | null;
}

// A project's base checkout with its manifest, as the list read them; `source` hands that read back to start and stop.
export interface BaseCheckoutView {
  project: ServersProject;
  base: ServerCheckout;
  manifest: RunManifest;
  source: ProjectView;
}

const baseViewOf = (v: ProjectView): BaseCheckoutView[] => {
  const base = v.project.checkouts.find((c) => c.isBase);
  return v.manifest === null || base === undefined || base.error !== null ? [] : [{ project: v.project, base, manifest: v.manifest, source: v }];
};

const toStartedBy = (by: RunEntry["startedBy"], sessions: Map<string, SessionInfo>): ServerStartedBy | null => {
  if (by == null) return null;
  const kind = by.kind === "selo-ops" || by.kind === "session" ? by.kind : "terminal";
  const sessionId = kind === "session" ? (by.sessionId ?? null) : null;
  const session = sessionId === null ? undefined : sessions.get(sessionId);
  return { kind, sessionId, sessionTitle: session?.title ?? null, isSessionOpen: session?.isOpen ?? false, isSessionLinkable: session?.isLinkable ?? false };
};

const givenUpOf = (s: ServerSettings | undefined): Server["givenUp"] => {
  if (s?.givenUpAt === undefined) return null;
  const crashes = (s.crashes ?? []).map(time).sort((a, b) => a - b);
  // The failed restarts (`server` BR-06).
  return { at: s.givenUpAt, failures: crashes.length, durationMs: Math.round((crashes.at(-1) ?? 0) - (crashes[0] ?? 0)), line: s.givenUpLine ?? null };
};

// `servers` FR-03: a crash's last log line.
const lastLineOf = (log: string | null | undefined) => (log == null ? null : (tailLog(log, 1)[0] ?? null));

export function createServerService({
  projects,
  slots,
  instances,
  runner,
  system,
  settings,
  sessions,
  changedFiles,
  ownRoot,
  clock,
  processKeptMs = 0,
  portFreeWait = { intervalMs: 250, attempts: 40 },
}: {
  projects: { list(): { projects: Project[] } };
  slots: SlotReader;
  // `server` BR-12: the record of a project's one instance.
  instances: Pick<InstanceReader, "read">;
  runner: ServerRunner;
  system: ServerSystem;
  settings: ServerSettingsStore;
  // The export's sessions, by id: their title (`session` BR-75; null without `withTitles`, the keeper's) and whether they are open.
  sessions: (withTitles: boolean) => Promise<Map<string, SessionInfo>>;
  changedFiles: ChangedFiles;
  // `server` BR-10: Selo Ops' own checkout, where its reserved ports show.
  ownRoot: string;
  clock: Clock;
  // How long the lists show the processes found on a project's ports before looking again; 0: never kept.
  processKeptMs?: number;
  // `server` BR-05: how long a take-over waits for the port to be free.
  portFreeWait?: { intervalMs: number; attempts: number };
}) {
  const now = () => clock.now().getTime();
  // `server` BR-01: a worktree still listed whose checkout is gone from disk (no folder, or a leftover with no `.git`) is no checkout,
  // unless a live run still holds it (a removal that failed while its server ran): that server stays stoppable.
  const checkoutsOf = (p: Project): CheckoutRef[] => [
    { root: p.root, branch: p.branch, isBase: true },
    ...p.worktrees.filter((w) => existsSync(join(w.root, ".git")) || slots.runs(join(p.root, ".git")).some((r) => r.isLive && same(r.root, w.root))).map((w) => ({ root: w.root, branch: w.branch, isBase: false })),
  ];
  const manifestOf = async (root: string): Promise<{ manifest: RunManifest | null; error: string | null }> => {
    try {
      return { manifest: await runner.manifest(root), error: null };
    } catch (error) {
      return { manifest: null, error: error instanceof Error ? error.message : String(error) };
    }
  };
  const reloadsOf = (c: ManifestComponent, overrides: Record<string, boolean> | undefined) => ({
    value: overrides?.[c.name] ?? (c.reloads || RELOADING_COMMAND.test(c.serve ?? "")),
    isGuess: overrides?.[c.name] === undefined && !c.reloads,
  });

  // `server` BR-05: the deepest checkout of the project whose folder the process's program or command line names.
  const checkoutOfProcess = (checkouts: CheckoutRef[], process: { path: string | null; commandLine: string | null }) =>
    checkouts.filter((c) => isPathUnder(process.path, c.root) || namesFolder(process.commandLine, c.root)).sort((a, b) => b.root.length - a.root.length)[0];

  // The processes on a project's answering ports, kept for the lists while the same ports answer (the lookup starts a
  // PowerShell, 0.5 s and more). `server` BR-05: an action never acts on a kept one, it looks again (`isFresh`).
  const keptProcesses = new Map<string, { ports: string; at: number; found: Promise<ListeningProcess[]> }>();
  const processesOn = (projectId: string, ports: number[], isFresh: boolean): Promise<ListeningProcess[]> => {
    if (ports.length === 0) {
      keptProcesses.delete(projectId);
      return Promise.resolve([]);
    }
    const key = [...ports].sort((a, b) => a - b).join();
    const last = keptProcesses.get(projectId);
    if (!isFresh && last?.ports === key && now() - last.at < processKeptMs) return last.found;
    const kept = { ports: key, at: now(), found: system.listeners(ports) };
    keptProcesses.set(projectId, kept);
    const forget = () => {
      if (keptProcesses.get(projectId) === kept) keptProcesses.delete(projectId);
    };
    // A port whose process was not found (a lookup that failed) is looked at again on the next read.
    kept.found.then((found) => {
      if (!ports.every((port) => found.some((l) => l.port === port))) forget();
    }, forget);
    return kept.found;
  };

  const view = async (
    p: Project,
    stored: StoredSettings,
    sessionInfo: Map<string, SessionInfo>,
    { withSystem, isFresh = false }: { withSystem: boolean; isFresh?: boolean },
  ): Promise<ProjectView> => {
    const projectSettings = stored.projects[p.id] ?? {};
    const isFixedPortsForced = projectSettings.isFixedPortsForced === true;
    const base: ServersProject = { id: p.id, name: p.name, root: p.root, manifest: "ok", error: null, fixedPorts: isFixedPortsForced, isFixedPortsForced, instanceTurn: null, checkouts: [], services: [], seenServices: [] };
    // `project` BR-21: a detached project's manifest is its `.selo/selo.yaml`.
    if (!existsSync(seloPath(p.root, MANIFEST_FILE))) return { project: { ...base, manifest: "missing" }, rows: [], manifest: null, runs: [], serviceRecords: [], instance: null };
    const { manifest, error } = await manifestOf(p.root);
    if (manifest === null) return { project: { ...base, manifest: "error", error }, rows: [], manifest: null, runs: [], serviceRecords: [], instance: null };
    const gitDir = join(p.root, ".git");
    const runs = slots.runs(gitDir);
    const serviceRecords = slots.services(gitDir);
    const fixedPorts = manifest.fixedPorts || isFixedPortsForced;
    // The plugin reads selo.yaml alone: ports forced fixed here have no queue.
    const instance = manifest.fixedPorts ? (instances.read(gitDirOf(p.root))?.holder ?? null) : null;
    const checkouts = checkoutsOf(p);
    const rows: Row[] = [];
    const settingOf = (key: string) => stored.servers[key];

    // Services first: a component's missing ones are named on its row.
    const services: ProjectServiceRow[] = [];
    for (const svc of manifest.services) {
      const rec = serviceRecords.find((r) => r.name === svc.name);
      const key = serverKey(p.id, null, svc.name);
      const isOutside = rec?.isLive !== true && withSystem && (await system.answers(svc.port));
      const state: Server["state"] = rec?.isLive === true ? (rec.readyAt === null ? "starting" : "running") : isOutside ? "running" : rec?.exitedAt != null && rec.asked !== true ? "crashed" : "stopped";
      const isLiveRec = rec?.isLive === true;
      const row: ProjectServiceRow = {
        name: svc.name,
        url: `http://localhost:${String(svc.port)}`,
        port: svc.port,
        state,
        exitCode: !isLiveRec && !isOutside ? (rec?.exitCode ?? null) : null,
        lastLine: state === "crashed" ? lastLineOf(logUnder(gitDir, rec?.log)) : null,
        startedAt: isOutside ? null : (rec?.startedAt ?? null),
        exitedAt: !isLiveRec && !isOutside ? (rec?.exitedAt ?? null) : null,
        startedBy: isOutside ? null : toStartedBy(rec?.startedBy, sessionInfo),
        isKeepAlive: settingOf(key)?.isKeepAlive === true,
        givenUp: givenUpOf(settingOf(key)),
        hasLog: !isOutside && logUnder(gitDir, rec?.log) !== null,
        isOutside,
        usedBy: manifest.components.filter((c) => c.services.includes(svc.name)).map((c) => c.name),
      };
      services.push(row);
      rows.push({ key, server: row, root: p.root, ended: state === "stopped" && rec?.asked === true ? "asked" : null });
    }
    const missingOf = (c: ManifestComponent) => c.services.filter((n) => services.find((s) => s.name === n)?.state !== "running");

    const checkoutViews: ServerCheckout[] = [];
    const foreignCandidates: { checkout: CheckoutRef; server: Server; port: number }[] = [];
    for (const checkout of checkouts) {
      const { manifest: own, error: ownError } = checkout.isBase ? { manifest, error: null } : await manifestOf(checkout.root);
      const mine = runs.filter((r) => same(r.root, checkout.root));
      const live = mine.filter((r) => r.isLive);
      const lastRun = newest(live.length > 0 ? live : mine, (r) => r.startedAt);
      const slot = fixedPorts ? (lastRun === undefined ? null : 0) : (lastRun?.slot ?? null);
      const servers: Server[] = [];
      for (const c of (own?.components ?? []).filter((x) => x.serve !== null)) {
        const key = serverKey(p.id, checkout.root, c.name);
        const setting = settingOf(key);
        const liveEntries = live.flatMap((r) => r.components.filter((e) => e.name === c.name));
        const entry = liveEntries.find((e) => e.mode === "dev") ?? liveEntries.find((e) => e.mode === "demo") ?? null;
        const exit = newest(mine.flatMap((r) => r.exited.filter((e) => e.name === c.name && e.mode === "dev")), (e) => e.exitedAt);
        // A run that died with its machine or its supervisor leaves its components behind, never recorded as exited.
        const lost = newest(mine.filter((r) => !r.isLive).flatMap((r) => r.components.filter((e) => e.name === c.name && e.mode === "dev")), (e) => e.startedAt);
        const isLost = entry === null && lost !== undefined && time(lost.startedAt) > time(exit?.exitedAt);
        const state: Server["state"] = entry !== null ? (entry.readyAt === null ? "starting" : "running") : !isLost && exit !== undefined && exit.asked !== true ? "crashed" : "stopped";
        const reloads = reloadsOf(c, projectSettings.reloads).value;
        const startedAt = entry?.startedAt ?? (isLost ? (lost.startedAt ?? null) : (exit?.startedAt ?? null));
        const changes =
          entry !== null && entry.mode === "dev" && !reloads && entry.startedAt != null ? await changedFiles(checkout.root, c.path, time(entry.startedAt)) : null;
        const server: Server = {
          name: c.name,
          url: entry?.url ?? (c.port === null ? null : urlOf(c.port, slot ?? 0)),
          port: entry !== null ? Number(/:(\d+)/.exec(entry.url)?.[1]) || null : c.port === null ? null : c.port + SLOT_STEP * (slot ?? 0),
          state,
          exitCode: entry === null && !isLost ? (exit?.exitCode ?? null) : null,
          lastLine: state === "crashed" ? lastLineOf(logUnder(gitDir, exit?.log)) : null,
          startedAt,
          exitedAt: entry === null && !isLost ? (exit?.exitedAt ?? null) : null,
          startedBy: toStartedBy((entry ?? (isLost ? lost : exit))?.startedBy, sessionInfo),
          isKeepAlive: setting?.isKeepAlive === true,
          givenUp: givenUpOf(setting),
          hasLog: logUnder(gitDir, (entry ?? (isLost ? lost : exit))?.log) !== null,
          isDemo: entry?.mode === "demo",
          foreign: null,
          reloads,
          isRestartOnChange: setting?.isRestartOnChange === true,
          changes: changes === null ? null : { count: changes.count, folder: c.path, newestAt: new Date(changes.newestAt).toISOString() },
          missingServices: missingOf(c),
        };
        servers.push(server);
        rows.push({ key, server, root: checkout.root, ended: state !== "stopped" ? null : isLost ? "lost" : exit?.asked === true ? "asked" : null });
        if (entry === null && server.port !== null && withSystem) foreignCandidates.push({ checkout, server, port: server.port });
      }
      const desktopPorts = withSystem && same(checkout.root, ownRoot) ? (await Promise.all(DESKTOP_PORTS.map(async (port) => ((await system.answers(port)) ? [port] : [])))).flat() : [];
      checkoutViews.push({ root: checkout.root, branch: checkout.branch, isBase: checkout.isBase, worktree: checkout.isBase ? null : worktreeOf(checkout.root), slot, holdsPorts: false, heldBy: null, desktopPorts, servers, error: ownError });
    }

    // `server` BR-05: a manifest port answering with no live record, held by a process from inside that checkout.
    const answering = (await Promise.all(foreignCandidates.map(async (f) => ((await system.answers(f.port)) ? [f] : [])))).flat();
    if (withSystem) {
      const listeners = await processesOn(p.id, answering.map((f) => f.port), isFresh);
      for (const f of answering) {
        const process = listeners.find((l) => l.port === f.port);
        if (process === undefined) continue;
        const holder = checkoutOfProcess(checkouts, process);
        if (holder === undefined || !same(holder.root, f.checkout.root)) continue;
        // Its program's folder when the path is inside the checkout, else the checkout's.
        const folder = process.path !== null && isPathUnder(process.path, f.checkout.root) ? dirname(process.path) : f.checkout.root;
        Object.assign(f.server, { state: "running", exitCode: null, lastLine: null, exitedAt: null, startedAt: null, startedBy: { kind: "terminal", sessionId: null, sessionTitle: null, isSessionOpen: false, isSessionLinkable: false }, hasLog: false, foreign: { pid: process.pid, program: process.name, folder } });
        const row = rows.find((r) => r.server === f.server);
        if (row !== undefined) row.ended = null;
      }
    }

    // `server` BR-08: the checkout running servers holds a fixed-ports project's ports; the others wait.
    if (fixedPorts) {
      const isActive = (s: Server) => s.state === "running" || s.state === "starting";
      const holder = checkoutViews.find((c) => c.servers.some(isActive));
      for (const c of checkoutViews) {
        if (holder === undefined) break;
        if (c === holder) c.holdsPorts = true;
        else c.heldBy = { branch: holder.branch, components: holder.servers.filter(isActive).map((s) => s.name) };
      }
      // `server` BR-12: a branch under test holds with its app stopped, a lender while its servers start again.
      if (holder === undefined && instance !== null && instance.kind !== "session") {
        for (const c of checkoutViews) if (instance.root !== null && !same(c.root, instance.root)) c.heldBy = { branch: instance.branch, components: [] };
      }
    }
    const tester = instance?.kind === "session" ? instance.sessionId : null;
    const instanceTurn = tester === null ? null : { sessionId: tester, sessionTitle: sessionInfo.get(tester)?.title ?? null };

    const seenServices = withSystem
      ? await Promise.all(
          (projectSettings.seen ?? []).map(async (s) => ({
            name: s.name,
            port: s.port ?? null,
            windowsService: s.windowsService ?? null,
            processName: s.processName ?? null,
            isRunning: await system.isRunning(s).catch(() => false),
          })),
        )
      : [];
    return { project: { ...base, fixedPorts, instanceTurn, checkouts: checkoutViews, services, seenServices }, rows, manifest, runs, serviceRecords, instance };
  };

  // `server` BR-06: a removed worktree's settings go with it.
  const dropGone = async (list: Project[], stored: StoredSettings) => {
    const known = new Map(list.map((p) => [p.id, new Set(checkoutsOf(p).map((c) => norm(c.root)))]));
    const gone = Object.keys(stored.servers).filter((key) => {
      const { projectId, checkout } = keyParts(key);
      const roots = known.get(projectId);
      return roots !== undefined && checkout !== null && !roots.has(checkout);
    });
    if (gone.length === 0) return stored;
    return settings.update((s) => {
      for (const key of gone) delete s.servers[key];
    });
  };

  // The keeper reads only the projects it holds settings for, without the machine's processes.
  const readAll = async (isKeeper: boolean) => {
    const before = await settings.read();
    // Every 2 s: no project is read while no server has a setting.
    if (isKeeper && Object.keys(before.servers).length === 0) return { views: [], stored: before };
    const list = projects.list().projects;
    const stored = await dropGone(list, before);
    const kept = new Set(Object.keys(stored.servers).map((key) => keyParts(key).projectId));
    if (isKeeper && kept.size === 0) return { views: [], stored };
    const sessionInfo = await sessions(!isKeeper);
    const views = await Promise.all(list.filter((p) => !isKeeper || kept.has(p.id)).map((p) => view(p, stored, sessionInfo, { withSystem: !isKeeper })));
    return { views, stored };
  };

  const projectOf = (id: string) => {
    const project = projects.list().projects.find((p) => p.id === id);
    if (project === undefined) throw new NotFoundError("Project", id);
    return project;
  };
  const viewOf = async (id: string, withSystem = true) => {
    const project = projectOf(id);
    return view(project, await settings.read(), await sessions(withSystem), { withSystem, isFresh: true });
  };
  // Only a checkout the project lists and names its manifest gives: never a path nor a command of the request.
  const targetOf = (v: ProjectView, checkout: string | null, names: string[]) => {
    const root = checkout === null ? v.project.root : v.project.checkouts.find((c) => same(c.root, checkout))?.root;
    if (root === undefined) throw new NotFoundError("Checkout", checkout ?? "");
    const rows = names.map((name) => {
      const row = v.rows.find((r) => same(r.root, root) && r.server.name === name && ("usedBy" in r.server) === (checkout === null));
      if (row === undefined) throw new NotFoundError("Server", name);
      return row;
    });
    return { root, rows, checkout: v.project.checkouts.find((c) => same(c.root, root)) };
  };

  // The slot run.mjs would take for the checkout, replayed from its rules: its live run's, else its last one's when free,
  // else the lowest free one (`server` BR-08's forced fixed ports, `servers` FR-09).
  const slotFor = async (root: string, runs: RunRecord[], ports: number[], fixedPorts: boolean) => {
    if (fixedPorts) return 0;
    const mine = runs.filter((r) => same(r.root, root));
    const live = mine.find((r) => r.isLive);
    if (live !== undefined) return live.slot;
    const isFree = async (n: number) => !runs.some((r) => r.slot === n && r.isLive) && (await Promise.all(ports.map((port) => system.answers(port + SLOT_STEP * n)))).every((a) => !a);
    const last = newest(mine, (r) => r.startedAt);
    if (last !== undefined && (await isFree(last.slot))) return last.slot;
    for (let n = 0; n < MAX_SLOTS; n += 1) if (await isFree(n)) return n;
    return 0;
  };

  const assertNotLocked = (rows: Row[]) => {
    for (const r of rows) if ("isDemo" in r.server && r.server.isDemo) throw new ConflictError("server_locked", `${r.server.name} runs its demo: read only`);
  };

  // `server` BR-08, BR-12: refused before anything is stopped, run.mjs refusing it after.
  const assertInstanceFree = (v: ProjectView, checkout: string | null) => {
    if (checkout === null || v.project.instanceTurn === null) return;
    const { sessionId, sessionTitle } = v.project.instanceTurn;
    throw new ConflictError("instance_in_test", sessionTitle ?? sessionId);
  };
  // The keeper leaves a checkout alone while the instance is another's, or its own servers are lent (`server` BR-08, BR-14).
  const isKeptOut = ({ instance }: ProjectView, root: string) => instance !== null && (instance.kind === "session" || instance.isReturning || (instance.root !== null && !same(instance.root, root)));

  // A stopped or killed process's port, awaited free before the start that follows (`server` BR-05, a restart).
  const portFreed = async (port: number) => {
    for (let n = portFreeWait.attempts; n > 0 && (await system.answers(port)); n -= 1) await new Promise((done) => setTimeout(done, portFreeWait.intervalMs));
    return !(await system.answers(port));
  };
  const freePortsOf = async (rows: Row[]) => {
    for (const r of rows) if (r.server.port !== null) await portFreed(r.server.port);
  };

  const setWanted = (keys: string[], isWanted: boolean, extra: (s: ServerSettings) => void = () => undefined) =>
    settings.update((s) => {
      for (const key of keys) {
        const current = s.servers[key] ?? {};
        if (!isWanted && current.isWantedRunning !== true) continue;
        const next: ServerSettings = { ...current, isWantedRunning: isWanted };
        extra(next);
        s.servers[key] = next;
      }
    });

  const start = async (id: string, { checkout, names }: ServerAction, v?: ProjectView) => {
    const current = v ?? (await viewOf(id));
    const target = targetOf(current, checkout, names);
    assertNotLocked(target.rows);
    assertInstanceFree(current, checkout);
    if (checkout !== null && current.manifest !== null) {
      // `server` BR-08.
      if (target.checkout?.heldBy != null) throw new FixedPortsHeldError(target.checkout.heldBy);
      const components = target.rows.flatMap((r) => ("isDemo" in r.server && r.server.state !== "running" && r.server.state !== "starting" && r.server.foreign === null ? [r.server] : []));
      const manifestComponents = (await runner.manifest(target.root)).components;
      const basePorts = components.flatMap((s) => manifestComponents.find((c) => c.name === s.name)?.port ?? []);
      const slot = await slotFor(target.root, current.runs, basePorts, current.manifest.fixedPorts);
      if (current.project.isFixedPortsForced && !current.manifest.fixedPorts && slot !== 0) throw new ConflictError("fixed_ports_slot", `run.mjs would take slot ${String(slot)}, not slot 0: set fixed_ports: true in selo.yaml`);
      for (const port of basePorts.map((b) => b + SLOT_STEP * slot)) {
        if (!(await system.answers(port))) continue;
        const holder = (await system.listeners([port]))[0];
        throw new PortHeldError({ port, program: holder?.name ?? null, pid: holder?.pid ?? null });
      }
    }
    // « Réessayer » (`servers` FR-08) starts afresh.
    const keys = target.rows.map((r) => r.key);
    await settings.update((s) => {
      for (const key of keys) {
        const current = s.servers[key];
        if (current === undefined) continue;
        delete current.givenUpAt;
        delete current.givenUpLine;
        delete current.crashes;
      }
    });
    await runner.start(target.root, names);
    await setWanted(keys, true);
  };

  const stop = async (id: string, { checkout, names, isConfirmed }: ServerAction, v?: ProjectView) => {
    const current = v ?? (await viewOf(id, false));
    const target = targetOf(current, checkout, names);
    assertNotLocked(target.rows);
    // `server` BR-04.
    const ofSession = target.rows.find((r) => r.server.startedBy?.kind === "session" && r.server.startedBy.isSessionOpen && r.server.state !== "stopped" && r.server.state !== "crashed");
    if (ofSession !== undefined && isConfirmed !== true) throw new ConflictError("session_server", `${ofSession.server.name} was started by the open session ${ofSession.server.startedBy?.sessionTitle ?? ofSession.server.startedBy?.sessionId ?? ""}: confirm the stop`);
    await setWanted(target.rows.map((r) => r.key), false);
    await runner.stop(target.root, names);
  };

  // `server` BR-05: only on the person's confirmation, only a process the read found from inside the checkout.
  const takeOver = async (id: string, input: ServerAction) => {
    if (input.isConfirmed !== true) throw new ConflictError("confirmation_needed", "A take-over stops the process: confirm it");
    if (input.checkout === null) throw new NotFoundError("Checkout", "");
    if (input.pids?.length !== input.names.length) throw new ConflictError("confirmation_needed", "A take-over confirms each process's pid");
    const current = await viewOf(id);
    const target = targetOf(current, input.checkout, input.names);
    assertInstanceFree(current, input.checkout);
    // Every row checked before any kill: one refused row stops nothing.
    const kills = target.rows.map((r, i) => {
      const server = r.server as Server;
      if (server.foreign === null || server.port === null) throw new ConflictError("not_foreign", `${server.name} is not « Lancé ailleurs »`);
      if (server.foreign.pid !== input.pids?.[i] || server.foreign.pid === process.pid) throw new ConflictError("pid_changed", `${server.name}'s process is no longer the one confirmed`);
      return { name: server.name, port: server.port, pid: server.foreign.pid, program: server.foreign.program };
    });
    const checkouts = checkoutsOf(projectOf(id));
    // Whatever comes next, the lists look again: a process refused or stopped here is never shown from what was kept.
    keptProcesses.delete(id);
    for (const k of kills) {
      // Read again right before the kill: the process confirmed, still listening, still from this checkout.
      const now = (await system.listeners([k.port])).find((l) => l.port === k.port);
      if (now?.pid !== k.pid || !same(checkoutOfProcess(checkouts, now)?.root ?? "", target.root)) throw new ConflictError("pid_changed", `${k.name}'s process is no longer the one confirmed`);
      await system.killTree(k.pid);
      if (!(await portFreed(k.port))) throw new PortHeldError({ port: k.port, program: k.program, pid: k.pid });
    }
    await start(id, { checkout: input.checkout, names: input.names });
  };

  // `server` BR-14: the listed project of a repository, whose record the plugin wrote.
  const projectAt = (gitDir: string) => {
    const project = projects.list().projects.find((p) => same(gitDirOf(p.root), gitDir));
    if (project === undefined) throw new NotFoundError("Project", gitDir);
    return project;
  };

  let isFirstTick = true;
  // Servers to start again after a reboot, kept out at the first tick by the instance.
  const heldAtStart = new Set<string>();

  return {
    list: async (): Promise<ServersResponse> => {
      const { views } = await readAll(false);
      const crashedCount = views.reduce(
        (sum, v) => sum + v.rows.filter((r) => r.server.state === "crashed" || (r.server.givenUp !== null && r.server.state !== "running" && r.server.state !== "starting")).length,
        0,
      );
      return { projects: views.map((v) => v.project), crashedCount };
    },
    // `apps` FR-01: every listed project's id, and the base checkouts whose manifest was read, in one read.
    bases: async (): Promise<{ projectIds: string[]; bases: BaseCheckoutView[] }> => {
      const { views } = await readAll(false);
      return { projectIds: views.map((v) => v.project.id), bases: views.flatMap(baseViewOf) };
    },
    base: async (id: string): Promise<BaseCheckoutView | null> => baseViewOf(await viewOf(id))[0] ?? null,
    // `base`, given, spares start and stop a second read of the project.
    start: (id: string, input: ServerAction, base?: BaseCheckoutView) => start(id, input, base?.source),
    stop: (id: string, input: ServerAction, base?: BaseCheckoutView) => stop(id, input, base?.source),
    restart: async (id: string, input: ServerAction) => {
      const current = await viewOf(id);
      assertInstanceFree(current, input.checkout);
      await stop(id, input, current);
      // The stopped process may still hold its port a moment: start would refuse it as held.
      await freePortsOf(targetOf(current, input.checkout, input.names).rows);
      await start(id, input);
    },
    takeOver,
    // `server` BR-14, BR-05: the programs on these ports, read now, each a server of one checkout, the lender's when known
    // (`root`): one that is not is named and refused, as Selo Ops' own process.
    // shortcut: a program of another checkout than the lender's is refused too, a loan starting its servers again in one place.
    programsOn: async (gitDir: string, ports: number[], root: string | null): Promise<PlacedProgram[]> => {
      const project = projectAt(gitDir);
      const checkouts = checkoutsOf(project);
      keptProcesses.delete(project.id);
      const listeners = await system.listeners(ports);
      const placed: PlacedProgram[] = [];
      for (const port of ports) {
        const found = listeners.find((l) => l.port === port);
        const checkout = found === undefined || found.pid === process.pid ? undefined : checkoutOfProcess(checkouts, found);
        const lender = root ?? placed[0]?.root ?? checkout?.root;
        const component = checkout === undefined || lender === undefined || !same(checkout.root, lender) ? undefined : (await manifestOf(checkout.root)).manifest?.components.find((c) => c.port === port && c.serve !== null);
        if (found === undefined || checkout === undefined || component === undefined) throw new PortHeldError({ port, program: found?.name ?? null, pid: found?.pid ?? null });
        placed.push({ name: component.name, root: checkout.root, port, pid: found.pid, program: found.name });
      }
      return placed;
    },
    // `server` BR-14: the servers of a loan over, started again where they ran; rejects with the reason.
    startLent: async (gitDir: string, root: string, lent: { name: string; mode: string }[]): Promise<void> => {
      const project = projectAt(gitDir);
      const checkout = checkoutsOf(project).find((c) => same(c.root, root));
      if (checkout === undefined) throw new NotFoundError("Checkout", root);
      const components = (await runner.manifest(checkout.root)).components;
      // The test's servers, just stopped, may hold them a moment.
      for (const { name } of lent) {
        const port = components.find((c) => c.name === name)?.port ?? null;
        if (port !== null) await portFreed(port);
      }
      const namesIn = (isDemo: boolean) => lent.filter((s) => (s.mode === "demo") === isDemo).map((s) => s.name);
      const [dev, demo] = [namesIn(false), namesIn(true)];
      if (dev.length > 0) {
        await runner.start(checkout.root, dev);
        await setWanted(dev.map((name) => serverKey(project.id, checkout.root, name)), true);
      }
      if (demo.length > 0) await runner.start(checkout.root, demo, true);
    },
    log: async (id: string, checkout: string | null, name: string): Promise<ServerLog> => {
      const current = await viewOf(id, false);
      const target = targetOf(current, checkout, [name]);
      const row = target.rows[0];
      if (row === undefined) throw new NotFoundError("Server", name);
      const sessionInfo = await sessions(true);
      let rec: { log?: string | null | undefined; startedAt?: string | null | undefined; exitedAt?: string | null | undefined; exitCode?: number | string | null | undefined; asked?: boolean | null | undefined; startedBy?: RunEntry["startedBy"] } | undefined;
      if (checkout === null) rec = current.serviceRecords.find((r) => r.name === name);
      else {
        const mine = current.runs.filter((r) => same(r.root, target.root));
        rec =
          ((live) => live.find((e) => e.mode === "dev") ?? live[0])(mine.filter((r) => r.isLive).flatMap((r) => r.components.filter((e) => e.name === name))) ??
          newest([...mine.flatMap((r) => r.exited), ...mine.filter((r) => !r.isLive).flatMap((r) => r.components)].filter((e) => e.name === name && e.mode === "dev"), (e) => e.exitedAt ?? e.startedAt);
      }
      const component = checkout === null ? undefined : (await runner.manifest(target.root)).components.find((c) => c.name === name);
      const service = checkout === null ? current.manifest?.services.find((s) => s.name === name) : undefined;
      const events: ServerLog["events"] = [];
      if (rec?.startedAt != null) events.push({ at: rec.startedAt, kind: "start", exitCode: null, startedBy: toStartedBy(rec.startedBy, sessionInfo) });
      if (rec?.exitedAt != null) events.push({ at: rec.exitedAt, kind: rec.asked === true ? "stop" : "crash", exitCode: rec.exitCode ?? null, startedBy: null });
      const log = logUnder(join(current.project.root, ".git"), rec?.log);
      return {
        state: row.server.state,
        command: component?.serve ?? service?.start ?? null,
        folder: join(target.root, component?.path ?? "."),
        port: row.server.port,
        lines: log === null ? [] : tailLog(log),
        events,
      };
    },
    settings: async (id: string): Promise<ProjectServerSettingsResponse> => {
      const current = await viewOf(id, false);
      const s = (await settings.read()).projects[id] ?? {};
      const manifest = current.manifest;
      const declared = new Set([...(manifest?.services.map((x) => x.port) ?? []), ...(s.seen ?? []).flatMap((x) => (x.port === undefined ? [] : [x.port]))]);
      const suggestedServices = (await Promise.all(KNOWN_SERVICES.filter((k) => !declared.has(k.port)).map(async (k) => ((await system.answers(k.port)) ? [k] : [])))).flat();
      return {
        isFixedPortsForced: s.isFixedPortsForced === true,
        isFixedPortsInManifest: manifest?.fixedPorts === true,
        components: (manifest?.components ?? []).filter((c) => c.serve !== null).map((c) => ({ name: c.name, ...((r) => ({ reloads: r.value, isGuess: r.isGuess }))(reloadsOf(c, s.reloads)) })),
        seenServices: s.seen ?? [],
        suggestedServices,
      };
    },
    saveSettings: async (id: string, input: ProjectServerSettingsInput): Promise<void> => {
      const current = await viewOf(id, false);
      if (input.reloads !== undefined && !(current.manifest?.components ?? []).some((c) => c.name === input.reloads?.name)) throw new NotFoundError("Component", input.reloads.name);
      await settings.update((s) => {
        const p = { ...(s.projects[id] ?? {}) };
        if (input.isFixedPortsForced !== undefined) p.isFixedPortsForced = input.isFixedPortsForced;
        if (input.seenServices !== undefined) p.seen = input.seenServices;
        if (input.reloads !== undefined) {
          const reloads = { ...(p.reloads ?? {}) };
          if (input.reloads.value === null) delete reloads[input.reloads.name];
          else reloads[input.reloads.name] = input.reloads.value;
          p.reloads = reloads;
        }
        s.projects[id] = p;
      });
    },
    saveServerSettings: async (id: string, input: ServerSettingsInput): Promise<void> => {
      const current = await viewOf(id, false);
      const { rows } = targetOf(current, input.checkout, [input.name]);
      const key = rows[0]?.key ?? "";
      await settings.update((s) => {
        const next: ServerSettings = { ...(s.servers[key] ?? {}) };
        if (input.isKeepAlive !== undefined) next.isKeepAlive = input.isKeepAlive;
        if (input.isRestartOnChange !== undefined) next.isRestartOnChange = input.isRestartOnChange;
        s.servers[key] = next;
      });
    },
    // `server` BR-06, BR-07: the keeper, run by the server every 2 s, by hand in the tests. Each start is awaited.
    // shortcut: one start or restart holds the next tick (65 s at most); a keeper per server if it bites.
    tick: async (): Promise<void> => {
      const isFirst = isFirstTick;
      const { views, stored } = await readAll(true);
      const at = now();
      for (const v of views) {
        for (const row of v.rows) {
          const setting = stored.servers[row.key];
          if (setting === undefined) continue;
          const { checkout, name } = keyParts(row.key);
          const action: ServerAction = { checkout: checkout === null ? null : row.root, names: [name] };
          const s = row.server;
          if (checkout !== null && isKeptOut(v, row.root)) {
            if (isFirst) heldAtStart.add(row.key);
            continue;
          }
          const isAtStart = isFirst || heldAtStart.delete(row.key);
          // A stop asked always wins, by the person or by a session.
          if (setting.isWantedRunning === true && row.ended === "asked") await setWanted([row.key], false);
          try {
            if (setting.isKeepAlive === true && isAtStart && setting.isWantedRunning === true && row.ended === "lost" && s.startedBy?.kind === "selo-ops") {
              await start(v.project.id, action, v);
              continue;
            }
            if (setting.isKeepAlive === true && s.state === "crashed" && s.exitedAt !== null && setting.givenUpAt === undefined) {
              // One count: each restart attempt within the last 10 minutes, whether its start was refused, failed or crashed later.
              const attempts = (setting.crashes ?? []).filter((c) => at - time(c) < CRASH_WINDOW_MS);
              if (attempts.length >= MAX_FAILURES) {
                const line = s.lastLine;
                await settings.update((all) => {
                  all.servers[row.key] = { ...(all.servers[row.key] ?? {}), crashes: attempts, givenUpAt: new Date(at).toISOString(), givenUpLine: line };
                });
                continue;
              }
              const lastFailure = Math.max(...attempts.map(time), time(s.exitedAt));
              const delay = (KEEP_ALIVE_DELAYS_S[attempts.length] ?? 60) * 1000;
              if (at < lastFailure + delay) continue;
              await settings.update((all) => {
                all.servers[row.key] = { ...(all.servers[row.key] ?? {}), crashes: [...attempts, new Date(at).toISOString()] };
              });
              await runner.start(row.root, [name]);
              await setWanted([row.key], true);
              continue;
            }
            // `server` BR-07: « Relancer sur changement », once no file changed for 3 s; never an open session's (BR-04 asks first).
            if ("changes" in s && s.state === "running" && !s.reloads && setting.isRestartOnChange === true && s.changes !== null && at - time(s.changes.newestAt) >= RESTART_QUIET_MS && s.startedBy?.isSessionOpen !== true) {
              await runner.stop(row.root, [name]);
              await freePortsOf([row]);
              await runner.start(row.root, [name]);
              await setWanted([row.key], true);
            }
          } catch (error) {
            console.warn(`keeper: ${name} of ${v.project.name}:`, error instanceof Error ? error.message : error);
          }
        }
      }
      // Only once a first pass went through: a failed read keeps the reboot restart for the next tick.
      isFirstTick = false;
    },
  };
}

export type ServerService = ReturnType<typeof createServerService>;
