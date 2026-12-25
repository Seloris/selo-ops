import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { pluginVersionsSchema } from "../../src/features/plugin-versions/plugin-versions.schema.js";
import { buildProjectFile, buildRun, buildRunningStatusFile, buildSessionFile, rootKeyOf, transcriptFolderOf } from "../factories.js";
import { createTestContext } from "../setup.js";

// app FR-44, FR-45: the selo plugins' versions against those developed in the project holding the « selo » marketplace
// (`project` BR-38 to BR-40, `session` BR-101).

const slash = (path: string) => path.replace(/\\/g, "/");
const writeJson = (file: string, data: unknown) => {
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, JSON.stringify(data));
};
const entry = (version: string, scope = "user") => ({ scope, installPath: `/cache/${version}`, version });

describe("plugin versions", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  const read = async () => {
    const res = await request(ctx.app).get("/v1/plugin-versions");
    expect(res.status).toBe(200);
    return pluginVersionsSchema.parse(res.body);
  };

  // A selo project whose base checkout holds a marketplace, selo-flow and selo-feed at the versions given.
  const seedReference = (name = "selo", { flow = "3.23.0", feed = "3.13.0", project = "selo-ops", selo = "3.23.0" } = {}) => {
    const root = slash(ctx.code.repo(project));
    writeJson(join(root, ".claude-plugin", "marketplace.json"), {
      name,
      plugins: [
        { name: "selo-flow", source: "./plugins/selo-flow" },
        { name: "selo-feed", source: "./plugins/selo-feed" },
      ],
    });
    writeJson(join(root, "plugins", "selo-flow", ".claude-plugin", "plugin.json"), { name: "selo-flow", version: flow });
    writeJson(join(root, "plugins", "selo-feed", ".claude-plugin", "plugin.json"), { name: "selo-feed", version: feed });
    ctx.seed.project(buildProjectFile({ root, branch: "main", manifest: { name: project, selo } }));
    return root;
  };
  const seedProject = (name: string, selo: string | null) => {
    const root = slash(ctx.code.repo(name));
    ctx.seed.project(buildProjectFile({ root, manifest: { name, selo } }));
    return root;
  };
  const pluginOf = (versions: Awaited<ReturnType<typeof read>>, name: string) => versions.plugins.find((p) => p.name === name)!;

  describe("GET /v1/plugin-versions", () => {
    it("gives the reference project and each plugin of its marketplace with its developed version", async () => {
      // Arrange
      const root = seedReference();

      // Act
      const versions = await read();

      // Assert
      expect(versions.reference).toEqual({ projectId: rootKeyOf(root), name: "selo-ops", root, branch: "main" });
      expect(versions.plugins.map((p) => [p.name, p.developed])).toEqual([
        ["selo-flow", "3.23.0"],
        ["selo-feed", "3.13.0"],
      ]);
    });

    it("gives no reference and the installed plugins with no developed version when no project holds the marketplace", async () => {
      // Arrange
      seedProject("ledger-api", "3.10.0");
      ctx.seed.plugins(JSON.stringify({ plugins: { "selo-flow@selo": [entry("3.20.0")] } }));
      ctx.seed.session(buildSessionFile({ root: slash(ctx.code.folder("ledger-api")) }));

      // Act
      const versions = await read();

      // Assert
      expect(versions.reference).toBeNull();
      expect(versions.plugins).toEqual([{ name: "selo-flow", developed: null, installed: [{ version: "3.20.0", state: "unknown" }], sessions: [], projects: { count: 1, behind: [] } }]);
    });

    it("takes no reference from a marketplace of another name", async () => {
      // Arrange
      seedReference("fork");

      // Act
      const versions = await read();

      // Assert
      expect(versions.reference).toBeNull();
    });

    it("gives each installed version its state against the developed one", async () => {
      // Arrange
      seedReference();
      ctx.seed.plugins(
        JSON.stringify({
          plugins: {
            "selo-flow@selo": [entry("3.23.0"), entry("3.22.9", "project"), entry("3.24.0", "project"), entry("3.23", "project")],
            "selo-feed@selo": [entry("3.13.0")],
          },
        }),
      );

      // Act
      const versions = await read();

      // Assert
      expect(pluginOf(versions, "selo-flow").installed).toEqual([
        { version: "3.24.0", state: "newer" },
        { version: "3.23.0", state: "upToDate" },
        { version: "3.23", state: "unknown" },
        { version: "3.22.9", state: "behind" },
      ]);
      expect(pluginOf(versions, "selo-feed").installed).toEqual([{ version: "3.13.0", state: "upToDate" }]);
    });

    it("lists the open sessions behind by a patch or with no recorded versions, never those up to date or newer", async () => {
      // Arrange
      const root = seedReference();
      const at = (flow: string) => buildSessionFile({ root, plugins: { "selo-flow": flow, "selo-feed": "3.13.0" } });
      const behind = at("3.22.9");
      const patch = buildSessionFile({ root, plugins: { "selo-flow": "3.23.0", "selo-feed": "3.12.9" } });
      const none = buildSessionFile({ root });
      const malformed = at("next");
      for (const s of [behind, patch, none, malformed, at("3.23.0"), at("3.24.0")]) ctx.seed.session(s);

      // Act
      const versions = await read();

      // Assert
      const flow = pluginOf(versions, "selo-flow").sessions;
      expect(flow.map((s) => [s.id, s.version, s.state])).toEqual(
        expect.arrayContaining([
          [behind.sessionId, "3.22.9", "behind"],
          [none.sessionId, null, "unknown"],
          [malformed.sessionId, "next", "unknown"],
        ]),
      );
      expect(flow).toHaveLength(3);
      const listed = (await request(ctx.app).get("/v1/sessions")).body.sessions.find((s: { id: string }) => s.id === behind.sessionId);
      expect(flow.find((s) => s.id === behind.sessionId)).toMatchObject({ projectId: `${root}/.git`, projectName: "selo-ops", branch: "main", sessionState: listed.state });
      expect(pluginOf(versions, "selo-feed").sessions.map((s) => [s.id, s.state])).toEqual(
        expect.arrayContaining([
          [patch.sessionId, "behind"],
          [none.sessionId, "unknown"],
        ]),
      );
    });

    it("leaves out the closed and archived sessions and those outside selo", async () => {
      // Arrange
      const root = seedReference();
      ctx.seed.session(buildSessionFile({ root, status: "ended" }));
      const archived = buildSessionFile({ root });
      ctx.seed.session(archived);
      expect((await request(ctx.app).put(`/v1/sessions/${archived.sessionId}/archive`)).status).toBe(204);
      const cwd = ctx.code.folder("scratch");
      const status = buildRunningStatusFile({ cwd });
      ctx.seed.running(status);
      ctx.seed.transcript(transcriptFolderOf(cwd), status.sessionId, []);

      // Act
      const versions = await read();

      // Assert
      expect(pluginOf(versions, "selo-flow").sessions).toEqual([]);
    });

    it("leaves out a session ended, open for its work not merged alone (`session` BR-117)", async () => {
      // Arrange
      seedReference();
      const root = seedProject("ledger-api", null);
      const at = "2026-01-01T09:00:00.000Z";
      writeJson(join(root, ".planning", "tickets.json"), { next: 2, tickets: [{ id: 1, type: "dev", status: "in_progress", isStatusManual: false, title: "Tags", fields: {}, estimate: null, intake: "manual", rawText: null, suggestedType: null, source: null, createdAt: at, handedAt: at, sessionId: "s-1", landed: null, researchSessionId: null, history: [] }] });
      ctx.seed.session(buildSessionFile({ sessionId: "s-1", root, status: "ended", plugins: { "selo-flow": "3.1.0" }, current: buildRun({ phase: "job-done" }) }));

      // Act
      const { sessions } = pluginOf(await read(), "selo-flow");
      const listed = (await request(ctx.app).get("/v1/sessions/s-1").expect(200)).body as { isClosed: boolean };

      // Assert
      expect(listed.isClosed).toBe(false);
      expect(sessions).toEqual([]);
    });

    it("counts every project for selo-flow and lists those behind by their main checkout's version", async () => {
      // Arrange
      seedReference();
      const late = seedProject("ledger-api", "3.10.0");
      ctx.seed.project(buildProjectFile({ root: slash(ctx.code.worktree(late, "ledger-api-wt", "claude/x")), repo: `${late}/.git`, branch: "claude/x", manifest: { name: "ledger-api", selo: "3.23.0" } }));
      seedProject("atelier-web", "3.24.0");
      seedProject("harbor-mobile", null);

      // Act
      const versions = await read();

      // Assert
      expect(pluginOf(versions, "selo-flow").projects).toEqual({ count: 4, behind: [{ id: rootKeyOf(late), name: "ledger-api", version: "3.10.0", updateSessionId: null }] });
      expect(pluginOf(versions, "selo-feed").projects).toBeNull();
    });

    it("gives a plugin whose plugin.json is missing no developed version and lists nothing for it", async () => {
      // Arrange
      const root = seedReference();
      writeJson(join(root, "plugins", "selo-feed", ".claude-plugin", "plugin.json"), { name: "selo-feed" });
      ctx.seed.session(buildSessionFile({ root }));

      // Act
      const versions = await read();

      // Assert
      expect(pluginOf(versions, "selo-feed")).toMatchObject({ developed: null, sessions: [] });
      expect(pluginOf(versions, "selo-flow").sessions).toHaveLength(1);
    });
  });
});
