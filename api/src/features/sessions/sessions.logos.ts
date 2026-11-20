import type { AppSettingsRepository } from "../settings/settings.repository.js";
import { projectLogoSchema, type ProjectLogos } from "./sessions.schema.js";

// sessions-live FR-118, FR-119: the logos the person customised, in Selo Ops' own data (`settings` BR-05), by the
// sessions list's project id; absent: the page draws the default logo from the name.

const STATE = "projectLogos";

export interface ProjectLogoService {
  list(): Promise<ProjectLogos>;
  // Null removes the project's logo; returns every logo.
  save(projectId: string, logo: ProjectLogos[string] | null): Promise<ProjectLogos>;
}

export function createProjectLogoService({ appSettings }: { appSettings: Pick<AppSettingsRepository, "read" | "write"> }): ProjectLogoService {
  // Each entry on its own, so that one bad entry never drops the others at the next save.
  const entries = async () => {
    const stored = await appSettings.read(STATE);
    const all = typeof stored === "object" && stored !== null ? Object.entries(stored) : [];
    return all.flatMap(([id, value]) => {
      const logo = projectLogoSchema.safeParse(value);
      return logo.success ? [[id, logo.data] as const] : [];
    });
  };
  return {
    list: async () => Object.fromEntries(await entries()),
    save: async (projectId, logo) => {
      // fromEntries defines own keys: an id such as `__proto__` stays a plain entry.
      const others = (await entries()).filter(([id]) => id !== projectId);
      const logos: ProjectLogos = Object.fromEntries(logo === null ? others : [...others, [projectId, logo] as const]);
      await appSettings.write(STATE, logos);
      return logos;
    },
  };
}
