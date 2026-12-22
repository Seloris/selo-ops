import type { ProjectsResponse } from "../projects/projects.schema.js";
import type { InstalledPluginReader } from "../sessions/sessions.plugins.js";
import type { Session, SessionsResponse } from "../sessions/sessions.schema.js";
import type { PluginReference, PluginSession, PluginVersion, PluginVersions, VersionState } from "./plugin-versions.schema.js";
import type { DevelopedPlugin, ReferenceReader } from "./plugin-versions.reference.js";

export const SELO_FLOW = "selo-flow";
// A launch the export has not seen yet loaded nothing it recorded (`session` BR-35).
const LAUNCH_STATES = new Set(["starting", "start-blocked"]);

const numbersOf = (version: string | null) => {
  const m = version === null ? null : /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
};

// `project` BR-39: a patch behind is « En retard » too.
export function compareVersion(version: string | null, developed: string | null): VersionState {
  const a = numbersOf(version);
  const b = numbersOf(developed);
  if (a === null || b === null) return "unknown";
  for (let i = 0; i < 3; i += 1) {
    if (a[i]! < b[i]!) return "behind";
    if (a[i]! > b[i]!) return "newer";
  }
  return "upToDate";
}

export function createPluginVersionService({
  projects,
  sessions,
  installed,
  reference,
  openUpdates,
}: {
  projects: { list(): ProjectsResponse };
  sessions: { list(): Promise<SessionsResponse> };
  installed: InstalledPluginReader;
  reference: ReferenceReader;
  // `project` BR-44: each project's update session still open, by project id.
  openUpdates: (sessions: Session[]) => Promise<Map<string, string>>;
}) {
  return {
    async read(): Promise<PluginVersions> {
      const { projects: all } = projects.list();
      let ref: PluginReference | null = null;
      let developed: DevelopedPlugin[] = [];
      for (const p of all) {
        const plugins = reference.read(p.root);
        if (plugins === null) continue;
        ref = { projectId: p.id, name: p.name, root: p.root, branch: p.branch };
        developed = plugins;
        break;
      }
      const installedOf = new Map<string, string[]>(installed.read().map((i) => [i.name, i.versions]));
      // With no reference, the selo plugins Claude Code lists stand for the marketplace's.
      const rows = ref === null ? [...installedOf.keys()].map((name) => ({ name, version: null })) : developed;
      const list = ref === null || rows.every((r) => r.version === null) ? null : await sessions.list();
      const updates = await openUpdates(list?.sessions ?? []);
      const projectName = new Map((list?.projects ?? []).map((p) => [p.id, p.name]));
      const open = (list?.sessions ?? []).filter((s) => !s.isClosed && !s.isArchived && !s.isOutsideSelo && !LAUNCH_STATES.has(s.state));
      const plugins = rows.map(({ name, version }): PluginVersion => {
        // A developed version unknown makes every state unknown: nothing to list (app FR-45).
        const sessionsOf =
          version === null
            ? []
            : open.flatMap((s): PluginSession[] => {
                const used = s.plugins?.[name] ?? null;
                const state = compareVersion(used, version);
                if (state !== "behind" && state !== "unknown") return [];
                return [{ id: s.id, title: s.title, sessionState: s.state, projectId: s.projectId, projectName: projectName.get(s.projectId) ?? s.projectId, branch: s.branch, version: used, state }];
              });
        return {
          name,
          developed: version,
          installed: (installedOf.get(name) ?? []).map((v) => ({ version: v, state: compareVersion(v, version) })),
          sessions: sessionsOf,
          projects:
            name === SELO_FLOW
              ? {
                  count: all.length,
                  behind: all.flatMap((p) => (p.seloVersion !== null && compareVersion(p.seloVersion, version) === "behind" ? [{ id: p.id, name: p.name, version: p.seloVersion, updateSessionId: updates.get(p.id) ?? null }] : [])),
                }
              : null,
        };
      });
      return { reference: ref, plugins };
    },
  };
}

export type PluginVersionService = ReturnType<typeof createPluginVersionService>;
