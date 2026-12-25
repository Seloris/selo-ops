import type { components } from "../../../api/schema.d.ts";
import { dayTime } from "../../../shared/lib/dayTime.ts";
import { formatAge } from "../../../shared/lib/formatAge.ts";
import { t, tn } from "../../../shared/lib/i18n/index.ts";
import { orderedBy } from "../../sessions/ui/projectOrder.ts";

export type ServersProject = components["schemas"]["ServersProject"];
export type ServerCheckout = components["schemas"]["ServerCheckout"];
export type Server = components["schemas"]["Server"];
export type ProjectService = components["schemas"]["ProjectService"];
export type ServerLike = Server | ProjectService;

const AGE_UNITS = () => ({ s: t("app.age.s"), min: t("app.age.min"), h: t("app.age.h"), d: t("app.age.d") });
export const ageText = (ms: number) => formatAge(ms, AGE_UNITS());

const isComponent = (s: ServerLike): s is Server => "foreign" in s;
export const isForeign = (s: ServerLike) => isComponent(s) && s.foreign !== null;
export const isActive = (s: ServerLike) => s.state === "running" || s.state === "starting";
// `app` FR-03: what the tab counts, as the API's crashedCount: a crash, or a « Garder lancé » given up.
export const isCrashed = (s: ServerLike) => s.state === "crashed" || (s.givenUp !== null && !isActive(s));
// `server` BR-10: a demo run, read only.
export const isLocked = (s: ServerLike) => isComponent(s) && s.isDemo;

// One row's identity, for the action under way (`servers` FR-04): its checkout's folder (null for a service) and its name.
export const rowKey = (checkout: string | null, name: string) => `${checkout ?? ""}\n${name}`;

const SUMMARY = ["running", "starting", "crashed", "terminal", "sessions", "keptAlive", "services"] as const;
export type SummaryKind = (typeof SUMMARY)[number];

// `servers` FR-01, FR-02: the counts of one project or of all, a zero left out.
export function summaryOf(projects: ServersProject[]): { kind: SummaryKind; count: number }[] {
  const counts: Record<SummaryKind, number> = { running: 0, starting: 0, crashed: 0, terminal: 0, sessions: 0, keptAlive: 0, services: 0 };
  for (const p of projects) {
    const all: ServerLike[] = [...p.checkouts.flatMap((c) => c.servers), ...p.services];
    for (const s of all) {
      if (s.state === "running") counts.running += 1;
      else if (s.state === "starting") counts.starting += 1;
      if (isCrashed(s)) counts.crashed += 1;
      // One rule: the launcher of every live server (a server « Lancé ailleurs » reads « par Terminal »).
      if (isActive(s) && s.startedBy?.kind === "terminal") counts.terminal += 1;
      if (isActive(s) && s.startedBy?.kind === "session") counts.sessions += 1;
      if (s.isKeepAlive) counts.keptAlive += 1;
    }
    counts.services += p.services.length + p.seenServices.length;
  }
  return SUMMARY.flatMap((kind) => (counts[kind] === 0 ? [] : [{ kind, count: counts[kind] }]));
}

export const summaryText = (kind: SummaryKind, count: number) => tn(`servers.summary.${kind}`, count);

// `servers` FR-02: a project block's counts and checkouts; `sessions-live` FR-179: the « Serveur » window's subtitle.
export function projectSummaryText(p: ServersProject): string {
  const counts = summaryOf([p]).map((c) => summaryText(c.kind, c.count));
  return [counts.length > 0 ? counts.join(" · ") : t("servers.project.nothingRunning"), tn("servers.project.checkouts", p.checkouts.length)].join(" · ");
}

// `sessions-live` FR-179: one dot for a project's servers and services, a crash first, then a start, then a run.
export function projectToneOf(p: ServersProject): "crash" | "start" | "run" | "stop" {
  const all: ServerLike[] = [...p.checkouts.flatMap((c) => c.servers), ...p.services];
  return all.some(isCrashed) ? "crash" : all.some((s) => s.state === "starting") ? "start" : all.some((s) => s.state === "running") ? "run" : "stop";
}

// `servers` FR-16: each project with its id in Sessions live's « Projets » (the project of the same name there, else its
// own), its running servers and whether it is checked, in the order set there.
export interface FilterItem {
  project: ServersProject;
  id: string;
  running: number;
  isShown: boolean;
}
export function projectFilterOf(projects: ServersProject[], sessionProjects: readonly { id: string; name: string }[], hidden: readonly string[], order: readonly string[]): FilterItem[] {
  const items = projects.map((project) => {
    const id = sessionProjects.find((s) => s.name === project.name)?.id ?? project.id;
    return { project, id, running: summaryOf([project]).find((c) => c.kind === "running")?.count ?? 0, isShown: !hidden.includes(id) };
  });
  return orderedBy(items, (i) => i.id, order);
}

// `servers` FR-01: the projects and components « Lancé ailleurs », for the banner.
export function foreignOf(projects: ServersProject[]): { project: string; components: string[] }[] {
  return projects.flatMap((p) => {
    const components = [...new Set(p.checkouts.flatMap((c) => c.servers.filter(isForeign).map((s) => s.name)))];
    return components.length === 0 ? [] : [{ project: p.name, components }];
  });
}

export type Tone = "run" | "start" | "stop" | "crash" | "else";
export const toneOf = (s: ServerLike): Tone => (isForeign(s) ? "else" : s.state === "running" ? "run" : s.state === "starting" ? "start" : s.state === "crashed" ? "crash" : "stop");

// `servers` FR-03, FR-07: its state, « Planté · code {n} » once crashed.
export function stateText(s: ServerLike): string {
  if (isForeign(s)) return t("servers.state.foreign");
  if (s.state === "crashed") return s.exitCode === null ? t("servers.state.crashed") : t("servers.state.crashedCode", { code: String(s.exitCode) });
  return t(`servers.state.${s.state}`);
}

// `servers` FR-03: « depuis {durée} » while it runs, « à {heure} » once ended, nothing when unknown.
export function sinceText(s: ServerLike, now: number): string {
  if (isActive(s)) return s.startedAt === null ? "" : t("servers.since.running", { age: ageText(now - Date.parse(s.startedAt)) });
  const at = s.exitedAt ?? s.startedAt;
  if (at === null) return "";
  const { day, time, isToday } = dayTime(at, now);
  return isToday ? t("servers.since.at", { time }) : t("servers.since.atDay", { day, time });
}

export type Launcher = { kind: "selo-ops" | "terminal" | "demo" } | { kind: "session"; sessionId: string | null; title: string; isLinkable: boolean };

// `servers` FR-03, FR-08: who launched it; a demo run reads « démo ».
export function launcherOf(s: ServerLike): Launcher | null {
  if (isLocked(s)) return { kind: "demo" };
  const by = s.startedBy;
  if (by === null) return null;
  if (by.kind !== "session") return { kind: by.kind };
  return { kind: "session", sessionId: by.sessionId, title: by.sessionTitle ?? by.sessionId ?? "", isLinkable: by.isSessionLinkable };
}

// `servers` FR-08: a « Garder lancé » given up.
export const givenUpText = (g: NonNullable<ServerLike["givenUp"]>) => t("servers.givenUp.text", { failures: g.failures, duration: ageText(g.durationMs) });

// `servers` FR-02: a project's table, one column per component of its checkouts, the base's order first.
export const columnsOf = (p: ServersProject) => [...new Set(p.checkouts.flatMap((c) => c.servers.map((s) => s.name)))];

// `servers` FR-02, FR-18: a checkout runs, starts or crashed.
export const isActiveCheckout = (c: ServerCheckout) => c.servers.some((s) => isActive(s) || isCrashed(s));

// `servers` FR-18: the base first, then the active worktrees (and those seen active since the page opened: back in the fold
// only on reload), then the idle ones, each group in the API's order.
export function checkoutGroupsOf(checkouts: ServerCheckout[], seenActive: ReadonlySet<string>) {
  const worktrees = checkouts.filter((c) => !c.isBase);
  const isUp = (c: ServerCheckout) => isActiveCheckout(c) || seenActive.has(c.root);
  return { base: checkouts.find((c) => c.isBase), active: worktrees.filter(isUp), idle: worktrees.filter((c) => !isUp(c)) };
}

// `servers` FR-13: no selo.yaml, or no server, service nor reserved port in any checkout; an unreadable one keeps its block.
export const isNothingToRun = (p: ServersProject) =>
  p.manifest === "missing" ||
  (p.manifest === "ok" && p.services.length + p.seenServices.length === 0 && p.checkouts.every((c) => c.servers.length === 0 && c.desktopPorts.length === 0 && c.error === null));

// `servers` FR-02: what a compact row's cell reads after the port.
export function cellText(s: ServerLike, now: number): string {
  if (isForeign(s)) return t("servers.by.terminal");
  if (isLocked(s)) return t("servers.by.demo");
  if (s.state === "running") return s.startedAt === null ? "" : ageText(now - Date.parse(s.startedAt));
  if (s.state === "starting") return t("servers.state.starting");
  return isCrashed(s) ? t("servers.cell.crashed") : "";
}

// `servers` FR-19: each checkout's rows opened or folded by the person, by its folder.
export const parseOpenRows = (value: unknown): Record<string, boolean> =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).filter((e): e is [string, boolean] => typeof e[1] === "boolean")) : {};

// `servers` FR-02: the checkout's name.
export const checkoutKind = (c: ServerCheckout) => (c.isBase ? t("servers.checkout.base") : t("servers.checkout.worktree", { name: c.worktree ?? "" }));

// `servers` FR-06: a stop asks first when one of the servers belongs to a session still open.
export const openSessionOf = (servers: ServerLike[]) =>
  servers.find((s) => isActive(s) && s.startedBy?.kind === "session" && s.startedBy.isSessionOpen)?.startedBy ?? null;

// `servers` FR-08, `server` BR-08, BR-12: why a fixed-ports checkout starts nothing: a session's browser test has the
// instance, another checkout's servers hold the ports, or a branch under test does with its app stopped.
export const instanceTurnText = (session: string | null) => t("servers.checkout.instanceTurn", { session: session ?? t("servers.checkout.aSession") });
export const heldText = ({ branch, components }: NonNullable<ServerCheckout["heldBy"]>) =>
  components.length === 0 ? t("servers.checkout.heldStopped", { branch: branch ?? "—" }) : t("servers.checkout.heldBy", { branch: branch ?? "—", components: components.join(", ") });
export const startBlockOf = (p: Pick<ServersProject, "instanceTurn">, c: Pick<ServerCheckout, "heldBy">): string | null =>
  p.instanceTurn !== null ? instanceTurnText(p.instanceTurn.sessionTitle) : c.heldBy === null ? null : heldText(c.heldBy);

type LogEvent = components["schemas"]["ServerLog"]["events"][number];
const eventText = (e: LogEvent) => {
  const time = new Date(e.at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  if (e.kind === "crash") return t("servers.log.crashed", { time, code: String(e.exitCode ?? "?") });
  if (e.kind === "stop") return t("servers.log.stopped", { time });
  const by = e.startedBy;
  const name = by === null ? null : by.kind === "session" ? t("servers.by.session", { title: by.sessionTitle ?? by.sessionId ?? "" }) : t(`servers.by.${by.kind}`);
  return name === null ? t("servers.log.started", { time }) : t("servers.log.startedBy", { time, name });
};

// `servers` FR-11: the log's lines between Selo Ops' own, which carry no place among them: the events up to the last start
// before the lines, the later ones after.
export function logRows(log: { lines: string[]; events: LogEvent[] }): { kind: "line" | "event"; text: string }[] {
  const events = [...log.events].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const lastStart = events.map((e) => e.kind).lastIndexOf("start");
  const toRow = (e: LogEvent) => ({ kind: "event" as const, text: eventText(e) });
  return [...events.slice(0, lastStart + 1).map(toRow), ...log.lines.map((text) => ({ kind: "line" as const, text })), ...events.slice(lastStart + 1).map(toRow)];
}

// `servers` FR-03: a URL shown without its scheme, its port in view.
export const hostOf = (url: string) => url.replace(/^https?:\/\//, "").replace(/\/$/, "");
