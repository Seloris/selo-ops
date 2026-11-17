import { readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Clock } from "../../shared/clock.js";
import { BusinessRuleError, ConflictError, NotFoundError } from "../../shared/errors.js";
import type { BugMonitor } from "../sessions/sessions.bugmonitor.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import { BUG_ID_PATTERN, bugSchema, type Bug, type BugsResponse } from "./bugs.schema.js";

interface Entry {
  file: string;
  text: string;
  data: Record<string, unknown>;
  bug: Bug;
}

// `bugs` FR-01, FR-03, `bug-monitor` BR-06, BR-07: the monitor's bug list, read on each request, and a bug sent to it.
export function createBugService({ bugsDir, appSettings, monitor, clock }: { bugsDir: string; appSettings: Pick<AppSettingsRepository, "isBugMonitor" | "isCliLaunch">; monitor: Pick<BugMonitor, "queueFix">; clock: Clock }) {
  // A bad file is logged once, not on every 5 s refresh.
  const logged = new Set<string>();
  const skip = (name: string, why: string) => {
    if (logged.has(name)) return;
    logged.add(name);
    console.error(`bug ${name} skipped: ${why}`);
  };

  const names = (): string[] => {
    try {
      return readdirSync(bugsDir).filter((name) => name.endsWith(".json"));
    } catch {
      return [];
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

  return {
    async list(): Promise<BugsResponse> {
      const bugs = names()
        .flatMap((name) => entryOf(name)?.bug ?? [])
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
      return { bugs, isBugMonitorOn: await appSettings.isBugMonitor(), isCliLaunchOn: await appSettings.isCliLaunch() };
    },

    async send(id: string): Promise<Bug> {
      const isBugMonitorOn = await appSettings.isBugMonitor();
      const isCliLaunchOn = await appSettings.isCliLaunch();
      // From the read to the write, nothing awaited: two sends of one bug never both see it open.
      const name = `${id}.json`;
      const entry = BUG_ID_PATTERN.test(id) && names().includes(name) ? entryOf(name) : null;
      if (entry === null) throw new NotFoundError("Bug", id);
      if (entry.bug.status !== "open") throw new ConflictError("bug_not_open", `Bug ${id} is ${entry.bug.status}, not open`);
      if (entry.bug.project === null) throw new BusinessRuleError("bug_no_project", `Bug ${id} belongs to no project`);
      if (!isBugMonitorOn) throw new BusinessRuleError("bug_monitor_off", "« Moniteur de bugs » is off");
      if (!isCliLaunchOn) throw new BusinessRuleError("cli_launch_off", "« Lancer les sessions en CLI » is off");
      const changes = { status: "launched" as const, updatedAt: clock.now().toISOString() };
      // Unknown keys kept as the monitor wrote them.
      write(entry.file, `${JSON.stringify({ ...entry.data, ...changes }, null, 2)}\n`);
      try {
        await monitor.queueFix({ bugId: id, file: entry.file });
      } catch (error) {
        // The queue's failure is the one answered; a failed restore is logged, the bug then reading « lancé ».
        try {
          write(entry.file, entry.text);
        } catch (restoreError) {
          console.error(`bug ${id} not restored:`, restoreError instanceof Error ? restoreError.message : restoreError);
        }
        throw error;
      }
      return { ...entry.bug, ...changes };
    },
  };
}

export type BugService = ReturnType<typeof createBugService>;
