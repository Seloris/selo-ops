import { readdirSync, readFileSync } from "node:fs";
import { AppError, ConflictError } from "../../shared/errors.js";
import type { ApiRestarter } from "./builds.restarter.js";
import { BUILD_TARGETS, buildFailureSchema, pendingBuildSchema, type BuiltVersions, type PendingBuild } from "./builds.schema.js";

// An unreadable failure is left out, the row still shows; here and not in the contract, which OpenAPI cannot give a `catch`.
const pendingEntrySchema = pendingBuildSchema.extend({ failure: buildFailureSchema.optional().catch(undefined) });
const VERSION = /^\d+\.\d+$/;
// `app` FR-27: the installer Tauri names `{productName}_{M}.{m}.{p}_{arch}_{lang}.msi`; any other file of `dist/` is ignored.
const INSTALLER = /^Selo Ops_(\d+)\.(\d+)\.\d+_[^/\\]+\.msi$/;

// `app` FR-22, FR-27: `.claude/local/rebuild-state.json`, written by `scripts/rebuild-dist.mjs`: its blocked targets under
// `pending`, the VERSION each target last built under `versions`. No file (the dev servers' tests), a file caught
// half-written or an entry of another shape reads as nothing pending and no version: never an error.
export function createBuildService({ stateFile, distDir, changelogFile, restarter }: { stateFile: string | undefined; distDir?: string | undefined; changelogFile?: string | undefined; restarter?: ApiRestarter | undefined }) {
  const readEntries = (key: "pending" | "versions"): Record<string, unknown> => {
    if (stateFile === undefined) return {};
    try {
      const entries: unknown = (JSON.parse(readFileSync(stateFile, "utf8")) as Record<string, unknown> | null)?.[key];
      return typeof entries === "object" && entries !== null ? (entries as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  };

  const newestInstaller = (): string | null => {
    if (distDir === undefined) return null;
    let files: string[];
    try {
      files = readdirSync(distDir);
    } catch {
      return null;
    }
    // `app` BR-01: each part compared as a number, so that 0.10 comes after 0.9.
    const [newest] = files
      .flatMap((file) => {
        const match = INSTALLER.exec(file);
        return match ? [[Number(match[1]), Number(match[2])] as const] : [];
      })
      .sort(([major, minor], [otherMajor, otherMinor]) => otherMajor - major || otherMinor - minor);
    return newest ? `${String(newest[0])}.${String(newest[1])}` : null;
  };

  return {
    pending(): PendingBuild[] {
      const entries = readEntries("pending");
      return BUILD_TARGETS.flatMap((target) => {
        const parsed = pendingEntrySchema.safeParse({ ...(entries[target] as object | undefined), target });
        return parsed.success ? [parsed.data] : [];
      });
    },

    built(): BuiltVersions {
      const versions = readEntries("versions");
      const versionOf = (target: "api" | "web") => {
        const value = versions[target];
        return typeof value === "string" && VERSION.test(value) ? value : null;
      };
      return { api: versionOf("api"), web: versionOf("web"), installer: newestInstaller() };
    },

    // `app` FR-28: the file as written; absent or unreadable, an empty text.
    changelog(): string {
      if (changelogFile === undefined) return "";
      try {
        return readFileSync(changelogFile, "utf8");
      } catch {
        return "";
      }
    },

    // `app` FR-29: only when the desktop app started this API in « Build » and gave its program.
    async restartApi(): Promise<void> {
      if (restarter === undefined) throw new ConflictError("api_restart_unavailable", "This API was not started by the desktop app in Build mode");
      try {
        await restarter();
      } catch (error) {
        throw new AppError(502, "api_restart_failed", error instanceof Error ? error.message : String(error));
      }
    },
  };
}

export type BuildService = ReturnType<typeof createBuildService>;
