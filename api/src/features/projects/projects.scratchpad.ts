import type { ProjectScratchpadRepository } from "./projects.repository.js";
import type { ProjectScratchpad } from "./projects.schema.js";
import type { ProjectService } from "./projects.service.js";

// `project` BR-42: the « Bloc-notes » of each project Selo Ops lists, never in its repository nor in the vault.
export function createProjectScratchpadService({ projects, scratchpads }: { projects: Pick<ProjectService, "rootOf">; scratchpads: ProjectScratchpadRepository }) {
  return {
    async read(id: string): Promise<ProjectScratchpad> {
      // Throws the 404 of a project not listed.
      projects.rootOf(id);
      return { text: (await scratchpads.find(id)) ?? "" };
    },
    async save(id: string, text: string): Promise<ProjectScratchpad> {
      projects.rootOf(id);
      await scratchpads.save(id, text);
      return { text };
    },
  };
}

export type ProjectScratchpadService = ReturnType<typeof createProjectScratchpadService>;
