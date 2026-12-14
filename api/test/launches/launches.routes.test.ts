import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { attachmentSchema } from "../../src/features/attachments/attachments.schema.js";
import { LaunchError } from "../../src/features/launches/launches.launcher.js";
import { launchedSessionSchema } from "../../src/features/launches/launches.schema.js";
import { sessionsListSchema } from "../../src/features/sessions/sessions.schema.js";
import { sessionLinks, sessionNames } from "../../src/features/sessions/sessions.table.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildProjectFile, rootKeyOf } from "../factories.js";
import { createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

// `session` BR-24: a session started in the background from the launch recap (a fake launcher here, never `claude`).

const slash = (path: string) => path.replace(/\\/g, "/");

describe("POST /v1/projects/:id/sessions", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  const seedProject = () => {
    const root = slash(ctx.code.repo("ledger-api"));
    ctx.seed.project(buildProjectFile({ root }));
    return { root, id: rootKeyOf(root) };
  };
  const turnCliOn = async () => {
    const res = await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } });
    expect(res.status).toBe(200);
  };
  const launch = (id: string, body: object) => request(ctx.app).post(`/v1/projects/${id}/sessions`).send(body);
  const body = (folder: string, overrides: object = {}) => ({
    folder,
    command: "/selo-flow:pilot Ajoute un tag",
    title: "Ajoute un tag",
    isAutoMode: false,
    ...overrides,
  });

  it("starts the session in the project's checkout, named after the project and the request, under the session id Claude Code gives it", async () => {
    // Arrange
    const { root, id } = seedProject();
    await turnCliOn();

    // Act
    const res = await launch(id, body(root));

    // Assert
    expect(res.status).toBe(201);
    const launched = launchedSessionSchema.parse(res.body);
    expect(launched).toEqual({ id: "bg-1234", sessionId: LAUNCHED_SESSION_ID, name: "ledger-api · Ajoute un tag", folder: root });
    expect(ctx.launches).toEqual([{ cwd: root, name: "ledger-api · Ajoute un tag", command: "/selo-flow:pilot Ajoute un tag", isAutoMode: false, model: "opus" }]);
  });

  // `settings` BR-15 retired, ticket #233: no lane forced, a « Forcer pilot en fastlane » stored before included.
  it("starts every pilot command as asked, adding no lane, whatever was stored for « Forcer pilot en fastlane »", async () => {
    // Arrange
    const { root, id } = seedProject();
    await turnCliOn();
    await ctx.db.insert(appSettings).values({ key: "forceFastlane", value: true });
    const commands = ["/selo-flow:pilot Ajoute un tag --blueprint --worktree --questions none", "/selo-flow:pilot Ajoute un tag --worktree", "/selo-flow:pilot land tag-filter --yes"];

    // Act
    for (const command of commands) await launch(id, body(root, { command }));

    // Assert
    expect(ctx.launches.map((l) => l.command)).toEqual(commands);
  });

  describe("attachments (`session` BR-55)", () => {
    const PDF = Buffer.from("%PDF-1.4\n%%EOF\n");
    const upload = async () => attachmentSchema.parse((await request(ctx.app).post("/v1/attachments").set("X-File-Name", "spec.pdf").send(PDF).expect(201)).body);

    it("starts the session with the command carrying each attached file's reference", async () => {
      // Arrange
      const { root, id } = seedProject();
      await turnCliOn();
      const { id: attachmentId, path } = await upload();
      const command = `/selo-flow:pilot Ajoute un tag [attached: ${path}] --questions none`;

      // Act
      const res = await launch(id, body(root, { command, attachments: [attachmentId] }));

      // Assert
      expect(res.status).toBe(201);
      expect(ctx.launches).toMatchObject([{ command }]);
    });

    it("returns 400 attachment_unknown for a file Selo Ops does not hold, and starts nothing", async () => {
      // Arrange
      const { root, id } = seedProject();
      await turnCliOn();

      // Act
      const res = await launch(id, body(root, { attachments: ["0f3c7b1e-6d2a-4c58-9a1b-2e4f6d8c0a13"] }));

      // Assert
      expect(res.status).toBe(400);
      expect((res.body as ProblemDetails).code).toBe("attachment_unknown");
      expect(ctx.launches).toEqual([]);
    });

    it("returns 400 attachment_not_in_command when the command lacks a file's reference, and starts nothing", async () => {
      // Arrange
      const { root, id } = seedProject();
      await turnCliOn();
      const { id: attachmentId } = await upload();

      // Act
      const res = await launch(id, body(root, { attachments: [attachmentId] }));

      // Assert
      expect(res.status).toBe(400);
      expect((res.body as ProblemDetails).code).toBe("attachment_not_in_command");
      expect(ctx.launches).toEqual([]);
    });
  });

  // sessions-live FR-211: « Branche cible », whose branch selo puts in git commands.
  describe("--target", () => {
    it("starts a launch whose target is a branch name", async () => {
      // Arrange
      const { root, id } = seedProject();
      await turnCliOn();
      const command = "/selo-flow:pilot Allergènes du menu --code-review --target feat/user/daniel --worktree --questions none";

      // Act
      const res = await launch(id, body(root, { command }));

      // Assert
      expect(res.status).toBe(201);
      expect(ctx.launches).toMatchObject([{ command }]);
    });

    it.each(["--upload-pack=evil", "a..b", "feat;rm", ""])("returns 400 for the target « %s », and starts nothing", async (target) => {
      // Arrange
      const { root, id } = seedProject();
      await turnCliOn();

      // Act
      const res = await launch(id, body(root, { command: `/selo-flow:pilot Allergènes du menu --target ${target} --worktree` }));

      // Assert
      expect(res.status).toBe(400);
      expect(ctx.launches).toEqual([]);
    });

    it("starts a request that mentions --targets or --target-dir, which are no target", async () => {
      // Arrange
      const { root, id } = seedProject();
      await turnCliOn();
      const command = "/selo-flow:pilot Accept --targets and --target-dir ; in the CLI --worktree";

      // Act
      const res = await launch(id, body(root, { command }));

      // Assert
      expect(res.status).toBe(201);
    });
  });

  it("knows no folder without selo planning (`project` BR-04)", async () => {
    // Arrange
    const root = slash(ctx.code.repo("plain"));
    ctx.seed.project(buildProjectFile({ root, manifest: null }));
    await turnCliOn();

    // Act
    const res = await launch(rootKeyOf(root), body(root));

    // Assert
    expect(res.status).toBe(404);
    expect(ctx.launches).toEqual([]);
  });

  it("records the session as a CLI one at once, with the job id Claude Code printed", async () => {
    // Arrange
    const { root, id } = seedProject();
    await turnCliOn();

    // Act
    const res = await launch(id, body(root));

    // Assert
    expect(res.status).toBe(201);
    expect(await ctx.db.select().from(sessionLinks)).toEqual([{ sessionId: LAUNCHED_SESSION_ID, origin: "cli", jobId: "bg-1234", bridgeSessionId: null, desktopSessionId: null }]);
  });

  it("records no job id when Claude Code printed none, or no plain token", async () => {
    // Arrange
    const { root, id } = seedProject();
    await turnCliOn();
    ctx.answerLaunch(() => Promise.resolve({ id: "../escape", sessionId: LAUNCHED_SESSION_ID }));

    // Act
    const res = await launch(id, body(root));

    // Assert
    expect(res.status).toBe(201);
    expect(await ctx.db.select().from(sessionLinks)).toMatchObject([{ origin: "cli", jobId: null }]);
  });

  it("records nothing at launch when Claude Code's session id is unknown, and says so", async () => {
    // Arrange
    const { root, id } = seedProject();
    await turnCliOn();
    ctx.answerLaunch(() => Promise.resolve({ id: "bg-1234", sessionId: null }));

    // Act
    const res = await launch(id, body(root));

    // Assert
    expect(res.status).toBe(201);
    expect(launchedSessionSchema.parse(res.body).sessionId).toBeNull();
    expect(await ctx.db.select().from(sessionLinks)).toEqual([]);
  });

  it("records nothing when the start fails", async () => {
    // Arrange
    const { root, id } = seedProject();
    await turnCliOn();
    ctx.answerLaunch(() => Promise.reject(new LaunchError("launch-failed", "Not logged in")));

    // Act
    await launch(id, body(root));

    // Assert
    expect(await ctx.db.select().from(sessionLinks)).toEqual([]);
  });

  it("passes « Mode auto » on", async () => {
    // Arrange
    const { root, id } = seedProject();
    await turnCliOn();

    // Act
    const res = await launch(id, body(root, { isAutoMode: true }));

    // Assert
    expect(res.status).toBe(201);
    expect(ctx.launches[0]?.isAutoMode).toBe(true);
  });

  it("passes « Claude Code brut » on, and nothing of it otherwise", async () => {
    // Arrange
    const { root, id } = seedProject();
    await turnCliOn();

    // Act
    const res = await launch(id, body(root, { command: "Ajoute un tag", isRaw: true }));
    await launch(id, body(root));

    // Assert
    expect(res.status).toBe(201);
    expect(ctx.launches[0]?.isRaw).toBe(true);
    expect(ctx.launches[1]).not.toHaveProperty("isRaw");
  });

  it("starts the session in a worktree of the project, as the export spells its folder", async () => {
    // Arrange
    const { root, id } = seedProject();
    const worktree = slash(ctx.code.folder("ledger-api-wt"));
    ctx.seed.project(buildProjectFile({ root: worktree, repo: `${root}/.git`, branch: "claude/tags" }));
    await turnCliOn();

    // Act
    const res = await launch(id, body(worktree.toUpperCase().replace(/\//g, "\\")));

    // Assert
    expect(res.status).toBe(201);
    expect(ctx.launches[0]?.cwd).toBe(worktree);
  });

  it("returns 409 and starts nothing while the CLI mode is off", async () => {
    // Arrange
    const { root, id } = seedProject();

    // Act
    const res = await launch(id, body(root));

    // Assert
    expect(res.status).toBe(409);
    expect((res.body as ProblemDetails).code).toBe("cli_launch_off");
    expect(ctx.launches).toHaveLength(0);
  });

  it("returns 400 and starts nothing in a folder that is no checkout nor worktree of the project", async () => {
    // Arrange
    const { id } = seedProject();
    const other = slash(ctx.code.repo("elsewhere"));
    await turnCliOn();

    // Act
    const res = await launch(id, body(other));

    // Assert
    expect(res.status).toBe(400);
    expect((res.body as ProblemDetails).errors).toHaveProperty("body.folder");
    expect(ctx.launches).toHaveLength(0);
  });

  it("returns 400 for a command starting with a dash", async () => {
    // Arrange
    const { root, id } = seedProject();
    await turnCliOn();

    // Act
    const res = await launch(id, body(root, { command: "--dangerously-skip-permissions" }));

    // Assert
    expect(res.status).toBe(400);
    expect(ctx.launches).toHaveLength(0);
  });

  it("returns 404 for an unknown project", async () => {
    // Arrange
    await turnCliOn();

    // Act
    const res = await launch("nope", body("C:/code/nope"));

    // Assert
    expect(res.status).toBe(404);
  });

  it("returns 502 claude_not_found when Claude Code is missing", async () => {
    // Arrange
    const { root, id } = seedProject();
    await turnCliOn();
    ctx.answerLaunch(() => Promise.reject(new LaunchError("missing-binary", "spawn claude ENOENT")));

    // Act
    const res = await launch(id, body(root));

    // Assert
    expect(res.status).toBe(502);
    expect((res.body as ProblemDetails).code).toBe("claude_not_found");
  });

  it("returns 504 launch_timeout when Claude Code does not answer in time", async () => {
    // Arrange
    const { root, id } = seedProject();
    await turnCliOn();
    ctx.answerLaunch(() => Promise.reject(new LaunchError("timeout", null)));

    // Act
    const res = await launch(id, body(root));

    // Assert
    expect(res.status).toBe(504);
    expect((res.body as ProblemDetails).code).toBe("launch_timeout");
  });

  it("returns 502 launch_failed with Claude Code's error when the start fails", async () => {
    // Arrange
    const { root, id } = seedProject();
    await turnCliOn();
    ctx.answerLaunch(() => Promise.reject(new LaunchError("launch-failed", "Not logged in")));

    // Act
    const res = await launch(id, body(root));

    // Assert
    expect(res.status).toBe(502);
    expect((res.body as ProblemDetails).code).toBe("launch_failed");
    expect((res.body as ProblemDetails).detail).toBe("Not logged in");
  });
  // sessions-live FR-61, `session` BR-37: the name the person gives in the launch recap.
  describe("with a name", () => {
    it("saves it, and the sessions list shows it as the launched session's name", async () => {
      // Arrange
      const { root, id } = seedProject();
      await turnCliOn();

      // Act
      const res = await launch(id, body(root, { name: "  Tags du grand livre  " }));

      // Assert
      expect(res.status).toBe(201);
      expect(await ctx.db.select().from(sessionNames)).toEqual([{ sessionId: LAUNCHED_SESSION_ID, name: "Tags du grand livre", updatedAt: ctx.clock.now() }]);
      const list = sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body);
      expect(list.sessions.find((s) => s.id === LAUNCHED_SESSION_ID)?.name).toBe("Tags du grand livre");
    });

    it("keeps the Remote Control name « {projet} · {demande} »", async () => {
      // Arrange
      const { root, id } = seedProject();
      await turnCliOn();

      // Act
      const res = await launch(id, body(root, { name: "Tags" }));

      // Assert
      expect(launchedSessionSchema.parse(res.body).name).toBe("ledger-api · Ajoute un tag");
      expect(ctx.launches).toMatchObject([{ name: "ledger-api · Ajoute un tag", command: "/selo-flow:pilot Ajoute un tag" }]);
    });

    it("saves none for an empty or blank name", async () => {
      // Arrange
      const { root, id } = seedProject();
      await turnCliOn();

      // Act
      await launch(id, body(root, { name: "" })).expect(201);
      await launch(id, body(root, { name: "   " })).expect(201);

      // Assert
      expect(await ctx.db.select().from(sessionNames)).toEqual([]);
    });

    it("returns 400 and starts nothing for a name of 81 characters", async () => {
      // Arrange
      const { root, id } = seedProject();
      await turnCliOn();

      // Act
      const res = await launch(id, body(root, { name: "a".repeat(81) }));

      // Assert
      expect(res.status).toBe(400);
      expect(ctx.launches).toEqual([]);
    });

    it("saves none when Claude Code's session id is unknown, the session still started", async () => {
      // Arrange
      const { root, id } = seedProject();
      await turnCliOn();
      ctx.answerLaunch(() => Promise.resolve({ id: "bg-1234", sessionId: null }));

      // Act
      const res = await launch(id, body(root, { name: "Tags" }));

      // Assert
      expect(res.status).toBe(201);
      expect(await ctx.db.select().from(sessionNames)).toEqual([]);
    });
  });
});
