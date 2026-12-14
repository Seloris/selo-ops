import type { AppSettingsRepository } from "../settings/settings.repository.js";

// `settings` BR-28: the former « Merge automatique », the ids of the projects it was on for, in Selo Ops' own data; read
// as « Merge : Seul quand rien n'attend » until the project's first save clears it.
const AUTOMERGE = "automerge";

export async function automergeProjectsOf(appSettings: Pick<AppSettingsRepository, "read">): Promise<string[]> {
  const stored = await appSettings.read(AUTOMERGE);
  return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === "string") : [];
}

export async function clearAutomerge(appSettings: Pick<AppSettingsRepository, "read" | "write">, projectId: string): Promise<void> {
  await appSettings.write(AUTOMERGE, (await automergeProjectsOf(appSettings)).filter((id) => id !== projectId));
}
