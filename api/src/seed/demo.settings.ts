import type { SettingsManifest, SettingsOverview } from "../features/projects/projects.schema.js";
import { localSettingsOf, type SettingsOverviewService } from "../features/projects/projects.settings.js";
import { normRoot } from "../features/sessions/sessions.outside.js";

// `projects` FR-31 to FR-34: the demo's plugins are no install, so its settings are fixed: harbor-mobile detached in a
// shared companion, every other project attached.
const manifestOf = (baseBranch: string, overrides: Partial<SettingsManifest> = {}): SettingsManifest => ({
  baseBranch,
  selo: "3.10.0",
  language: { chat: "fr", repo: "en" },
  changelog: "fragments-keep",
  fixedPorts: false,
  components: [
    { name: "api", path: "api", kind: "api", stack: "react-express", skin: null, needs: [] },
    { name: "web", path: "web", kind: "front", stack: "react-express", skin: "aurora", needs: ["api"] },
  ],
  services: [],
  warnings: [],
  ...overrides,
});

const DETACHED: Omit<SettingsOverview, "localSettings"> = {
  manifest: manifestOf("develop", {
    changelog: "file",
    fixedPorts: true,
    components: [
      { name: "api", path: "backend", kind: "api", stack: "dotnet", skin: null, needs: [] },
      { name: "mobile", path: "app", kind: "front", stack: "react-native", skin: null, needs: ["api"] },
    ],
    services: [
      { name: "azurite", port: 10000 },
      { name: "sqlserver", port: 1433 },
    ],
    warnings: ["selo.yaml: unknown key \"deploy\""],
  }),
  manifestError: null,
  companion: {
    home: ".selo/harbor-mobile",
    isShared: true,
    branch: "harbor-mobile/develop",
    remote: "git@example.com:team/selo-companion.git",
    files: [".planning/changelog.md", ".planning/domain/booking.md", ".planning/pages/home.md", ".planning/pages/trips.md", "VERSION", "components/api.md", "components/mobile.md", "selo.yaml"],
    filesError: null,
  },
  // `projects` FR-38's place E: harbor-mobile's « Ports fixes » forced by Selo Ops too.
  isFixedPortsForced: true,
};

// `projects` FR-38's place B read from the demo's real folders (`seedDemo` sets atelier-web's), so that a flow setting saved
// in the window shows there at its next opening.
export function createDemoSettingsOverview(codeDir: string): SettingsOverviewService {
  const root = normRoot(codeDir);
  const rootKey = root.replace(/[^A-Za-z0-9]/g, "-");
  return {
    overview: async (projectId) => {
      const localSettings = await localSettingsOf(`${root}/${projectId.slice(rootKey.length + 1)}`);
      return projectId.endsWith("harbor-mobile") ? { ...DETACHED, localSettings } : { manifest: manifestOf("main"), manifestError: null, companion: null, isFixedPortsForced: false, localSettings };
    },
  };
}
