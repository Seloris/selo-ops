import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { AppError, BusinessRuleError } from "../../shared/errors.js";
import type { GitDiffReader } from "../sessions/sessions.git.js";
import type { ComponentLayout } from "../sessions/sessions.reviewfiles.js";
import { pluginOf } from "../servers/servers.runner.js";
import { isIgnoredByGit } from "../settings/settings.file.js";
import { companionOf, homePrefix } from "./projects.home.js";
import { DEFAULT_BASE_BRANCH, MANIFEST_FILE } from "./projects.manifest.js";
import { CHANGELOG_MODES, type SettingsManifest, type SettingsOverview } from "./projects.schema.js";
import type { ProjectService } from "./projects.service.js";

const run = promisify(execFile);
const MANIFEST_TIMEOUT_MS = 15_000;
// `settings` BR-08: the project's own flow settings, in its base checkout.
const LOCAL_SETTINGS = ".claude/settings.local.json";

// `project` BR-32: a project's manifest as selo resolves it, from its selo home.
export interface ProjectManifestReader {
  read(root: string): Promise<SettingsManifest>;
  // `session` BR-110: the components in the order they are built, with their layers and generated contract.
  layout(root: string): Promise<ComponentLayout[]>;
}

const text = z.string().nullable().catch(null);
// The resolved JSON of selo-feed's `manifest.mjs`; what a version of the plugin may lack reads as its default.
const resolvedSchema = z.object({
  selo: text,
  baseBranch: z.string(),
  language: z.object({ chat: z.string(), repo: z.string() }),
  changelog: z.enum(CHANGELOG_MODES).catch("file"),
  fixedPorts: z.boolean().catch(false),
  components: z.array(z.object({ name: z.string(), path: z.string(), kind: text, stack: text, skin: text, needs: z.array(z.string()).catch([]), handoff: text, layers: z.array(z.string()).catch([]) })),
  services: z.array(z.object({ name: z.string(), port: z.number() })).catch([]),
  warnings: z.array(z.string()).catch([]),
  stages: z.array(z.string()).catch([]),
});

// The message `manifest.mjs` exits with on stderr, else the failure's own.
const reasonOf = (error: unknown) => {
  const stderr = (error as { stderr?: unknown }).stderr;
  const said = typeof stderr === "string" ? stderr.trim() : "";
  return said !== "" ? said : error instanceof Error ? error.message : String(error);
};

// The installed selo-feed's `manifest.mjs` run in the checkout, as the rescan of `project` BR-31 finds the plugin.
export function createSeloFeedManifestReader({ pluginsFile }: { pluginsFile: string }): ProjectManifestReader {
  const resolved = async (root: string) => {
    const plugin = pluginOf(pluginsFile, root, "selo-feed");
    if (plugin === null) throw new BusinessRuleError("selo_feed_missing", "selo-feed is not installed: Selo Ops cannot read the manifest");
    let stdout: string;
    try {
      ({ stdout } = await run(process.execPath, [join(plugin.path, "scripts", "manifest.mjs"), root], { cwd: root, windowsHide: true, timeout: MANIFEST_TIMEOUT_MS }));
    } catch (error) {
      throw new AppError(502, "manifest_unreadable", reasonOf(error));
    }
    let m: z.infer<typeof resolvedSchema>;
    try {
      m = resolvedSchema.parse(JSON.parse(stdout));
    } catch {
      throw new AppError(502, "manifest_unreadable", `selo-feed ${plugin.version} gave a manifest Selo Ops cannot read`);
    }
    const rank = (name: string) => (m.stages.includes(name) ? m.stages.indexOf(name) : m.stages.length);
    const components = [...m.components].sort((a, b) => rank(a.name) - rank(b.name));
    return { ...m, components };
  };
  return {
    layout: async (root) => (await resolved(root)).components.map(({ name, path, handoff, layers }) => ({ name, path, handoff, layers })),
    read: async (root) => {
      const m = await resolved(root);
      return {
        baseBranch: m.baseBranch,
        selo: m.selo,
        language: m.language,
        changelog: m.changelog,
        fixedPorts: m.fixedPorts,
        components: m.components.map(({ name, path, kind, stack, skin, needs }) => ({ name, path, kind, stack, skin, needs })),
        services: m.services.map(({ name, port }) => ({ name, port })),
        warnings: m.warnings,
      };
    },
  };
}

// A remote's address without its userinfo (`https://user:token@host/…` → `https://host/…`): a token never leaves the
// machine through the page.
export const withoutUserinfo = (url: string) => url.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^@/]*@/i, "$1");

// `settings` BR-10, `projects` FR-38's place B: whether the project's own file exists, and whether git ignores it.
export const localSettingsOf = async (root: string): Promise<SettingsOverview["localSettings"]> => ({
  isPresent: existsSync(join(root, LOCAL_SETTINGS)),
  isIgnored: await isIgnoredByGit(root, LOCAL_SETTINGS),
});

const partError = (error: unknown, code: string) => (error instanceof AppError ? { code: error.code, message: error.message } : { code, message: error instanceof Error ? error.message : String(error) });

// `projects` FR-31 to FR-34, FR-38,`project` BR-32: read each time it is asked; a part that fails gives its error, the others served.
export function createSettingsOverviewService({
  projects,
  git,
  manifests,
  isFixedPortsForced,
}: {
  projects: Pick<ProjectService, "baseOf">;
  git: Pick<GitDiffReader, "branchTree" | "remoteUrl">;
  manifests: Pick<ProjectManifestReader, "read">;
  // `server` BR-08: the servers' settings, Selo Ops' own.
  isFixedPortsForced: (projectId: string) => Promise<boolean>;
}) {
  // `project` BR-29: a shared companion's own folder only; a companion of its own its top, less any folder holding another
  // project's manifest.
  async function filesOf(top: string, folder: string | null, branch: string): Promise<string[] | null> {
    if (folder !== null) {
      const files = await git.branchTree(top, branch, folder);
      return files?.map((path) => path.slice(folder.length + 1)).sort() ?? null;
    }
    const files = await git.branchTree(top, branch);
    if (files === null) return null;
    const others = new Set(files.filter((path) => path.split("/").length === 2 && path.endsWith(`/${MANIFEST_FILE}`)).map((path) => path.split("/")[0]));
    return files.filter((path) => !others.has(path.split("/")[0] ?? "")).sort();
  }

  async function companionPart(root: string, baseBranch: string): Promise<SettingsOverview["companion"]> {
    const companion = companionOf(root, baseBranch);
    if (companion === null) return null;
    const { top, folder } = companion;
    // `project` BR-37: a vault on no branch (a rebase) has no files to list.
    const branch = companion.branch ?? "HEAD";
    const part = { home: homePrefix(root).replace(/\/$/, ""), isShared: folder !== null, branch };
    if (companion.branch === null) return { ...part, remote: null, files: null, filesError: { code: "companion_branch_missing", message: `The vault ${top} is on no branch` } };
    // A `.selo/` that is no repository of its own: git would walk up to the project's and read its files as the companion's.
    if (!existsSync(join(top, ".git"))) return { ...part, remote: null, files: null, filesError: { code: "companion_unreadable", message: `${top} is not a git repository` } };
    const remote = await git.remoteUrl(top, "origin").then((url) => (url === null ? null : withoutUserinfo(url)), () => null);
    let files: string[] | null = null;
    let filesError: { code: string; message: string } | null = null;
    try {
      files = await filesOf(top, folder, branch);
      if (files === null) filesError = { code: "companion_branch_missing", message: `The companion has no branch ${branch}` };
    } catch (error) {
      filesError = { code: "companion_unreadable", message: error instanceof Error ? error.message : String(error) };
    }
    return { ...part, remote, files, filesError };
  }

  return {
    overview: async (projectId: string): Promise<SettingsOverview> => {
      const { root, baseBranch } = projects.baseOf(projectId);
      const [manifest, companion, isForced, localSettings] = await Promise.all([
        manifests.read(root).then(
          (m) => ({ manifest: m, manifestError: null }),
          (error: unknown) => ({ manifest: null, manifestError: partError(error, "manifest_unreadable") }),
        ),
        companionPart(root, baseBranch ?? DEFAULT_BASE_BRANCH),
        isFixedPortsForced(projectId),
        localSettingsOf(root),
      ]);
      return { ...manifest, companion, isFixedPortsForced: isForced, localSettings };
    },
  };
}

export type SettingsOverviewService = ReturnType<typeof createSettingsOverviewService>;
