import { readFileSync } from "node:fs";
import { BUILD_TARGETS, pendingBuildSchema, type PendingBuild } from "./builds.schema.js";

// `app` FR-22: `.claude/local/rebuild-state.json`, written by `scripts/rebuild-dist.mjs`, its blocked targets under `pending`.
// No file (the demo), a file caught half-written or an entry of another shape reads as nothing pending: never an error.
export function createBuildService({ stateFile }: { stateFile: string | undefined }) {
  const readPending = (): Record<string, unknown> => {
    if (stateFile === undefined) return {};
    try {
      const pending: unknown = (JSON.parse(readFileSync(stateFile, "utf8")) as { pending?: unknown } | null)?.pending;
      return typeof pending === "object" && pending !== null ? (pending as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  };

  return {
    pending(): PendingBuild[] {
      const entries = readPending();
      return BUILD_TARGETS.flatMap((target) => {
        const parsed = pendingBuildSchema.safeParse({ ...(entries[target] as object | undefined), target });
        return parsed.success ? [parsed.data] : [];
      });
    },
  };
}

export type BuildService = ReturnType<typeof createBuildService>;
