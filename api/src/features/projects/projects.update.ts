import { z } from "zod";
import { ConflictError } from "../../shared/errors.js";
import { isRunningSession, type LaunchService } from "../launches/launches.service.js";
import type { LaunchedSession } from "../launches/launches.schema.js";
import { compareVersion, type PluginVersionService, SELO_FLOW } from "../plugin-versions/plugin-versions.service.js";
import type { Session, SessionsResponse } from "../sessions/sessions.schema.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import type { SeloUpdate } from "./projects.schema.js";
import type { ProjectService } from "./projects.service.js";

const UPDATE_COMMAND = "/selo-flow:setup update";
// The request the session carries in its name: « {dossier} · mise à jour selo ».
const UPDATE_TITLE = "mise à jour selo";

const KEY = "seloUpdateSessions";
// Project id → its last update session.
const storedSchema = z.record(z.string(), z.string());

// `project` BR-44: each project's last update session, kept in `app_settings`.
export function createSeloUpdateStore(appSettings: Pick<AppSettingsRepository, "read" | "write">) {
  const read = async () => storedSchema.safeParse(await appSettings.read(KEY)).data ?? {};
  let queue: Promise<unknown> = Promise.resolve();
  return {
    // One write at a time: two projects updated at once never lose each other's session.
    save: (projectId: string, sessionId: string): Promise<void> => {
      const next = queue.then(async () => appSettings.write(KEY, { ...(await read()), [projectId]: sessionId }));
      queue = next.catch(() => undefined);
      return next;
    },
    // The projects whose update session is still open, by project id.
    async open(sessions: Session[]): Promise<Map<string, string>> {
      const running = new Set(sessions.filter(isRunningSession).map((s) => s.id));
      return new Map(Object.entries(await read()).filter(([, sessionId]) => running.has(sessionId)));
    },
  };
}

export type SeloUpdateStore = ReturnType<typeof createSeloUpdateStore>;

// `project` BR-44: a project « En retard » brought to the installed selo-flow by one session of its main checkout.
export function createSeloUpdateService({
  projects,
  sessions,
  launches,
  pluginVersions,
  installedFor,
  isLandingRunning,
  updates,
}: {
  projects: Pick<ProjectService, "rootOf">;
  sessions: { list(): Promise<SessionsResponse> };
  launches: Pick<LaunchService, "assertSetupLaunchable" | "launchSetup">;
  pluginVersions: Pick<PluginVersionService, "read">;
  // The selo-flow version a session of that checkout loads, null when none is installed.
  installedFor: (root: string) => string | null;
  // `session` BR-49: a landing session of the project running or starting.
  isLandingRunning: (projectId: string) => Promise<boolean>;
  updates: SeloUpdateStore;
}) {
  const starting = new Set<string>();

  async function start(projectId: string, root: string, { isAutoMode, isQuotaOverride = false }: SeloUpdate): Promise<LaunchedSession> {
    // Before the version: a session that wrote the new one still waits for the person's yes on its commit.
    if ((await updates.open((await sessions.list()).sessions)).has(projectId)) throw new ConflictError("update_running", "An update session of this project is still open");
    const { plugins } = await pluginVersions.read();
    const behind = plugins.find((p) => p.name === SELO_FLOW)?.projects?.behind.find((p) => p.id === projectId);
    if (behind === undefined) throw new ConflictError("not_behind", "The project's selo version is not behind the developed one");
    const installed = installedFor(root);
    if (compareVersion(behind.version, installed) !== "behind") throw new ConflictError("plugin_not_newer", `The installed selo-flow (${installed ?? "none"}) is not newer than the project's ${behind.version}`);
    await launches.assertSetupLaunchable(isQuotaOverride);
    // Last: the quota's read may take seconds, a landing starting meanwhile.
    if (await isLandingRunning(projectId)) throw new ConflictError("landing_running", "A landing session of this project is running");
    // Checked just above: the launch asks the quota no second time.
    const session = await launches.launchSetup(root, { command: UPDATE_COMMAND, title: UPDATE_TITLE, isAutoMode, isQuotaOverride: true });
    // The session started whatever the record does.
    if (session.sessionId !== null) {
      try {
        await updates.save(projectId, session.sessionId);
      } catch (error) {
        console.error("update session not recorded:", error instanceof Error ? error.message : error);
      }
    }
    return session;
  }

  return {
    async update(projectId: string, input: SeloUpdate): Promise<LaunchedSession> {
      const root = projects.rootOf(projectId);
      if (starting.has(projectId)) throw new ConflictError("update_running", "An update session of this project is starting");
      starting.add(projectId);
      try {
        return await start(projectId, root, input);
      } finally {
        starting.delete(projectId);
      }
    },
  };
}

export type SeloUpdateService = ReturnType<typeof createSeloUpdateService>;
