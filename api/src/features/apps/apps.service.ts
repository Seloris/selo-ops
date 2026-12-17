import { ConflictError, NotFoundError } from "../../shared/errors.js";
import type { RunManifest } from "../servers/servers.runner.js";
import type { Server, ServerAction } from "../servers/servers.schema.js";
import type { BaseCheckoutView } from "../servers/servers.service.js";
import type { App, AppSettingsInput, AppsResponse, AppStop } from "./apps.schema.js";
import type { AppSettingsStore, StoredAppSettings } from "./apps.settings.js";

interface AppView extends BaseCheckoutView {
  server: Server;
}

const isActive = (s: Server) => s.state === "running" || s.state === "starting";
// `server` BR-10: a demo run, or one « Lancé ailleurs », is never stopped nor started from here.
const isLocked = (s: Server) => s.isDemo || s.foreign !== null;

// The components the named ones need, theirs included, as the manifest's `needs` chains them.
const needsOf = (manifest: RunManifest, names: string[]) => {
  const found = new Set<string>();
  const visit = (name: string) => {
    if (found.has(name)) return;
    found.add(name);
    for (const n of manifest.components.find((c) => c.name === name)?.needs ?? []) visit(n);
  };
  for (const name of names) visit(name);
  return found;
};

// `apps` FR-03: the app, and what it needs that runs and that no other running component of its checkout needs.
const stopSetOf = ({ manifest, base, server }: AppView) => {
  const mine = needsOf(manifest, [server.name]);
  const kept = needsOf(manifest, base.servers.filter((s) => isActive(s) && !mine.has(s.name)).map((s) => s.name));
  return [server, ...base.servers.filter((s) => s.name !== server.name && mine.has(s.name) && !kept.has(s.name) && isActive(s) && !isLocked(s))];
};

// `server` BR-04: the first server of the stop set an open session started.
const stopSessionOf = (view: AppView): App["stopSession"] => {
  const s = stopSetOf(view).find((x) => isActive(x) && x.startedBy?.kind === "session" && x.startedBy.isSessionOpen);
  return s === undefined ? null : { component: s.name, sessionId: s.startedBy?.sessionId ?? null, sessionTitle: s.startedBy?.sessionTitle ?? null };
};

export function createAppService({
  servers,
  settings,
}: {
  servers: {
    bases(): Promise<{ projectIds: string[]; bases: BaseCheckoutView[] }>;
    base(id: string): Promise<BaseCheckoutView | null>;
    start(id: string, input: ServerAction, base?: BaseCheckoutView): Promise<void>;
    stop(id: string, input: ServerAction, base?: BaseCheckoutView): Promise<void>;
  };
  settings: AppSettingsStore;
}) {
  const toApp = (view: AppView, stored: StoredAppSettings): App => {
    const { project, base, server } = view;
    const setting = stored[project.id]?.[server.name];
    return {
      projectId: project.id,
      projectName: project.name,
      component: server.name,
      name: setting?.name ?? null,
      description: setting?.description ?? null,
      isShown: setting?.isShown === true,
      url: server.url,
      state: server.state,
      startedAt: server.startedAt,
      lastLine: server.lastLine,
      isLocked: isLocked(server),
      heldBy: base.heldBy,
      stopSession: stopSessionOf(view),
    };
  };

  // `apps` FR-01: a front with a serve command of each project's base checkout, never of a worktree.
  const appsOf = (b: BaseCheckoutView): AppView[] =>
    b.base.servers.flatMap((server) => (b.manifest.components.find((c) => c.name === server.name)?.kind === "front" ? [{ ...b, server }] : []));

  const read = async () => {
    const { projectIds, bases } = await servers.bases();
    const views = bases.flatMap(appsOf);
    const listed = new Set(projectIds);
    // Only a project whose manifest was read drops its gone apps' settings, a failed read losing nothing; a project gone from the list drops them all.
    const readIds = new Set(bases.map((b) => b.project.id));
    const isGone = (projectId: string, component: string) =>
      !listed.has(projectId) || (readIds.has(projectId) && !views.some((v) => v.project.id === projectId && v.server.name === component));
    let stored = await settings.read();
    if (Object.entries(stored).some(([id, apps]) => !listed.has(id) || Object.keys(apps).some((c) => isGone(id, c))))
      stored = await settings.update((s) => {
        for (const [id, apps] of Object.entries(s)) {
          for (const c of Object.keys(apps)) if (isGone(id, c)) delete apps[c];
          if (!listed.has(id) || (readIds.has(id) && Object.keys(apps).length === 0)) delete s[id];
        }
      });
    return { views, stored };
  };

  // One project read, no clean-up: start, stop and a save act on one app.
  const viewOf = async (projectId: string, component: string): Promise<AppView> => {
    const base = await servers.base(projectId);
    const view = base === null ? undefined : appsOf(base).find((v) => v.server.name === component);
    if (view === undefined) throw new NotFoundError("App", `${projectId}/${component}`);
    return view;
  };
  const assertNotLocked = (server: Server) => {
    if (isLocked(server)) throw new ConflictError("server_locked", `${server.name} ${server.isDemo ? "runs its demo" : "was started elsewhere"}: read only`);
  };

  return {
    list: async (): Promise<AppsResponse> => {
      const { views, stored } = await read();
      return { apps: views.map((v) => toApp(v, stored)) };
    },
    // `apps` FR-03: the app and the components it needs that do not run yet, by the servers' own start (`server` BR-02).
    start: async (projectId: string, component: string): Promise<void> => {
      const view = await viewOf(projectId, component);
      assertNotLocked(view.server);
      const needs = needsOf(view.manifest, [component]);
      const names = [component, ...view.base.servers.filter((s) => s.name !== component && needs.has(s.name) && !isActive(s)).map((s) => s.name)];
      await servers.start(projectId, { checkout: view.base.root, names }, view);
    },
    // The servers' stop asks first for an open session's server (`server` BR-04).
    stop: async (projectId: string, component: string, { isConfirmed }: AppStop): Promise<void> => {
      const view = await viewOf(projectId, component);
      assertNotLocked(view.server);
      await servers.stop(projectId, { checkout: view.base.root, names: stopSetOf(view).map((s) => s.name), ...(isConfirmed === undefined ? {} : { isConfirmed }) }, view);
    },
    saveSettings: async (projectId: string, component: string, input: AppSettingsInput): Promise<App> => {
      const view = await viewOf(projectId, component);
      const stored = await settings.update((s) => {
        const next = { ...(s[projectId]?.[component] ?? {}) };
        if (input.isShown !== undefined) next.isShown = input.isShown;
        for (const field of ["name", "description"] as const) {
          const value = input[field];
          if (value === undefined) continue;
          if (value === "") delete next[field];
          else next[field] = value;
        }
        s[projectId] = { ...(s[projectId] ?? {}), [component]: next };
      });
      return toApp(view, stored);
    },
  };
}

export type AppService = ReturnType<typeof createAppService>;
