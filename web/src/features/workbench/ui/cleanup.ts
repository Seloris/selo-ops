import type { components } from "../../../api/schema.d.ts";
import { t, tn } from "../../../shared/lib/i18n/index.ts";

type CleanupResult = components["schemas"]["CleanupResult"];
export type CleanupReason = CleanupResult["failed"][number]["reason"];

// `workbench` FR-59: a size in French units of 1024, one decimal from the gigabyte.
export function sizeText(bytes: number): string {
  const units = ["o", "Ko", "Mo", "Go", "To"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = unit >= 3 ? 1 : 0;
  return `${value.toLocaleString("fr-FR", { maximumFractionDigits: digits, minimumFractionDigits: digits })} ${units[unit] ?? "o"}`;
}

// `workbench` FR-59: the last pass of Selo Ops' own cleanup that removed worktrees (`project` BR-18), null when none.
export const autoCleanupText = (last: components["schemas"]["AutoCleanup"] | null): string | null =>
  last === null ? null : tn("workbench.cleanup.auto", last.removedCount, { size: sizeText(last.freedBytes) });

// `project` BR-56: a finished work waits in either queue while the project has a « File de test ».
export const reasonText = (reason: CleanupReason, isTestQueueOn = false): string => t(reason === "merge_queue" && isTestQueueOn ? "workbench.cleanup.reason.anyQueue" : `workbench.cleanup.reason.${reason}`);

// `workbench` FR-59: « {n} worktree(s) supprimé(s) · {taille} libérés », those not removed named with their reason.
export function cleanupToastOf(result: CleanupResult, isTestQueueOn = false): { title: string; hint: string | undefined } {
  const title = tn("workbench.cleanup.done", result.removed.length, { size: sizeText(result.freedBytes) });
  const hint = result.failed.length === 0 ? undefined : t("workbench.cleanup.notRemoved", { list: result.failed.map((f) => `${f.worktree} (${reasonText(f.reason, isTestQueueOn)})`).join(", ") });
  return { title, hint };
}
