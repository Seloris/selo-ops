import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { devAgentsByProjectOf } from "../sessions/sessions.devagents.js";
import { join, resolve } from "node:path";
import { z } from "zod";
import type { Clock } from "../../shared/clock.js";
import { AppError, BusinessRuleError, ConflictError, NotFoundError } from "../../shared/errors.js";
import type { ProjectService } from "../projects/projects.service.js";
import type { BugMonitor } from "../sessions/sessions.bugmonitor.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import { isBugMonitorOn } from "../sessions/sessions.agents.js";
import type { FolderOpener } from "./bugs.opener.js";
import { BUG_ID_PATTERN, bugFixSessionSchema, bugSchema, type Bug, type BugsResponse, type BugStatus } from "./bugs.schema.js";

interface Entry {
  file: string;
  text: string;
  data: Record<string, unknown>;
  bug: Bug;
}

// `bug-monitor` BR-09: each bug's fix session, in Selo Ops' own data, never in the monitor's file.
const FIX_SESSIONS = "bugFixSessions";
const fixSessionsSchema = z.record(z.string(), bugFixSessionSchema);
// `dev-agent` BR-10: when each bug's fix was sent to the dev agent, until its fix session starts; a hand-off refused 30 min.
const FIXES_SENT = "devAgentFixesSent";
const fixesSentSchema = z.record(z.string(), z.string());
const FIX_SENT_GUARD_MS = 30 * 60_000;

// `bugs` FR-01 to FR-06, `bug-monitor` BR-06 to BR-09: the monitor's bug list, read on each request; a bug sent to the
// monitor, its status set by hand, its fix launched from Selo Ops.
export function createBugService({
  bugsDir,
  root,
  appSettings,
  projects,
  monitor,
  folderOpener,
  clock,
}: {
  bugsDir: string;
  // Selo Ops' own checkout, where every fix runs (`bug-monitor` BR-06).
  root: string;
  appSettings: Pick<AppSettingsRepository, "isBugMonitor" | "isCliLaunch" | "read" | "write">;
  projects: Pick<ProjectService, "projectIdOf">;
  monitor: Pick<BugMonitor, "queueFix">;
  folderOpener: FolderOpener;
  clock: Clock;
}) {
  // A bad file is logged once, not on every 5 s refresh.
  const logged = new Set<string>();
  const skip = (name: string, why: string) => {
    if (logged.has(name)) return;
    logged.add(name);
    console.error(`bug ${name} skipped: ${why}`);
  };

  // A missing folder is an empty list; one that exists but cannot be read is said (`bugs` FR-01).
  const names = (): string[] => {
    try {
      return readdirSync(bugsDir).filter((name) => name.endsWith(".json"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw new AppError(503, "bugs_unreadable", bugsDir);
    }
  };

  // An entry the list shows: valid JSON, of the entry's shape, its id its file's name.
  const entryOf = (name: string): Entry | null => {
    const file = join(bugsDir, name);
    try {
      const text = readFileSync(file, "utf8");
      const data: unknown = JSON.parse(text);
      const parsed = bugSchema.safeParse(data);
      const why = !parsed.success ? "not a bug entry" : `${parsed.data.id}.json` !== name ? "its id is not its file's name" : null;
      if (why !== null || !parsed.success) {
        skip(name, why ?? "not a bug entry");
        return null;
      }
      return { file, text, data: data as Record<string, unknown>, bug: parsed.data };
    } catch (error) {
      skip(name, error instanceof Error ? error.message : String(error));
      return null;
    }
  };

  // Only an id of the folder's listing reaches a path.
  const entryById = (id: string): Entry => {
    const name = `${id}.json`;
    const entry = BUG_ID_PATTERN.test(id) && names().includes(name) ? entryOf(name) : null;
    if (entry === null) throw new NotFoundError("Bug", id);
    return entry;
  };

  // Written whole then renamed: the monitor never reads a half-written entry.
  const write = (file: string, text: string) => {
    const temp = `${file}.${String(process.pid)}.tmp`;
    try {
      writeFileSync(temp, text);
      renameSync(temp, file);
    } catch (error) {
      rmSync(temp, { force: true });
      throw error;
    }
  };

  // `bug-monitor` BR-09: only the status and the date of last change, unknown keys kept as the monitor wrote them.
  const setStatusOf = (entry: Entry, status: BugStatus): Bug => {
    const changes = { status, updatedAt: clock.now().toISOString() };
    write(entry.file, `${JSON.stringify({ ...entry.data, ...changes }, null, 2)}\n`);
    return { ...entry.bug, ...changes };
  };

  const fixSessions = async () => fixSessionsSchema.safeParse(await appSettings.read(FIX_SESSIONS)).data ?? {};
  // A status set by hand, a send or a deletion ends the fix session's tie: the detail never names an older session.
  const dropFixSession = async (id: string) => {
    const { [id]: dropped, ...rest } = await fixSessions();
    if (dropped !== undefined) await appSettings.write(FIX_SESSIONS, rest);
  };
  const fixesSent = async () => fixesSentSchema.safeParse(await appSettings.read(FIXES_SENT)).data ?? {};
  const isGuarded = (sentAt: string) => clock.now().getTime() - Date.parse(sentAt) < FIX_SENT_GUARD_MS;

  return {
    async list(): Promise<BugsResponse> {
      const skippedFiles: string[] = [];
      const entries = names().flatMap((name) => {
        const entry = entryOf(name);
        if (entry === null) skippedFiles.push(name);
        return entry?.bug ?? [];
      });
      const fixes = await fixSessions();
      const bugs = entries.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).map((bug) => ({ ...bug, fixSession: fixes[bug.id] ?? null }));
      const projectId = projects.projectIdOf(root);
      return {
        bugs,
        skippedFiles: skippedFiles.sort(),
        isBugMonitorOn: await isBugMonitorOn(appSettings, projectId),
        isCliLaunchOn: await appSettings.isCliLaunch(),
        seloOpsProject: projectId === null ? null : { id: projectId, folder: root, devAgentId: (await devAgentsByProjectOf(appSettings))[projectId] ?? null },
      };
    },

    // `bugs` FR-06: any of the four, reopening included.
    async setStatus(id: string, status: BugStatus): Promise<Bug> {
      const bug = setStatusOf(entryById(id), status);
      await dropFixSession(id);
      return bug;
    },

    // `bugs` FR-09, `bug-monitor` BR-09: the entry's file and the fix session kept for it, whatever its status.
    async remove(id: string): Promise<void> {
      rmSync(entryById(id).file);
      await dropFixSession(id);
    },

    // `bugs` FR-08: a missing folder is said, never opened (the explorer would show another one).
    async openFolder(): Promise<void> {
      if (!existsSync(bugsDir)) throw new ConflictError("bugs_folder_missing", `${bugsDir} does not exist yet`);
      try {
        // Resolved: a BUGS_DIR written with forward slashes would make Explorer open its default folder instead.
        await folderOpener(resolve(bugsDir));
      } catch (error) {
        throw new AppError(502, "bugs_folder_open_failed", error instanceof Error ? error.message : String(error));
      }
    },

    // `bugs` FR-05: checked before the launch, so that a bug gone or no longer open never starts a session, nor one
    // outside Selo Ops' own project (`bug-monitor` BR-06).
    assertFixable(id: string, projectId: string): void {
      const entry = entryById(id);
      if (entry.bug.status !== "open") throw new ConflictError("bug_not_open", `Bug ${id} is ${entry.bug.status}, not open`);
      if (projects.projectIdOf(root) !== projectId) throw new BusinessRuleError("bug_fix_elsewhere", "A bug's fix runs in Selo Ops' own project");
    },

    // `dev-agent` BR-10: a fix sent to the dev agent, its fix session not started, refused for 30 minutes.
    async assertFixNotSent(id: string): Promise<void> {
      const sentAt = (await fixesSent())[id];
      if (sentAt !== undefined && isGuarded(sentAt)) throw new ConflictError("already_queued", "A fix of this bug was sent to the dev agent and its session has not started yet");
    },

    // The marks past their guard pruned as the new ones are written.
    async markFixesSent(ids: string[]): Promise<void> {
      const at = clock.now().toISOString();
      const kept = Object.fromEntries(Object.entries(await fixesSent()).filter(([, sentAt]) => isGuarded(sentAt)));
      await appSettings.write(FIXES_SENT, { ...kept, ...Object.fromEntries(ids.map((id) => [id, at])) });
    },

    // `bug-monitor` BR-09: once its fix session started, the bug turns « lancé » and that session is kept; a status the
    // person set during the launch stays.
    async fixLaunched(id: string, session: { sessionId: string | null; title: string }): Promise<void> {
      const entry = entryById(id);
      if (entry.bug.status === "open") setStatusOf(entry, "launched");
      const { [id]: sent, ...stillSent } = await fixesSent();
      if (sent !== undefined) await appSettings.write(FIXES_SENT, stillSent);
      if (session.sessionId === null) return;
      const fix = { sessionId: session.sessionId, title: session.title, launchedAt: clock.now().toISOString() };
      await appSettings.write(FIX_SESSIONS, { ...(await fixSessions()), [id]: fix });
    },

    // `researcher` BR-04: a researcher's « Bug » proposal of Selo Ops' own project, written as the monitor writes its
    // entries (`bug-monitor` BR-06), « ouvert », found in the researcher's session.
    add(input: { sessionId: string; project: { name: string; folder: string } | null; title: string; text: string }): Bug {
      const now = clock.now();
      const stamp = now.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
      const taken = new Set(names());
      let n = 1;
      while (taken.has(`${stamp}-${String(n)}.json`)) n += 1;
      const at = now.toISOString();
      const bug: Bug = {
        id: `${stamp}-${String(n)}`,
        status: "open",
        project: input.project,
        sessionId: input.sessionId,
        title: input.title,
        description: input.text,
        evidence: `Proposé par le researcher dans la session ${input.sessionId}.`,
        fixPrompt: `${input.title} : ${input.text}`,
        createdAt: at,
        updatedAt: at,
      };
      mkdirSync(bugsDir, { recursive: true });
      write(join(bugsDir, `${bug.id}.json`), `${JSON.stringify(bug, null, 2)}\n`);
      return bug;
    },

    // `bug-monitor` BR-07: the bug stays open, so that the monitor's hand-off to the dev agent passes `bugs` FR-05's check;
    // it turns « lancé » when its fix session starts (BR-09).
    async send(id: string): Promise<Bug> {
      const isMonitorOn = await isBugMonitorOn(appSettings, projects.projectIdOf(root));
      const isCliLaunchOn = await appSettings.isCliLaunch();
      const entry = entryById(id);
      if (entry.bug.status !== "open") throw new ConflictError("bug_not_open", `Bug ${id} is ${entry.bug.status}, not open`);
      if (!isMonitorOn) throw new BusinessRuleError("bug_monitor_off", "« Moniteur de bugs » is off");
      if (!isCliLaunchOn) throw new BusinessRuleError("cli_launch_off", "« Lancer les sessions en CLI » is off");
      await monitor.queueFix({ bugId: id, file: entry.file });
      return entry.bug;
    },
  };
}

export type BugService = ReturnType<typeof createBugService>;
