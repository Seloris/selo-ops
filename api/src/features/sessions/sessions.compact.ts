import { z } from "zod";
import type { SettingsFile } from "../settings/settings.file.js";

// `session` BR-52: each model's auto-compact threshold in Claude Code's user settings,
// `{ modelSettings: { "{model}": { autoCompactWindow } } }`; an entry that is not a positive number is left out, and a
// file that is missing or does not read gives none, never an error.

const entrySchema = z.object({ autoCompactWindow: z.number().positive() });

export function autoCompactWindowsOf(file: Pick<SettingsFile, "read">): Map<string, number> {
  let read: ReturnType<SettingsFile["read"]>;
  try {
    read = file.read();
  } catch {
    // unreadable (a folder, no access): no thresholds until the next read
    return new Map();
  }
  const settings = read.state === "ok" ? read.root.modelSettings : undefined;
  if (typeof settings !== "object" || settings === null) return new Map();
  return new Map(
    Object.entries(settings).flatMap(([model, entry]) => {
      const parsed = entrySchema.safeParse(entry);
      return parsed.success ? [[model, parsed.data.autoCompactWindow] as const] : [];
    }),
  );
}
