import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { AppError, BusinessRuleError } from "../../shared/errors.js";
import { pluginOf } from "../servers/servers.runner.js";

const run = promisify(execFile);
const SCAN_TIMEOUT_MS = 30_000;

// `project` BR-31: a selo project already in the mode chosen is listed by the installed selo-feed's own scan, which writes
// its project file into the export Selo Ops reads.
export interface ProjectScanner {
  scan(folder: string): Promise<void>;
}

export function createProjectScanner({ pluginsFile, opsDir }: { pluginsFile: string; opsDir: string }): ProjectScanner {
  return {
    scan: async (folder) => {
      const plugin = pluginOf(pluginsFile, folder, "selo-feed");
      if (plugin === null) throw new BusinessRuleError("selo_feed_missing", "selo-feed is not installed: Selo Ops cannot list the project");
      try {
        // Into the export this API reads, whatever the environment says.
        await run(process.execPath, [join(plugin.path, "scripts", "ops.mjs"), "scan", folder], { cwd: folder, env: { ...process.env, SELO_OPS_DIR: opsDir }, windowsHide: true, timeout: SCAN_TIMEOUT_MS });
      } catch (error) {
        throw new AppError(502, "rescan_failed", error instanceof Error ? error.message : String(error));
      }
    },
  };
}
