export const sessionsKeys = {
  all: ["sessions"] as const,
  list: () => [...sessionsKeys.all, "list"] as const,
  // `session` BR-64: under the list's key, so that what refreshes the list refreshes them too.
  olderArchived: () => [...sessionsKeys.list(), "olderArchived"] as const,
  session: (id: string) => [...sessionsKeys.list(), "session", id] as const,
  // sessions-live FR-212: under the list's key, so that a settled proposal refreshes both.
  reflection: (id: string) => [...sessionsKeys.list(), "reflection", id] as const,
  // sessions-live FR-161: a session named in a conversation and not in the list, read once, outside the list's key.
  lookup: (id: string) => [...sessionsKeys.all, "lookup", id] as const,
  // sessions-live FR-118: the projects' logos, the same on every device.
  logos: () => [...sessionsKeys.all, "logos"] as const,
  usage: () => [...sessionsKeys.all, "usage"] as const,
  trails: (id: string, latestRun: string) => [...sessionsKeys.all, "trails", id, latestRun] as const,
  files: (id: string) => [...sessionsKeys.all, "files", id] as const,
  diff: (id: string, file: string) => [...sessionsKeys.all, "diff", id, file] as const,
  screen: (id: string) => [...sessionsKeys.all, "screen", id] as const,
  conversation: (id: string) => [...sessionsKeys.all, "conversation", id] as const,
  queue: (id: string) => [...sessionsKeys.all, "queue", id] as const,
  conversationPage: (id: string, before: number) => [...sessionsKeys.all, "conversation", id, "before", before] as const,
};
