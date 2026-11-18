// `app` FR-03: the version the API runs, else the interface's own while the API has not answered;
// the interface's beside it only when it differs, so that a build or a restart left behind shows.
export function shownVersions(running: string | null | undefined, built: string): { version: string; built: string | null } {
  const version = running ?? built;
  return { version, built: version === built ? null : built };
}
