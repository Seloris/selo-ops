import type { SettingsManifest, SettingsOverview } from "../features/projects/projects.schema.js";
import type { SettingsOverviewService } from "../features/projects/projects.settings.js";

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

const DETACHED: SettingsOverview = {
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
};

export function createDemoSettingsOverview(): SettingsOverviewService {
  return {
    overview: async (projectId) => (projectId.endsWith("harbor-mobile") ? DETACHED : { manifest: manifestOf("main"), manifestError: null, companion: null }),
  };
}
