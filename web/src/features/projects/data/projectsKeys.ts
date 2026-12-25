export const projectsKeys = {
  all: ["projects"] as const,
  list: () => [...projectsKeys.all, "list"] as const,
  // projects FR-28: what a folder of this machine is, outside the list's key.
  folder: (path: string) => [...projectsKeys.all, "folder", path] as const,
  // projects FR-28: the parent folder proposed for a new project (`project` BR-74).
  newProjectParent: () => [...projectsKeys.all, "newProjectParent"] as const,
  // projects FR-45: the adds followed (`project` BR-76); FR-46: their resumes, a mutation's key.
  setups: () => [...projectsKeys.all, "setups"] as const,
  setupResume: ["projects", "setupResume"] as const,
  // projects FR-42: what an add needs on this machine, for its folder (empty: none); null while the window is closed.
  prerequisites: (path: string | null) => [...projectsKeys.allPrerequisites(), path] as const,
  allPrerequisites: () => [...projectsKeys.all, "prerequisites"] as const,
  // projects FR-41: the starts of the projects' update sessions, a mutation's key.
  seloUpdate: ["projects", "seloUpdate"] as const,
  // projects FR-31: the « Réglages du projet » window's manifest, mode and companion files.
  settingsOverview: (projectId: string) => [...projectsKeys.all, "settingsOverview", projectId] as const,
  // sessions-live FR-234: the « Bloc-notes » window's text.
  scratchpad: (projectId: string) => [...projectsKeys.all, "scratchpad", projectId] as const,
  file: (projectId: string, path: string) => [...projectsKeys.all, "file", projectId, path] as const,
  blueprint: (projectId: string, name: string) => [...projectsKeys.all, "blueprint", projectId, name] as const,
  changelog: (projectId: string) => [...projectsKeys.all, "changelog", projectId] as const,
  // Keyed on the file's text, so that the links are read again only when it changes.
  changelogLinks: (projectId: string, text: string) => [...projectsKeys.all, "changelogLinks", projectId, text] as const,
  // `path` empty: the questions on the whole project.
  questions: (projectId: string, path: string) => [...projectsKeys.questionsOf(projectId), path] as const,
  // Every list of the project's questions.
  questionsOf: (projectId: string) => [...projectsKeys.all, "questions", projectId] as const,
};
