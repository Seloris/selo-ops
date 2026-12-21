export const settingsKeys = {
  all: ["settings"] as const,
  // One entry per opening of the window: each opening reads the file again, never an earlier read.
  read: (opening: number) => [...settingsKeys.all, opening] as const,
  // Apart from the window's reads, which a save removes: the sessions page keeps this one.
  cliLaunch: ["cli-launch"] as const,
  // app FR-05, sessions-live FR-42: the notify choice, the same on every device.
  notify: ["notify"] as const,
  // `settings` BR-08: a project's own flow settings, with what they inherit, the effective ones and the « Revue » choice.
  projects: ["project-settings"] as const,
  project: (projectId: string) => [...settingsKeys.projects, projectId] as const,
  // app FR-16: the VAPID public key a device subscribes with.
  pushKey: ["push-key"] as const,
  // app FR-44: the selo plugins' versions, shared by « Réglages », the projects and Sessions live.
  pluginVersions: ["plugin-versions"] as const,
};
