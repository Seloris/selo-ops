import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { settingsOverviewSchema } from "../../src/features/projects/projects.schema.js";
import { createSettingsOverviewService } from "../../src/features/projects/projects.settings.js";
import { createGitDiffReader, GitFailedError } from "../../src/features/sessions/sessions.git.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildProjectFile, rootKeyOf } from "../factories.js";
import { createTestContext } from "../setup.js";

// `projects` FR-31 to FR-34, `project` BR-32: a project's settings read from its base checkout: its manifest through the
// installed selo-feed (this repository's own, as installed), its mode, a detached project's companion files. Real folders
// and git.

const slash = (path: string) => path.replace(/\\/g, "/");
const SELO_FEED = fileURLToPath(new URL("../../../plugins/selo-feed", import.meta.url));

function repoIn(cwd: string, branch: string) {
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  git("init", "-q", "-b", branch);
  // The machine's own global ignore list stays out of the test (`settings` BR-10).
  for (const [key, value] of [["user.email", "test@example.com"], ["user.name", "Test"], ["commit.gpgsign", "false"], ["core.autocrlf", "false"], ["core.excludesFile", join(cwd, ".git", "no-excludes")]] as [string, string][]) git("config", key, value);
  const write = (files: Record<string, string>) => {
    for (const [file, content] of Object.entries(files)) {
      mkdirSync(dirname(join(cwd, file)), { recursive: true });
      writeFileSync(join(cwd, file), content);
    }
  };
  const commit = (files: Record<string, string>) => {
    write(files);
    git("add", "--", ...Object.keys(files));
    git("commit", "-q", "-m", "chore: files");
  };
  return { git, write, commit };
}

const MANIFEST = [
  "selo: 3.10.0",
  "name: ledger",
  "base_branch: trunk",
  "changelog: fragments",
  "language:",
  "  chat: fr",
  "  repo: en",
  "services:",
  "  - name: db",
  "    port: 5432",
  "    start: docker start db",
  "components:",
  "  - name: web",
  "    path: web",
  "    needs: [api, db]",
  "  - name: api",
  "    path: api",
  "",
].join("\n");
const API_BLOCK = "# api\n\n```component\nkind: api\nstack: react-express\n```\n";
const WEB_BLOCK = "# web\n\n```component\nkind: front\nstack: react-express\nskin: aurora\n```\n";

describe("GET /v1/projects/:id/settings-overview", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
    ctx.seed.plugins(JSON.stringify({ plugins: { "selo-feed@selo": [{ scope: "user", installPath: SELO_FEED, version: "3.12.0" }] } }));
  });

  // The long path: git gives it so, where the temporary folder may be given in its 8.3 short form.
  const folder = (name: string) => slash(realpathSync.native(ctx.code.folder(name)));

  const attached = (name: string, manifest = MANIFEST) => {
    const root = folder(name);
    repoIn(root, "trunk").commit({ "selo.yaml": manifest, "api/CLAUDE.md": API_BLOCK, "web/CLAUDE.md": WEB_BLOCK });
    ctx.seed.project(buildProjectFile({ root, baseBranch: "trunk" }));
    return rootKeyOf(root);
  };

  // A project whose `.selo/` (excluded) is a clone of its companion: `home` its folder there, "" for a companion of its own.
  const detached = (name: string, home: string, branch: string) => {
    const root = folder(name);
    repoIn(root, "trunk").commit({ "src/app.ts": "export {};\n" });
    appendFileSync(join(root, ".git", "info", "exclude"), "\n.selo/\n");
    const top = join(root, ".selo");
    mkdirSync(top, { recursive: true });
    const companion = repoIn(top, branch);
    ctx.seed.project(buildProjectFile({ root, baseBranch: "trunk", detached: true }));
    return { id: rootKeyOf(root), companion, at: (file: string) => (home === "" ? file : `${home}/${file}`) };
  };

  // The project's own flow settings file, uncommitted; gives the checkout's folder.
  const localSettingsIn = (name: string) => {
    const root = folder(name);
    mkdirSync(join(root, ".claude"), { recursive: true });
    writeFileSync(join(root, ".claude", "settings.local.json"), "{\"env\":{\"SELO_REVIEW\":\"always\"}}\n");
    return root;
  };

  const overviewOf = async (id: string) => {
    const res = await request(ctx.app).get(`/v1/projects/${id}/settings-overview`);
    expect(res.status).toBe(200);
    return settingsOverviewSchema.parse(res.body);
  };

  it("gives an attached project's manifest as selo resolves it, its components in stage order, and no companion", async () => {
    // Arrange
    const id = attached("ledger");

    // Act
    const overview = await overviewOf(id);

    // Assert
    expect(overview.manifestError).toBeNull();
    expect(overview.companion).toBeNull();
    expect(overview.manifest).toEqual({
      baseBranch: "trunk",
      selo: "3.10.0",
      language: { chat: "fr", repo: "en" },
      changelog: "fragments",
      fixedPorts: false,
      components: [
        { name: "api", path: "api", kind: "api", stack: "react-express", skin: null, needs: [] },
        { name: "web", path: "web", kind: "front", stack: "react-express", skin: "aurora", needs: ["api"] },
      ],
      services: [{ name: "db", port: 5432 }],
      warnings: [],
    });
  });

  it("gives a shared companion's home, branch, remote and the files committed in its own folder only", async () => {
    // Arrange
    const { id, companion, at } = detached("ledger", "ledger", "ledger/trunk");
    companion.commit({ [at("selo.yaml")]: MANIFEST, [at(".planning/pages/home.md")]: "# home\n", "neighbour/notes.md": "not ours\n", "README.md": "the companion\n" });
    companion.write({ [at(".planning/pages/draft.md")]: "uncommitted\n" });
    companion.git("remote", "add", "origin", "https://example.com/team/companion.git");

    // Act
    const overview = await overviewOf(id);

    // Assert
    expect(overview.companion).toEqual({
      home: ".selo/ledger",
      isShared: true,
      branch: "ledger/trunk",
      remote: "https://example.com/team/companion.git",
      files: [".planning/pages/home.md", "selo.yaml"],
      filesError: null,
    });
    expect(overview.manifest?.baseBranch).toBe("trunk");
  });

  it("gives a vault home's path, the vault's branch and the files committed under its Artefacts folder only", async () => {
    // Arrange: `project` BR-37, the project's git folder recording its home `{vault}/Artefacts/ledger`.
    const root = folder("ledger");
    repoIn(root, "trunk").commit({ "src/app.ts": "export {};\n" });
    const vault = folder("vault");
    const notes = repoIn(vault, "main");
    notes.commit({ "Artefacts/ledger/selo.yaml": MANIFEST, "Artefacts/ledger/components/api.md": API_BLOCK, "Artefacts/ledger/components/web.md": WEB_BLOCK, "Artefacts/other/selo.yaml": "name: other\n", "LifeOS/Accueil.md": "Bienvenue\n" });
    notes.git("remote", "add", "origin", "https://example.com/me/vault.git");
    mkdirSync(join(root, ".git", "selo"), { recursive: true });
    writeFileSync(join(root, ".git", "selo", "home.json"), JSON.stringify({ vault, folder: "ledger" }));
    ctx.seed.project(buildProjectFile({ root, baseBranch: "trunk", detached: true }));

    // Act
    const overview = await overviewOf(rootKeyOf(root));

    // Assert
    expect(overview.companion).toEqual({
      home: `${vault}/Artefacts/ledger`,
      isShared: true,
      branch: "main",
      remote: "https://example.com/me/vault.git",
      files: ["components/api.md", "components/web.md", "selo.yaml"],
      filesError: null,
    });
    expect(overview.manifest?.baseBranch).toBe("trunk");
  });

  it("gives a companion of its own its top's files, less a folder holding another project's manifest, and no remote", async () => {
    // Arrange
    const { id, companion, at } = detached("ledger", "", "trunk");
    companion.commit({ [at("selo.yaml")]: MANIFEST, [at(".planning/ideas.md")]: "# Ideas\n", "other/selo.yaml": "name: other\n", "other/VERSION": "0.1\n" });

    // Act
    const overview = await overviewOf(id);

    // Assert
    expect(overview.companion).toEqual({ home: ".selo", isShared: false, branch: "trunk", remote: null, files: [".planning/ideas.md", "selo.yaml"], filesError: null });
  });

  it("says when the companion has no branch for the project, the manifest still served", async () => {
    // Arrange
    const { id, companion, at } = detached("ledger", "ledger", "main");
    companion.commit({ [at("selo.yaml")]: MANIFEST });

    // Act
    const overview = await overviewOf(id);

    // Assert
    expect(overview.companion?.files).toBeNull();
    expect(overview.companion?.filesError?.code).toBe("companion_branch_missing");
    expect(overview.companion?.branch).toBe("ledger/trunk");
    expect(overview.manifest?.baseBranch).toBe("trunk");
  });

  it("gives the manifest's error when selo cannot read it, the companion still served", async () => {
    // Arrange
    const { id, companion, at } = detached("ledger", "", "trunk");
    companion.commit({ [at("selo.yaml")]: "name: ledger\nbase_branch: trunk\n" });

    // Act
    const overview = await overviewOf(id);

    // Assert
    expect(overview.manifest).toBeNull();
    expect(overview.manifestError?.code).toBe("manifest_unreadable");
    expect(overview.manifestError?.message).toContain("components");
    expect(overview.companion?.files).toEqual(["selo.yaml"]);
  });

  it("says selo-feed is missing when it is not installed, the companion still served", async () => {
    // Arrange
    const { id, companion, at } = detached("ledger", "", "trunk");
    companion.commit({ [at("selo.yaml")]: MANIFEST });
    ctx.seed.plugins(JSON.stringify({ plugins: {} }));

    // Act
    const overview = await overviewOf(id);

    // Assert
    expect(overview.manifest).toBeNull();
    expect(overview.manifestError?.code).toBe("selo_feed_missing");
    expect(overview.companion?.files).toEqual(["selo.yaml"]);
  });

  it("gives a remote's address without the user and token it holds", async () => {
    // Arrange
    const { id, companion, at } = detached("ledger", "", "trunk");
    companion.commit({ [at("selo.yaml")]: MANIFEST });
    companion.git("remote", "add", "origin", "https://someone:ghp_secret@example.com/team/companion.git");

    // Act
    const overview = await overviewOf(id);

    // Assert
    expect(overview.companion?.remote).toBe("https://example.com/team/companion.git");
  });

  it("says the companion cannot be read when its .selo/ is no repository of its own, never the project's files", async () => {
    // Arrange
    const root = folder("ledger");
    repoIn(root, "trunk").commit({ "src/app.ts": "export {};\n", ".selo/selo.yaml": MANIFEST });
    ctx.seed.project(buildProjectFile({ root, baseBranch: "trunk", detached: true }));

    // Act
    const overview = await overviewOf(rootKeyOf(root));

    // Assert
    expect(overview.companion).toMatchObject({ home: ".selo", remote: null, files: null, filesError: { code: "companion_unreadable" } });
  });

  it("reads what an older selo-feed's manifest lacks as its default", async () => {
    // Arrange
    const plugin = mkdtempSync(join(tmpdir(), "selo-feed-old-"));
    const resolved = { selo: null, baseBranch: "trunk", language: { chat: "fr", repo: "en" }, components: [{ name: "api", path: "api", kind: null, stack: null, skin: null }] };
    mkdirSync(join(plugin, "scripts"));
    writeFileSync(join(plugin, "scripts", "manifest.mjs"), `process.stdout.write(${JSON.stringify(JSON.stringify(resolved))});\n`);
    ctx.seed.plugins(JSON.stringify({ plugins: { "selo-feed@selo": [{ scope: "user", installPath: plugin, version: "3.0.0" }] } }));
    const id = attached("ledger");

    // Act
    const overview = await overviewOf(id);

    // Assert
    expect(overview.manifest).toEqual({
      baseBranch: "trunk",
      selo: null,
      language: { chat: "fr", repo: "en" },
      changelog: "file",
      fixedPorts: false,
      components: [{ name: "api", path: "api", kind: null, stack: null, skin: null, needs: [] }],
      services: [],
      warnings: [],
    });
  });

  it("says the companion cannot be read when git fails on it, the manifest still served", async () => {
    // Arrange
    const { companion, at } = detached("ledger", "", "trunk");
    companion.commit({ [at("selo.yaml")]: MANIFEST });
    const root = folder("ledger");
    const git = { ...createGitDiffReader(), branchTree: () => Promise.reject(new GitFailedError()) };
    const manifest = { baseBranch: "trunk", selo: null, language: { chat: "fr", repo: "en" }, changelog: "file" as const, fixedPorts: false, components: [], services: [], warnings: [] };
    const service = createSettingsOverviewService({ projects: { baseOf: () => ({ root, baseBranch: "trunk" }) }, git, manifests: { read: () => Promise.resolve(manifest) }, isFixedPortsForced: () => Promise.resolve(false) });

    // Act
    const overview = await service.overview("ledger");

    // Assert
    expect(overview.companion?.files).toBeNull();
    expect(overview.companion?.filesError?.code).toBe("companion_unreadable");
    expect(overview.manifest?.baseBranch).toBe("trunk");
  });

  // `projects` FR-38's place E, `server` BR-08.
  it("says Selo Ops does not force the fixed ports until the servers' settings force them", async () => {
    // Arrange
    const id = attached("ledger");
    const before = await overviewOf(id);

    // Act
    await request(ctx.app).put(`/v1/servers/${id}/settings`).send({ isFixedPortsForced: true }).expect(200);
    const after = await overviewOf(id);

    // Assert
    expect(before.isFixedPortsForced).toBe(false);
    expect(after.isFixedPortsForced).toBe(true);
    expect(after.manifest?.fixedPorts).toBe(false);
  });

  // `projects` FR-38's place B, `settings` BR-10.
  it("says the project's own settings file is absent", async () => {
    // Arrange
    const id = attached("ledger");

    // Act
    const overview = await overviewOf(id);

    // Assert
    expect(overview.localSettings).toEqual({ isPresent: false, isIgnored: false });
  });

  it("says the project's own settings file is present and ignored by git", async () => {
    // Arrange
    const id = attached("ledger");
    const root = localSettingsIn("ledger");
    appendFileSync(join(root, ".git", "info", "exclude"), "\n.claude/settings.local.json\n");

    // Act
    const overview = await overviewOf(id);

    // Assert
    expect(overview.localSettings).toEqual({ isPresent: true, isIgnored: true });
  });

  it("says the project's own settings file is present and not ignored by git", async () => {
    // Arrange
    const id = attached("ledger");
    localSettingsIn("ledger");

    // Act
    const overview = await overviewOf(id);

    // Assert
    expect(overview.localSettings).toEqual({ isPresent: true, isIgnored: false });
  });

  it("says git cannot tell whether the file is ignored when the checkout is no repository", async () => {
    // Arrange
    const root = folder("plain");
    ctx.seed.project(buildProjectFile({ root, baseBranch: "trunk" }));

    // Act
    const overview = await overviewOf(rootKeyOf(root));

    // Assert
    expect(overview.localSettings).toEqual({ isPresent: false, isIgnored: null });
  });

  it("returns 404 for a project the export does not list", async () => {
    // Act
    const res = await request(ctx.app).get("/v1/projects/nowhere/settings-overview");

    // Assert
    expect(res.status).toBe(404);
    expect((res.body as ProblemDetails).status).toBe(404);
  });
});
