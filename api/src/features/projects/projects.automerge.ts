import type { AppSettingsRepository } from "../settings/settings.repository.js";
import type { ProjectService } from "./projects.service.js";

// `settings` BR-21: « Merge automatique », the ids of the projects it is on for, in Selo Ops' own data; off while never set.
const AUTOMERGE = "automerge";

export async function automergeProjectsOf(appSettings: Pick<AppSettingsRepository, "read">): Promise<string[]> {
  const stored = await appSettings.read(AUTOMERGE);
  return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === "string") : [];
}

// `workbench` FR-66: read and saved beside the base branch of « Réglages du projet », a landing running or not.
export function createAutomergeService({ appSettings, projects }: { appSettings: Pick<AppSettingsRepository, "read" | "write">; projects: Pick<ProjectService, "baseOf"> }) {
  return {
    show: async (projectId: string): Promise<{ isOn: boolean }> => {
      projects.baseOf(projectId);
      return { isOn: (await automergeProjectsOf(appSettings)).includes(projectId) };
    },
    save: async (projectId: string, isOn: boolean): Promise<{ isOn: boolean }> => {
      projects.baseOf(projectId);
      const others = (await automergeProjectsOf(appSettings)).filter((id) => id !== projectId);
      await appSettings.write(AUTOMERGE, isOn ? [...others, projectId] : others);
      return { isOn };
    },
  };
}

export type AutomergeService = ReturnType<typeof createAutomergeService>;
