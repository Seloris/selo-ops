export const projectsKeys = {
  all: ["projects"] as const,
  list: () => [...projectsKeys.all, "list"] as const,
  file: (projectId: string, path: string) => [...projectsKeys.all, "file", projectId, path] as const,
  changelog: (projectId: string) => [...projectsKeys.all, "changelog", projectId] as const,
  // Keyed on the file's text, so that the links are read again only when it changes.
  changelogLinks: (projectId: string, text: string) => [...projectsKeys.all, "changelogLinks", projectId, text] as const,
  // `path` empty: the questions on the whole project.
  questions: (projectId: string, path: string) => [...projectsKeys.questionsOf(projectId), path] as const,
  // Every list of the project's questions.
  questionsOf: (projectId: string) => [...projectsKeys.all, "questions", projectId] as const,
};
